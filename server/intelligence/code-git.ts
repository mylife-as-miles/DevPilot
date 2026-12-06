import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { lstat, mkdtemp, open, opendir, realpath, rm } from 'node:fs/promises';
import { devNull, tmpdir } from 'node:os';
import path from 'node:path';
import { MAX_CODE_FILES } from '../../shared/codebase';
import { findProgram, projectFolders } from '../util/which';

const GIT_TIMEOUT = 5_000;
const STORAGE_ENTRIES = 65_536;
const OID = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;

const ERRORS = {
  git: 'Git could not read the pinned local revision.',
  tool: 'A trusted Git installation is required to index this project.',
  repository: 'Code indexing requires a standard local Git checkout or a registered Git worktree.',
  objects: 'This checkout uses external or unsupported Git object storage.',
  listing: 'The Git file listing exceeded the scan limit.',
  files: `Code indexing supports up to ${MAX_CODE_FILES} eligible files per revision.`,
  fileBytes: 'An eligible TypeScript file exceeds the 256 KiB source limit.',
  inputBytes: 'Changed TypeScript files exceed the 16 MiB scan limit.',
  symbols: 'TypeScript declarations exceed the code index limit.',
  imports: 'Relative imports exceed the code index limit.',
  draft: 'Code index metadata exceeds the scan limit.',
  parse: 'An eligible TypeScript file could not be parsed as UTF-8 source.',
} as const;

export class CodeIntakeError extends Error {
  constructor(reason: keyof typeof ERRORS) { super(ERRORS[reason]); }
}

const ENV_KEYS = /^(?:path|pathext|systemroot|windir|temp|tmp|tmpdir)$/i;

function gitEnvironment(): NodeJS.ProcessEnv {
  const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => ENV_KEYS.test(key)));
  return {
    ...environment, LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: devNull, GIT_ALLOW_PROTOCOL: '',
    GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1',
  };
}

function git(gitPath: string, args: string[], env: NodeJS.ProcessEnv, maxBuffer: number, input = '', oversized: 'git' | 'listing' = 'git') {
  return new Promise<Buffer>((resolve, reject) => {
    const child = execFile(gitPath, args, {
      cwd: path.dirname(gitPath), env, maxBuffer, timeout: GIT_TIMEOUT, windowsHide: true, encoding: 'buffer',
    }, (error, stdout) => {
      if (!error) return resolve(stdout);
      reject(new CodeIntakeError(error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? oversized : 'git'));
    });
    child.stdin?.on('error', () => {});
    child.stdin?.end(input);
  });
}

function samePath(a: string, b: string) { return path.relative(a, b) === ''; }

async function realDirectory(directory: string) {
  if (!(await lstat(directory)).isDirectory() || !samePath(directory, await realpath(directory))) {
    throw new CodeIntakeError('repository');
  }
  return directory;
}

async function readPointer(file: string) {
  const before = await lstat(file);
  if (!before.isFile() || before.size > 16_384) throw new CodeIntakeError('repository');
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || opened.dev !== before.dev || opened.ino !== before.ino) throw new CodeIntakeError('repository');
    const buffer = Buffer.alloc(16_385);
    const { bytesRead } = await handle.read(buffer);
    const value = buffer.toString('utf8', 0, bytesRead).replace(/\r?\n$/, '');
    if (!value || bytesRead === buffer.length || /[\r\n\0\uFFFD]/.test(value)) throw new CodeIntakeError('repository');
    return value;
  } finally { await handle.close(); }
}

async function gitDirectories(root: string) {
  const marker = path.join(root, '.git');
  if ((await lstat(marker)).isDirectory()) {
    const common = await realDirectory(marker);
    return { common, worktree: common };
  }
  const pointer = await readPointer(marker);
  if (!pointer.startsWith('gitdir: ')) throw new CodeIntakeError('repository');
  const worktree = await realDirectory(path.resolve(root, pointer.slice(8)));
  if (path.basename(path.dirname(worktree)) !== 'worktrees') throw new CodeIntakeError('repository');
  const common = await realDirectory(path.dirname(path.dirname(worktree)));
  const back = await readPointer(path.join(worktree, 'gitdir'));
  const relativeCommon = await readPointer(path.join(worktree, 'commondir'));
  if (!samePath(path.resolve(worktree, back), marker) || !samePath(path.resolve(worktree, relativeCommon), common)) {
    throw new CodeIntakeError('repository');
  }
  return { common, worktree };
}

async function exists(file: string) {
  return lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
}

async function checkStorageDirectory(directory: string, objects: string, seen = { entries: 0 }) {
  const dir = await opendir(directory);
  for await (const entry of dir) {
    if (++seen.entries > STORAGE_ENTRIES || entry.isSymbolicLink()) throw new CodeIntakeError('objects');
    const objectSubdir = directory === objects && (entry.name === 'pack' || /^[a-f0-9]{2}$/.test(entry.name));
    const chain = directory === path.join(objects, 'pack') && entry.name === 'multi-pack-index.d';
    if (objectSubdir || chain) {
      const nested = await realDirectory(path.join(directory, entry.name));
      await checkStorageDirectory(nested, objects, seen);
    }
  }
}

async function objectDirectory(root: string) {
  try {
    const { common, worktree } = await gitDirectories(await realDirectory(root));
    const objects = path.join(common, 'objects');
    await realDirectory(objects);
    await checkStorageDirectory(objects, objects);
    for (const name of ['alternates', 'http-alternates']) {
      if (await exists(path.join(objects, 'info', name))) throw new CodeIntakeError('objects');
    }
    return { common, worktree, objects };
  } catch (error) {
    if (error instanceof CodeIntakeError) throw error;
    throw new CodeIntakeError('repository');
  }
}

export interface LocalCodeGit {
  common: string;
  worktree: string;
  scratch: string;
  revision(args: string[], max: number, input?: string, oversized?: 'listing'): Promise<Buffer>;
}

/** Run Git against the verified local object store, with no checkout configuration or network. */
export async function withLocalCodeGit<T>(root: string, commit: string, run: (git: LocalCodeGit) => Promise<T>): Promise<T> {
  if (!path.isAbsolute(root) || !OID.test(commit)) throw new CodeIntakeError('repository');
  const gitPath = findProgram('git', { outside: projectFolders(root) });
  if (!gitPath) throw new CodeIntakeError('tool');
  const { common, worktree, objects } = await objectDirectory(root);
  const scratch = await mkdtemp(path.join(tmpdir(), 'devpilot-code-git-'));
  try {
    const env = gitEnvironment();
    // A scratch Git config avoids local include hooks, replace refs, remotes and promisor settings.
    await git(gitPath, ['init', '--bare', '--template=', `--object-format=${commit.length === 40 ? 'sha1' : 'sha256'}`, scratch], env, 8_192);
    const revision: LocalCodeGit['revision'] = (args, max, input, oversized) => git(gitPath,
      [`--git-dir=${scratch}`, `--work-tree=${root}`, ...args], { ...env, GIT_OBJECT_DIRECTORY: objects }, max, input, oversized);
    if ((await revision(['cat-file', '-t', commit], 8_192)).toString().trim() !== 'commit') throw new CodeIntakeError('git');
    return await run({ common, worktree, scratch, revision });
  } finally { await rm(scratch, { recursive: true, force: true }); }
}
