import { createHash } from 'node:crypto';
import { lstat, mkdir, opendir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  CODE_MAX_FILE_BYTES, CODE_MAX_FILES, CODE_MAX_SOURCE_BYTES,
  type CodeBuildOptions, type CodeChange, type CodeChangeKind, type CodeLanguage, type CodeLayer, type CodeSourceCollection,
} from '../../shared/code-intelligence';
import { NotAFile, openContained, type FolderRoot } from '../core/contain';
import { CodeIntakeError, withLocalCodeGit, type LocalCodeGit } from './code-intake';
import { relativeFile, safeText } from './scope';

const CATALOG_BYTES = 16 * 1024 * 1024;
const INDEX_BYTES = 16 * 1024 * 1024;
const BLOB_BATCH_BYTES = 2 * 1024 * 1024;
const OPEN_BATCH = 20;
const CONFIG_FILES = 512;
const CONFIG_BYTES = 256 * 1024;
const CHANGE_DETAILS = 240;
const OID = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const TS_EXT = /\.(?:ts|tsx|mts|cts)$/;
const JS_EXT = /\.(?:js|jsx|mjs|cjs)$/;
const CONFIG = /^(?:package|(?:ts|js)config(?:\.[\w.-]+)?)\.json$/;
const GENERATED = /(?:\.min\.js|\.bundle\.js|\.generated\.[cm]?[jt]sx?)$/i;
const DEFAULT_EXCLUDES = [
  '.cache', '.git', '.next', '.nuxt', '.opencode', '.sable', '.devpilot', 'build', 'coverage', 'dist', 'node_modules', 'out',
  'third-party', 'third_party', 'vendor', 'vendors',
];
const PRIVATE_PATH = /(?:^|\/)(?:\.env[^/]*|\.gnupg|\.kube|\.config\/(?:gcloud|gh)|\.docker|\.local\/share\/(?:keyrings|devpilot)|secrets?|private[-_]keys?|keyrings?|auth(?:-tokens?)?\.json)(?:\/|$)/i;

const SOURCE_ERRORS = {
  rules: 'Use up to 32 safe project-relative paths per include or exclude list.',
  repository: 'The checkout changed or could not be verified during code indexing.',
  index: 'The local Git index could not be read safely.',
  indexChanged: 'The staging area changed during code indexing. Build again to use the new state.',
  objects: 'Git could not verify an object in the selected code snapshot.',
  files: `Code indexing supports up to ${CODE_MAX_FILES} eligible source files per snapshot.`,
  sourceBytes: 'Code indexing supports up to 48 MiB of source and configuration per snapshot.',
} as const;

export class CodeSourceError extends Error {}
const failure = (key: keyof typeof SOURCE_ERRORS) => new CodeSourceError(SOURCE_ERRORS[key]);

type Exclusion = 'protected' | 'scope' | 'generated' | 'nonSource' | 'nonRegular' | 'nestedCheckout' | 'oversized' | 'encoding' | 'unreadable' | 'conflict' | 'configurationLimit';
type Selected = CodeLanguage | 'config';
export type BlobEntry = { oid: string; mode: string; sparse?: boolean };
type Materialized = { oid: string; bytes: number; text: string; layer: CodeLayer };
type ReadResult = { data: Buffer; stamp: string; executable: boolean } | { skip: 'missing' | 'unreadable' | 'oversized' | 'raced' };
type LayerChange = { path: string; kind: CodeChangeKind; previousPath?: string };

const order = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;
const isRegular = (value?: BlobEntry) => value && (value.mode === '100644' || value.mode === '100755');

function pathPrefixes(values: string[]) {
  if (!Array.isArray(values) || values.length > 32) throw failure('rules');
  return [...new Set(values.map(value => {
    if (typeof value !== 'string' || value.length > 300) throw failure('rules');
    const prefix = relativeFile(value.trim().replace(/[\\/]+$/, ''));
    if (!prefix) throw failure('rules');
    return prefix;
  }))].sort(order);
}

function matchesPrefix(file: string, prefixes: string[]) {
  return prefixes.some(prefix => file === prefix || file.startsWith(`${prefix}/`));
}

function publicPath(value: string) {
  if (/[\uFFFD\p{Cf}]/u.test(value) || relativeFile(value) !== value || PRIVATE_PATH.test(value)) return false;
  if (process.platform === 'win32' && /(?:^|\/)(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:[./]|$)|[. ](?:\/|$)/i.test(value)) return false;
  try {
    const normalized = safeText(value, 300);
    return Boolean(relativeFile(normalized)) && !PRIVATE_PATH.test(normalized);
  } catch { return false; }
}

export function eligibleWorktreePath(value: string) {
  return publicPath(value) && !GENERATED.test(value) && !value.split('/').some(part => DEFAULT_EXCLUDES.includes(part.toLowerCase()));
}

function selection(value: string, include: string[], exclude: string[]): Selected | Exclusion {
  const name = path.posix.basename(value);
  const kind: Selected | undefined = CONFIG.test(name) ? 'config' : TS_EXT.test(name) ? 'typescript' : JS_EXT.test(name) ? 'javascript' : undefined;
  if (!kind) return 'nonSource';
  if (!publicPath(value)) return 'protected';
  if (GENERATED.test(value) || value.split('/').some(part => DEFAULT_EXCLUDES.includes(part.toLowerCase()))) return 'generated';
  if (matchesPrefix(value, exclude)) return 'scope';
  // Resolver configs are allowed while narrowing source includes. Explicit exclusions apply to both.
  if (kind !== 'config' && include.length && !matchesPrefix(value, include)) return 'scope';
  return kind;
}

function terminated(output: Buffer) {
  if (!output.length) return [];
  if (output.at(-1) !== 0) throw failure('objects');
  return output.toString('utf8').slice(0, -1).split('\0');
}

function treeCatalog(output: Buffer, oidLength: number) {
  const entries = new Map<string, BlobEntry>();
  for (const record of terminated(output)) {
    const tab = record.indexOf('\t');
    const match = /^([0-7]{6}) (blob|commit) ([a-f0-9]+)$/.exec(record.slice(0, tab));
    if (tab < 0 || !match || match[3].length !== oidLength) throw failure('objects');
    entries.set(record.slice(tab + 1), { mode: match[1], oid: match[3] });
  }
  return entries;
}

function stagedCatalog(output: Buffer, oidLength: number) {
  const entries = new Map<string, BlobEntry>();
  const conflicts = new Set<string>();
  for (const record of terminated(output)) {
    const tab = record.indexOf('\t');
    const match = /^([A-Z?]) ([0-7]{6}) ([a-f0-9]+) ([0-3])$/.exec(record.slice(0, tab));
    if (tab < 0 || !match || match[3].length !== oidLength) throw failure('index');
    const value = record.slice(tab + 1);
    if (match[4] !== '0') conflicts.add(value);
    else entries.set(value, { mode: match[2], oid: match[3], sparse: match[1] === 'S' });
  }
  return { entries, conflicts };
}

async function physicalRoot(input: string): Promise<FolderRoot> {
  const real = await realpath(input);
  const actual = await lstat(real, { bigint: true });
  if (path.relative(real, input) || !actual.isDirectory()) throw failure('repository');
  return { real, dev: actual.dev, ino: actual.ino };
}

type OverlayDirectory = { kind: 'local'; dev: bigint; ino: bigint } | { kind: 'nested' | 'missing' | 'unreadable' };

function overlayBoundary(root: FolderRoot) {
  const original = new Map<string, Promise<OverlayDirectory>>();
  function inspect(directory: string, cache: typeof original): Promise<OverlayDirectory> {
    if (directory === '.') return Promise.resolve({ kind: 'local', dev: root.dev, ino: root.ino });
    const known = cache.get(directory);
    if (known) return known;
    const scan = (async (): Promise<OverlayDirectory> => {
      const parent = await inspect(path.posix.dirname(directory), cache);
      if (parent.kind !== 'local') return parent;
      const full = path.join(root.real, ...directory.split('/'));
      let info;
      try { info = await lstat(full, { bigint: true }); }
      catch (error) { return { kind: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unreadable' }; }
      if (!info.isDirectory()) return { kind: 'unreadable' };
      try {
        // The marker itself can be a directory, a linked-worktree pointer, or a symlink. Never follow it.
        await lstat(path.join(full, '.git'));
        return { kind: 'nested' };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return { kind: 'unreadable' };
        return { kind: 'local', dev: info.dev, ino: info.ino };
      }
    })();
    cache.set(directory, scan);
    return scan;
  }
  return {
    inspect: (name: string) => inspect(path.posix.dirname(name), original),
    async verify() {
      // The worktree is sampled file by file. Check for changed ancestor identity or a new checkout
      // boundary before publishing. The contained opener independently verifies every source handle.
      // A local process with write access can still alter transient markers between observations.
      const fresh = new Map<string, Promise<OverlayDirectory>>();
      const directories = [...original];
      for (let start = 0; start < directories.length; start += OPEN_BATCH) {
        await Promise.all(directories.slice(start, start + OPEN_BATCH).map(async ([directory, initial]) => {
          const before = await initial;
          if (before.kind !== 'local') return;
          const now = await inspect(directory, fresh);
          if (now.kind !== 'local' || before.dev !== now.dev || before.ino !== now.ino) throw failure('repository');
        }));
      }
    },
  };
}

async function fileStamp(file: string) {
  const info = await lstat(file, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (info) return `${info.dev}:${info.ino}:${info.mtimeNs}:${info.ctimeNs}:${info.size}`;
  return '';
}

/** Establish containment against the opened handle, then detect changes during a bounded read. */
async function readLocal(folder: FolderRoot, name: string, maxBytes: number): Promise<ReadResult> {
  const file = path.join(folder.real, ...name.split('/'));
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const parent = path.dirname(file);
      if (path.relative(parent, await realpath(parent))) return { skip: 'unreadable' };
      const link = await lstat(file);
      if (!link.isFile() || link.nlink !== 1) return { skip: 'unreadable' };
      const opened = await openContained(file, folder, true);
      const { fh, st } = opened;
      try {
        if (!opened.inside) return { skip: 'unreadable' };
        if (st.size > BigInt(maxBytes)) return { skip: 'oversized' };
        const data = Buffer.allocUnsafe(Number(st.size) + 1);
        let used = 0;
        while (used < data.length) {
          const { bytesRead } = await fh.read(data, used, data.length - used, used);
          if (!bytesRead) break;
          used += bytesRead;
        }
        const after = await fh.stat({ bigint: true });
        if (BigInt(used) === st.size && after.size === st.size && after.nlink === 1n && after.mtimeNs === st.mtimeNs && after.ctimeNs === st.ctimeNs) {
          return { data: data.subarray(0, used), stamp: `${st.dev}:${st.ino}:${st.mtimeNs}:${st.ctimeNs}:${st.size}`,
            executable: (st.mode & 0o111n) !== 0n };
        }
      } finally { await fh.close(); }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { skip: 'missing' };
      if (error instanceof NotAFile || ['ENOTDIR', 'ELOOP', 'EACCES', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) {
        return { skip: 'unreadable' };
      }
      throw error;
    }
  }
  return { skip: 'raced' };
}

async function copyIndex(git: LocalCodeGit, commit: string, untracked: boolean) {
  const folder = await physicalRoot(git.worktree);
  const source = await readLocal(folder, 'index', INDEX_BYTES);
  if ('skip' in source && source.skip !== 'missing') throw failure('index');
  if ('data' in source) {
    await writeFile(path.join(git.scratch, 'index'), source.data, { mode: 0o600 });
    // A split index points to a sibling shared index by object name. Copy only verified plain files.
    const dir = await opendir(folder.real);
    let allowed = INDEX_BYTES;
    let examined = 0;
    for await (const entry of dir) {
      if (++examined > 4_096) throw failure('index');
      const oid = entry.name.slice('sharedindex.'.length);
      if (!entry.name.startsWith('sharedindex.') || !OID.test(oid) || oid.length !== commit.length) continue;
      const shared = await readLocal(folder, entry.name, allowed);
      if ('skip' in shared) throw failure('index');
      allowed -= shared.data.length;
      await writeFile(path.join(git.scratch, entry.name), shared.data, { mode: 0o600 });
    }
  }
  if (untracked) {
    const ignore = await readLocal(await physicalRoot(git.common), 'info/exclude', CONFIG_BYTES);
    if ('data' in ignore) {
      await mkdir(path.join(git.scratch, 'info'), { recursive: true, mode: 0o700 });
      await writeFile(path.join(git.scratch, 'info', 'exclude'), ignore.data, { mode: 0o600 });
    } else if (ignore.skip !== 'missing') throw failure('index');
  }
  return 'data' in source ? source.stamp : '';
}

export function hashBlob(data: Buffer, oidLength: number) {
  return createHash(oidLength === 40 ? 'sha1' : 'sha256').update(`blob ${data.length}\0`).update(data).digest('hex');
}

function decode(data: Buffer) {
  try {
    const encoding = data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : data[0] === 0xfe && data[1] === 0xff ? 'utf-16be' : 'utf-8';
    const text = new TextDecoder(encoding, { fatal: true }).decode(data);
    return text.includes('\0') ? undefined : text;
  } catch { return undefined; }
}

interface BlobNeed { path: string; oid: string; layer: CodeLayer; kind: Selected }

async function boundedBlobs(git: LocalCodeGit, entries: BlobNeed[], reject: (kind: Exclusion) => void, reserve: (bytes: number) => void,
  receive: (entry: BlobNeed, data: Buffer) => void) {
  if (!entries.length) return;
  const input = (items: BlobNeed[]) => items.map(item => item.oid + '\n').join('');
  const sizes = (await git.revision(['cat-file', '--batch-check'], entries.length * 100, input(entries))).toString('ascii').trimEnd().split('\n');
  if (sizes.length !== entries.length) throw failure('objects');
  const pending: (BlobNeed & { size: number })[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const match = /^([a-f0-9]+) blob ([0-9]+)$/.exec(sizes[i]);
    if (!match || match[1] !== entry.oid || !Number.isSafeInteger(Number(match[2]))) { reject('unreadable'); continue; }
    const size = Number(match[2]);
    if (size > (entry.kind === 'config' ? CONFIG_BYTES : CODE_MAX_FILE_BYTES)) { reject('oversized'); continue; }
    reserve(size);
    pending.push({ ...entry, size });
  }
  for (let start = 0; start < pending.length;) {
    let end = start;
    let size = 0;
    while (end < pending.length && end - start < 200 && size + pending[end].size + 100 <= BLOB_BATCH_BYTES) size += pending[end++].size + 100;
    const batch = pending.slice(start, end);
    const output = await git.revision(['cat-file', '--batch'], size, input(batch));
    let offset = 0;
    for (const entry of batch) {
      const delimiter = output.indexOf(10, offset);
      if (delimiter < 0 || output.toString('ascii', offset, delimiter) !== `${entry.oid} blob ${entry.size}`) throw failure('objects');
      const content = output.subarray(delimiter + 1, delimiter + 1 + entry.size);
      offset = delimiter + entry.size + 2;
      if (output[offset - 1] !== 10 || hashBlob(content, entry.oid.length) !== entry.oid) throw failure('objects');
      receive(entry, content);
    }
    if (offset !== output.length) throw failure('objects');
    start = end;
  }
}

export function changes(before: Map<string, BlobEntry>, after: Map<string, BlobEntry>, ignored = new Set<string>()): LayerChange[] {
  const result: LayerChange[] = [];
  const removed = new Map<string, string[]>();
  const added = new Map<string, string[]>();
  const associate = (mapping: Map<string, string[]>, oid: string, value: string) => {
    const paths = mapping.get(oid);
    if (paths) paths.push(value);
    else mapping.set(oid, [value]);
  };
  for (const [value, entry] of before) {
    if (ignored.has(value)) continue;
    const next = after.get(value);
    if (!next) associate(removed, entry.oid, value);
    else if (entry.oid !== next.oid || entry.mode !== next.mode) result.push({ path: value, kind: 'modified' });
  }
  for (const [value, entry] of after) if (!ignored.has(value) && !before.has(value)) associate(added, entry.oid, value);
  for (const [oid, paths] of removed) {
    const replacement = added.get(oid);
    if (paths.length === 1 && replacement?.length === 1) {
      result.push({ path: replacement[0], previousPath: paths[0], kind: 'renamed' });
      added.delete(oid);
    } else for (const value of paths) result.push({ path: value, kind: 'deleted' });
  }
  for (const paths of added.values()) for (const value of paths) result.push({ path: value, kind: 'added' });
  return result;
}

export function mergeChanges(staged: LayerChange[], working: LayerChange[]) {
  const combined = new Map<string, CodeChange>();
  for (const [layer, records] of [['staged', staged], ['working', working]] as const) {
    for (const record of records) {
      const previous = combined.get(record.path);
      combined.set(record.path, { ...previous, path: record.path, [layer]: record.kind, ...(record.previousPath ? { previousPath: record.previousPath } : {}) });
    }
  }
  return [...combined.values()].sort((a, b) => order(a.path, b.path));
}

/** Pin a worktree and its index for bounded local inspection without the original Git config. */
export async function inspectCodeWorktree<T>(root: string, commit: string, inspect: (checkout: {
  git: LocalCodeGit;
  committed: Map<string, BlobEntry>;
  staged: Map<string, BlobEntry>;
  conflicts: Set<string>;
  untracked: string[];
  read(name: string, bytes: number): Promise<ReadResult | { skip: 'nested' }>;
}) => Promise<T>): Promise<T> {
  return withLocalCodeGit(root, commit, async git => {
    const folder = await physicalRoot(root);
    const boundary = overlayBoundary(folder);
    const index = await copyIndex(git, commit, true);
    const catalogLimit = 2 * 1024 ** 2;
    const [tree, stagedList, untrackedList] = await Promise.all([
      git.revision(['ls-tree', '-r', '-z', '--full-tree', commit, '--'], catalogLimit, '', 'listing'),
      git.revision(['ls-files', '--cached', '--stage', '-t', '-z'], catalogLimit, '', 'listing'),
      git.revision(['ls-files', '--others', '--exclude-standard', '-z',
        ...DEFAULT_EXCLUDES.map(name => `--exclude=${name}/`)], catalogLimit, '', 'listing'),
    ]);
    const staged = stagedCatalog(stagedList, commit.length);
    const sampled = new Map<string, string>();
    const result = await inspect({
      git, committed: treeCatalog(tree, commit.length), staged: staged.entries, conflicts: staged.conflicts,
      untracked: terminated(untrackedList),
      read: async (name, bytes) => {
        if (!eligibleWorktreePath(name)) return { skip: 'unreadable' };
        const location = await boundary.inspect(name);
        if (location.kind !== 'local') return { skip: location.kind };
        const value = await readLocal(folder, name, bytes);
        if ('data' in value) sampled.set(name, value.stamp);
        else if (value.skip === 'missing') sampled.set(name, '');
        return value;
      },
    });
    await boundary.verify();
    if (index !== await fileStamp(path.join(git.worktree, 'index'))) throw failure('indexChanged');
    const files = [...sampled];
    for (let start = 0; start < files.length; start += OPEN_BATCH) {
      await Promise.all(files.slice(start, start + OPEN_BATCH).map(async ([name, previous]) => {
        if (previous !== await fileStamp(path.join(folder.real, ...name.split('/')))) throw failure('repository');
      }));
    }
    const now = await physicalRoot(folder.real);
    if (now.dev !== folder.dev || now.ino !== folder.ino) throw failure('repository');
    return result;
  });
}

async function collect(git: LocalCodeGit, folder: FolderRoot, commit: string, options: CodeBuildOptions): Promise<CodeSourceCollection> {
  const include = pathPrefixes(options.include);
  const exclude = pathPrefixes(options.exclude);
  const committed = treeCatalog(await git.revision(['ls-tree', '-r', '-z', '--full-tree', commit, '--'], CATALOG_BYTES, '', 'listing'), commit.length);
  let staged = committed;
  let indexStamp = '';
  let conflicts = new Set<string>();
  const untracked = new Set<string>();
  const effective = options.mode === 'effective';
  const overlay = effective ? overlayBoundary(folder) : undefined;
  if (effective) {
    indexStamp = await copyIndex(git, commit, options.untracked);
    const index = stagedCatalog(await git.revision(['ls-files', '--cached', '--stage', '-t', '-z'], CATALOG_BYTES, '', 'listing'), commit.length);
    staged = index.entries;
    conflicts = index.conflicts;
    if (options.untracked) {
      const listed = await git.revision(['ls-files', '--others', '--exclude-standard', '-z',
        ...DEFAULT_EXCLUDES.map(name => `--exclude=${name}/`)], CATALOG_BYTES, '', 'listing');
      for (const value of terminated(listed)) if (!staged.has(value) && !conflicts.has(value)) untracked.add(value);
    }
  }
  const excluded: Partial<Record<Exclusion, number>> = {};
  let complete = true;
  const omit = (reason: Exclusion) => {
    excluded[reason] = (excluded[reason] ?? 0) + 1;
    if (reason === 'oversized' || reason === 'unreadable' || reason === 'encoding' || reason === 'conflict' || reason === 'configurationLimit') complete = false;
  };
  const selected = new Map<string, Selected>();
  const unknown = new Set<string>();
  const before = new Map<string, BlobEntry>();
  const index = new Map<string, BlobEntry>();
  const working = new Map<string, BlobEntry>();
  let sourceCount = 0;
  let configCount = 0;
  const candidates = [...new Set([...committed.keys(), ...staged.keys(), ...conflicts, ...untracked])].sort(order);
  for (const value of candidates) {
    const kind = selection(value, include, exclude);
    if (kind !== 'typescript' && kind !== 'javascript' && kind !== 'config') { omit(kind); continue; }
    if (conflicts.has(value)) { omit('conflict'); continue; }
    const previous = committed.get(value);
    const current = staged.get(value);
    const regular = isRegular(current);
    if (current && !regular) omit('nonRegular');
    if (isRegular(previous)) before.set(value, previous!);
    if (regular) index.set(value, current!);
    if (!regular && !untracked.has(value)) continue;
    if (!regular && overlay && (await overlay.inspect(value)).kind === 'nested') { omit('nestedCheckout'); continue; }
    if (kind === 'config' && ++configCount > CONFIG_FILES) { unknown.add(value); omit('configurationLimit'); continue; }
    if (kind !== 'config' && ++sourceCount > CODE_MAX_FILES) throw failure('files');
    selected.set(value, kind);
  }

  let reserved = 0;
  const reserve = (bytes: number) => {
    reserved += bytes;
    if (reserved > CODE_MAX_SOURCE_BYTES) throw failure('sourceBytes');
  };
  const materialized = new Map<string, Materialized>();
  const pending: BlobNeed[] = [];
  const receive = (entry: BlobNeed, data: Buffer) => {
    const text = decode(data);
    if (text === undefined) { omit('encoding'); return; }
    materialized.set(entry.path, { oid: entry.oid, bytes: data.length, text, layer: entry.layer });
  };
  const items = [...selected.entries()];
  for (let start = 0; start < items.length; start += OPEN_BATCH) {
    const batch = items.slice(start, start + OPEN_BATCH);
    const data = overlay ? await Promise.all(batch.map(async ([value, kind]) => {
      const location = await overlay.inspect(value);
      if (location.kind !== 'local') return { skip: location.kind } as const;
      return readLocal(folder, value, kind === 'config' ? CONFIG_BYTES : CODE_MAX_FILE_BYTES);
    })) : [];
    for (const [i, [value, kind]] of batch.entries()) {
      const entry = index.get(value);
      const original = before.get(value);
      const layer = entry?.oid === original?.oid && entry?.mode === original?.mode ? 'committed' : 'staged';
      const disk = data[i];
      if (disk && 'data' in disk) {
        const oid = hashBlob(disk.data, commit.length);
        // A normal CRLF checkout is clean against an LF blob. Keep the true bytes for revision identity.
        const normalized = entry && oid !== entry.oid && disk.data.includes('\r\n') && !disk.data.includes(0)
          ? hashBlob(Buffer.from(disk.data.toString('utf8').replace(/\r\n/g, '\n')), commit.length) : undefined;
        const changeOid = normalized === entry?.oid && entry ? entry.oid : oid;
        const mode = entry?.mode ?? '100644';
        working.set(value, { oid: changeOid, mode });
        reserve(disk.data.length);
        receive({ path: value, oid, kind, layer: changeOid === entry?.oid ? layer : 'working_tree' }, disk.data);
      } else if (!disk || disk.skip === 'nested' || disk.skip === 'missing' && entry?.sparse) {
        if (disk?.skip === 'nested') omit('nestedCheckout');
        if (entry) {
          working.set(value, entry);
          pending.push({ path: value, oid: entry.oid, layer, kind });
        }
      } else if (disk.skip !== 'missing') {
        unknown.add(value);
        omit(disk.skip === 'oversized' ? 'oversized' : 'unreadable');
      }
    }
  }
  await boundedBlobs(git, pending, omit, reserve, receive);
  await overlay?.verify();
  if (effective && indexStamp !== await fileStamp(path.join(git.worktree, 'index'))) throw failure('indexChanged');
  const now = await physicalRoot(folder.real);
  if (now.dev !== folder.dev || now.ino !== folder.ino) throw failure('repository');

  const allChanges = effective ? mergeChanges(changes(before, index), changes(index, working, unknown)) : [];
  const fingerprint = createHash('sha256').update(JSON.stringify([commit, options.mode, include, exclude, effective && options.untracked, excluded]));
  const files: CodeSourceCollection['files'] = [];
  const configs: CodeSourceCollection['configs'] = [];
  let sourceBytes = 0;
  for (const [value, kind] of items) {
    const source = materialized.get(value);
    if (!source) continue;
    fingerprint.update(JSON.stringify([value, source.oid, source.layer]));
    if (kind === 'config') configs.push({ path: value, text: source.text });
    else {
      sourceBytes += source.bytes;
      files.push({ path: value, contentId: source.oid, bytes: source.bytes, layer: source.layer, language: kind, text: source.text });
    }
  }
  // Capture changes in staging even if the editor has restored equivalent effective source text.
  for (const item of allChanges) fingerprint.update(JSON.stringify([item, index.get(item.path)?.oid]));
  return {
    files, configs,
    manifest: { commit, mode: options.mode, complete, fingerprint: fingerprint.digest('hex'), fileCount: files.length, sourceBytes,
      changeCount: allChanges.length, changes: allChanges.slice(0, CHANGE_DETAILS), excluded },
  };
}

/** Collect code and resolver configuration for use inside the restricted semantic worker. */
export async function collectCodeSources(root: string, commit: string, options: CodeBuildOptions): Promise<CodeSourceCollection> {
  if (!path.isAbsolute(root) || !OID.test(commit) || !['committed', 'effective'].includes(options.mode) || typeof options.untracked !== 'boolean') {
    throw failure('repository');
  }
  try {
    const folder = await physicalRoot(root);
    return await withLocalCodeGit(root, commit, git => collect(git, folder, commit, options));
  } catch (error) {
    if (error instanceof CodeSourceError) throw error;
    if (error instanceof CodeIntakeError) throw new CodeSourceError(error.message);
    throw failure('repository');
  }
}
