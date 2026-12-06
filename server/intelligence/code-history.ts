import { constants } from 'node:fs';
import { lstat, open, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { CodeChangeKind, CodeEvidenceComparison, CodeHistoryItem, CodeHistoryWindow } from '../../shared/code-intelligence';
import { withLocalCodeGit, type LocalCodeGit } from './code-intake';
import { relativeFile } from './scope';

const OBJECT = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const SHALLOW_BYTES = 64_000;
const HISTORY_BYTES = 240_000;

async function copyShallow(git: LocalCodeGit) {
  const source = path.join(git.common, 'shallow');
  const info = await lstat(source).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  if (!info) return false;
  if (!info.isFile() || info.size > SHALLOW_BYTES) throw new Error('The shallow Git boundary cannot be read safely.');
  const file = await open(source, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const opened = await file.stat();
    if (!opened.isFile() || opened.ino !== info.ino || opened.dev !== info.dev || opened.size > SHALLOW_BYTES) {
      throw new Error('The shallow Git boundary changed while reading.');
    }
    const buffer = Buffer.alloc(SHALLOW_BYTES + 1);
    const { bytesRead } = await file.read(buffer);
    const value = buffer.toString('ascii', 0, bytesRead).trimEnd();
    if (bytesRead > SHALLOW_BYTES || !value.split('\n').every(item => OBJECT.test(item))) {
      throw new Error('The shallow Git boundary is invalid.');
    }
    await writeFile(path.join(git.scratch, 'shallow'), value + '\n', { flag: 'wx', mode: 0o600 });
    return true;
  } finally { await file.close(); }
}

function parseHistory(output: Buffer, requested: string, limit: number): CodeHistoryItem[] {
  const tokens = new TextDecoder('utf-8', { fatal: true }).decode(output).split('\0');
  let current = requested;
  const items: CodeHistoryItem[] = [];
  for (let i = 0; i < tokens.length;) {
    const token = tokens[i++];
    if (!token) continue;
    if (!token.startsWith('\x1e')) throw new Error('The Git history record is invalid.');
    const commit = token.slice(1);
    const parentLine = tokens[i++];
    const timestamp = Number(tokens[i++]) * 1000;
    if (!OBJECT.test(commit) || !Number.isSafeInteger(timestamp) || timestamp < 0 || parentLine === undefined) break;
    const parents = parentLine ? parentLine.split(' ') : [];
    if (parents.length > 16 || parents.some(parent => !OBJECT.test(parent))) break;
    let observation: CodeHistoryItem | undefined;
    while (i < tokens.length && !tokens[i].startsWith('\x1e')) {
      const status = tokens[i++].trim();
      if (!status) continue;
      if (!/^(?:[ADMT]|R\d{1,3})$/.test(status)) throw new Error('The Git history status is unsupported.');
      const previous = tokens[i++];
      const renamed = status[0] === 'R';
      const file = renamed ? tokens[i++] : previous;
      if (file !== current) continue;
      if (relativeFile(file) !== file) break;
      const change: CodeChangeKind = renamed ? 'renamed' : status === 'A' ? 'added' : status === 'D' ? 'deleted' : 'modified';
      if (renamed && relativeFile(previous) !== previous) break;
      observation = { commit, parents, timestamp, change, path: file, ...(renamed ? { previousPath: previous } : {}) };
    }
    if (observation) {
      items.push(observation);
      if (observation.previousPath) current = observation.previousPath;
      if (items.length >= limit) break;
    }
  }
  return items;
}

export async function readCodeHistory(root: string, head: string, file: string, limit = 100): Promise<CodeHistoryWindow> {
  if (relativeFile(file) !== file || !Number.isInteger(limit) || limit < 1 || limit > 250) throw new Error('Invalid code history request.');
  return withLocalCodeGit(root, head, async git => {
    const shallow = await copyShallow(git);
    const output = await git.revision([
      '--literal-pathspecs', 'log', '--first-parent', '--follow', '--no-ext-diff', '--no-textconv', '--no-notes',
      '--no-show-signature', '--format=%x1e%H%x00%P%x00%ct%x00', '--name-status', '-z', `--max-count=${limit}`, head, '--', file,
    ], HISTORY_BYTES);
    return { head, items: parseHistory(output, file, limit), shallow, limit };
  });
}

async function blobs(git: LocalCodeGit, commit: string, files: string[]) {
  const output = await git.revision(['--literal-pathspecs', 'ls-tree', '-z', '--full-tree', commit, '--', ...files], 32_000);
  const paths = new Map<string, string>();
  for (const row of new TextDecoder('utf-8', { fatal: true }).decode(output).split('\0')) {
    const match = /^100(?:644|755) blob ([a-f0-9]+)\t(.+)$/.exec(row);
    if (match && OBJECT.test(match[1]) && files.includes(match[2])) paths.set(match[2], match[1]);
  }
  return paths;
}

export async function compareCodeEvidence(root: string, head: string, basis: string, files: string[]): Promise<CodeEvidenceComparison> {
  if (!OBJECT.test(basis) || !files.length || files.length > 16 || files.some(file => relativeFile(file) !== file)) {
    throw new Error('Invalid code evidence comparison.');
  }
  const result: CodeEvidenceComparison = { basis, head, files: files.map(path => ({ path, state: 'unknown' })) };
  return withLocalCodeGit(root, head, async git => {
    const past = await blobs(git, basis, files).catch(() => undefined);
    if (!past) return result;
    const current = await blobs(git, head, files);
    for (const item of result.files) {
      const previous = past.get(item.path);
      const now = current.get(item.path);
      if (previous) item.state = !now ? 'removed' : now === previous ? 'unchanged' : 'changed';
    }
    return result;
  });
}
