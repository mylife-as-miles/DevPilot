import { createHash } from 'node:crypto';
import { lstat, open, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { runGit } from '../services/git';
import type { SessionMeta } from '../../shared/protocol';

export interface ProjectScope {
  id: string;
  name: string;
  root: string;
  branch: string;
  commitSha: string;
  worktree: string;
  git: boolean;
}

export function digest(...parts: string[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

async function identity(dir: string) {
  const s = await stat(dir, { bigint: true });
  if (!s.isDirectory()) throw new Error('The project folder could not be identified.');
  return s.ino ? digest(String(s.dev), String(s.ino), String(s.birthtimeNs)) : digest(dir);
}

function inside(root: string, candidate: string) {
  const rel = path.relative(root, candidate);
  return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

async function linkedWorktree(root: string, common: string, worktree: string) {
  // Git follows a .git file even when another checkout did not register this folder.
  // Shared memory requires the managed worktree's reciprocal pointer as well.
  if (path.dirname(worktree) !== path.join(common, 'worktrees')) return false;
  const pointer = path.join(worktree, 'gitdir');
  const info = await lstat(pointer).catch(() => undefined);
  if (!info?.isFile() || info.size > 16_384) return false;
  const file = await open(pointer, 'r');
  try {
    const buffer = Buffer.alloc(16_385);
    const { bytesRead } = await file.read(buffer);
    const name = buffer.subarray(0, bytesRead).toString('utf8').replace(/\r?\n$/, '');
    return bytesRead < buffer.length && Boolean(name) && path.relative(path.resolve(worktree, name), path.join(root, '.git')) === '';
  } finally {
    await file.close();
  }
}

export async function projectScope(meta: Pick<SessionMeta, 'cwd' | 'chat' | 'custom'>): Promise<ProjectScope | undefined> {
  if (!meta.cwd || meta.chat || meta.custom) return;
  const cwd = await realpath(meta.cwd);
  // Project identity follows the checkout attached to the session, even when the process was
  // launched by a Git command with its own index, worktree or object-store environment.
  const env: NodeJS.ProcessEnv = { GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1' };
  for (const key of Object.keys(process.env)) {
    if (/^git_/i.test(key) && !Object.hasOwn(env, key)) env[key] = undefined;
  }
  const opts = { timeoutMs: 550, maxBytes: 20_000, env };
  const git = await runGit(cwd, ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir', '--git-dir'], opts);
  if (git.code !== 0) {
    // A failed Git probe must not silently reinterpret a Git store as an unrelated plain folder.
    if (git.timedOut || git.truncated || !git.missing && !/not a git repository/i.test(git.stderr)) throw new Error('The project folder could not be identified.');
    return { id: digest('folder', await identity(cwd)), root: cwd, name: path.basename(cwd), branch: '', commitSha: '', worktree: '', git: false };
  }
  const locations = git.stdout.replace(/\r?\n$/, '').split(/\r?\n/);
  const [top, common, current] = locations;
  if (locations.length !== 3 || !top || !common || !current || git.truncated) throw new Error('The Git project could not be identified.');
  const [root, repoDir, workDir, branch] = await Promise.all([
    realpath(top), realpath(common), realpath(current),
    runGit(cwd, ['symbolic-ref', '--quiet', 'HEAD'], opts),
  ]);
  if (!inside(root, cwd) || branch.timedOut || branch.truncated || branch.code !== 0 && branch.code !== 1) throw new Error('The current Git revision could not be identified.');
  const ref = branch.code === 0 ? branch.stdout.trim() : '';
  if (ref && !ref.startsWith('refs/heads/')) throw new Error('The current Git branch could not be identified.');
  const head = await runGit(cwd, ['rev-parse', '--verify', '--end-of-options', ref || 'HEAD'], opts);
  if (head.timedOut || head.truncated) throw new Error('The current Git revision could not be identified.');
  const commitSha = head.code === 0 && /^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(head.stdout.trim()) ? head.stdout.trim() : '';
  const label = ref ? ref.slice('refs/heads/'.length) : commitSha ? 'detached' : '';
  const primary = path.relative(workDir, repoDir) === '' && path.relative(repoDir, path.join(root, '.git')) === '';
  const shared = primary || await linkedWorktree(root, repoDir, workDir);
  return {
    id: digest(shared ? 'git' : 'separate-checkout', await identity(shared ? repoDir : root)), root,
    name: path.basename(shared && path.basename(repoDir) === '.git' ? path.dirname(repoDir) : root),
    branch: label, commitSha, worktree: await identity(shared ? workDir : root), git: true,
  };
}

const CREDENTIAL = /(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-(?:ant-|proj-)?[a-z\d_-]{12,}|gh[pousr]_[a-z\d]{16,}|github_pat_[a-z\d_]{16,}|xox[baprs]-[a-z\d-]{12,}|AKIA[A-Z\d]{16})\b|\bbearer\s+[\w.~-]{8,}|\b(?:[\w-]*(?:password|passwd|api[_-]?key|access[_-]?key|token|secret|session[_-]?(?:cookie|id))|cookie|authorization)['"`]?\s*[:=]\s*['"`]?[^\s'"`]{4,}|[a-z][a-z\d+.-]*:\/\/[^/\s:@]+:[^/\s@]+@|\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,})/i;
const PRIVATE_FILE = /(?:^|\/)(?:\.env(?:[./]|$)|\.ssh(?:\/|$)|\.aws(?:\/|$)|\.claude(?:\/|$)|\.codex(?:\/|$)|\.git(?:\/|$)|\.npmrc(?:\/|$)|\.netrc(?:\/|$)|auth\.json$|credentials(?:\.|\/|$)|id_(?:rsa|ed25519)(?:\.|$))|\.(?:pem|key|pfx|p12|kdbx)$/i;

export function safeText(value: string, max: number): string {
  const text = value.normalize('NFKC').replace(/\r\n?/g, '\n').trim();
  if (!text || text.length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) throw new Error('Enter a short piece of project knowledge.');
  if (CREDENTIAL.test(text)) throw new Error('Project memory cannot include credentials.');
  return text;
}

export function visibleText(value: string): string {
  return CREDENTIAL.test(value.normalize('NFKC')) ? '[Credential removed]' : value;
}

export function relativeFile(value: string): string | undefined {
  const file = value.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!file || file.length > 300 || /[\x00-\x1f<>:"|?*%]/.test(file) ||
      file.split('/').some(part => !part || part === '.' || part === '..') || PRIVATE_FILE.test(file) || CREDENTIAL.test(file)) return;
  return file;
}

export async function containedFile(root: string, value: string): Promise<string | undefined> {
  const file = relativeFile(value);
  if (!file) return;
  let candidate = path.resolve(root, file);
  // A deleted file may still be cited. Check its nearest existing ancestor for symlink escapes.
  while (candidate !== root) {
    try {
      const actual = await realpath(candidate);
      const rel = path.relative(root, actual);
      if (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel) &&
          (!rel || relativeFile(rel))) return file;
      return;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT' || (await lstat(candidate).catch(() => undefined))?.isSymbolicLink()) return;
      candidate = path.dirname(candidate);
    }
  }
  return file;
}

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'this', 'that', 'when', 'into', 'have', 'use', 'what', 'how', 'find']);
export function words(text: string, max: number): string[] {
  return [...new Set(text.toLowerCase().match(/[a-z0-9_][a-z0-9_+-]{2,39}/g) ?? [])].filter(word => !STOP.has(word)).slice(0, max);
}
