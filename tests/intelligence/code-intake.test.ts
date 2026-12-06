import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { indexCodebase } from '../../server/intelligence/code-intake';
import { MAX_CODE_FILE_SYMBOLS, MAX_CODE_FILES } from '../../shared/codebase';

const temporary: string[] = [];

function git(root: string, ...args: string[]) {
  return execFileSync('git', ['-C', root, ...args], {
    env: { ...process.env, GIT_AUTHOR_NAME: 'Code graph tests', GIT_AUTHOR_EMAIL: 'test@example.invalid',
      GIT_COMMITTER_NAME: 'Code graph tests', GIT_COMMITTER_EMAIL: 'test@example.invalid' },
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

async function repository() {
  const folder = await mkdtemp(path.join(tmpdir(), 'devpilot-code-test-'));
  temporary.push(folder);
  // On macOS /var resolves to /private/var, as it does in the trusted project scope.
  const root = await realpath(folder);
  git(root, 'init', '--initial-branch=main', '--quiet');
  git(root, 'commit', '--quiet', '--allow-empty', '-m', 'Initial commit');
  return root;
}

async function source(root: string, name: string, contents: string) {
  const file = path.join(root, name);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, contents);
}

function commit(root: string) {
  git(root, 'add', '--all');
  git(root, 'commit', '--quiet', '-m', 'Update fixture');
  return git(root, 'rev-parse', 'HEAD');
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(temporary.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

describe('committed TypeScript intake', () => {
  it('extracts declarations and local import edges from the pinned commit without retaining source', async () => {
    const root = await repository();
    await source(root, 'src/checkout.ts', [
      "import { payable } from './payment.js';",
      "import client from 'external-service';",
      "import bad from '../../private/escape';",
      "import unsafe from './.env.ts';",
      "export * from './future/index';",
      'export interface Checkout { count: number }',
      'export type Currency = string;',
      'export enum Status { Pending }',
      'export namespace Rules {}',
      'class CheckoutService {}',
      'export { CheckoutService as CheckoutController };',
      'export default function quoteTotal() { return payable; }',
      'const [first, { amount: total }] = input;',
      "const ghp_1234567890abcdefghij = 'a real credential-shaped identifier should be omitted';",
      "const credential = 'sk-proj-never-persist-this-source';",
    ].join('\n'));
    await source(root, 'src/payment.tsx', 'export const payable = <span>never persist this UI string</span>;');
    await source(root, 'src/.env.ts', 'export const environmentSecret = 1;');
    await source(root, 'vendor/sdk.ts', 'export const vendored = 1;');
    await source(root, 'src/app.js', 'export const plainJavaScript = 1;');
    const sha = commit(root);
    await source(root, 'src/checkout.ts', 'export const unsavedWorkingTreeVersion = 2;');
    await source(root, 'src/untracked.ts', 'export const untracked = 3;');
    const draft = await indexCodebase(root, sha, []);
    expect(draft).toMatchObject({ parsed: 2, commit: sha });
    expect(draft.files.map(file => file.path)).toEqual(['src/checkout.ts', 'src/payment.tsx']);
    const [checkout, payment] = draft.files;
    expect(checkout.imports).toEqual(['./payment.js', './future/index']);
    expect(checkout.dependencies).toEqual(['src/payment.tsx']);
    expect(checkout.symbols).toEqual([
      { name: 'Checkout', kind: 'interface', line: 6, exported: true },
      { name: 'Currency', kind: 'type', line: 7, exported: true },
      { name: 'Status', kind: 'enum', line: 8, exported: true },
      { name: 'Rules', kind: 'namespace', line: 9, exported: true },
      { name: 'CheckoutService', kind: 'class', line: 10, exported: true },
      { name: 'quoteTotal', kind: 'function', line: 12, exported: true },
      { name: 'first', kind: 'variable', line: 13, exported: false },
      { name: 'total', kind: 'variable', line: 13, exported: false },
      { name: 'credential', kind: 'variable', line: 15, exported: false },
    ]);
    expect(payment.symbols).toEqual([{ name: 'payable', kind: 'variable', line: 1, exported: true }]);
    expect(JSON.stringify(draft)).not.toMatch(/never.persist|ghp_|external-service|private\/escape|untracked|unsavedWorkingTreeVersion/);
  });

  it('reuses blobs and resolves changes to imports of unchanged files', async () => {
    const root = await repository();
    await source(root, 'app.mts', "export * from './checkout.service';");
    const initial = await indexCodebase(root, commit(root), []);
    expect(initial.files[0].dependencies).toEqual([]);
    const unchanged = await indexCodebase(root, initial.commit, initial.files);
    expect(unchanged).toEqual({ ...initial, parsed: 0 });

    await source(root, 'checkout.service/index.ts', 'export function placeOrder() {}');
    const added = await indexCodebase(root, commit(root), initial.files);
    expect(added.parsed).toBe(1);
    expect(added.files[0].dependencies).toEqual(['checkout.service/index.ts']);
    expect(added.files[0].symbols).toEqual(initial.files[0].symbols);

    git(root, 'rm', 'checkout.service/index.ts');
    const removed = await indexCodebase(root, commit(root), added.files);
    expect(removed.parsed).toBe(0);
    expect(removed.files).toEqual(initial.files);
  });

  it('reads registered worktrees while ignoring environment and treating symlinks as non-source', async () => {
    const root = await repository();
    const foreign = await repository();
    await source(foreign, 'foreign.ts', 'export const foreignSecret = 2;');
    const foreignCommit = commit(foreign);
    await source(root, 'local.ts', 'export class Local {}');
    commit(root);
    const worktree = path.join(root, 'linked');
    git(root, 'worktree', 'add', '--quiet', '-b', 'review', worktree);
    await source(worktree, 'review.ts', 'export function inspectReview() {}');
    const sha = commit(worktree);
    const linkTarget = path.join(foreign, 'foreign.ts');
    await source(worktree, 'link-target', linkTarget);
    const blob = git(worktree, 'hash-object', '-w', 'link-target');
    git(worktree, 'update-index', '--add', '--cacheinfo', `120000,${blob},symlink.ts`);
    git(worktree, 'commit', '--quiet', '-m', 'Tracked symlink');
    const withSymlink = git(worktree, 'rev-parse', 'HEAD');

    vi.stubEnv('GIT_DIR', path.join(foreign, '.git'));
    vi.stubEnv('GIT_OBJECT_DIRECTORY', path.join(foreign, '.git', 'objects'));
    vi.stubEnv('GIT_ALTERNATE_OBJECT_DIRECTORIES', path.join(foreign, '.git', 'objects'));
    const draft = await indexCodebase(worktree, withSymlink, []);
    expect(draft.files.map(file => file.path)).toEqual(['local.ts', 'review.ts']);
    expect(draft.files).toEqual((await indexCodebase(worktree, sha, [])).files);
    await expect(indexCodebase(worktree, foreignCommit, [])).rejects.toThrow('pinned local revision');
  });

  it('refuses repository-local object alternates', async () => {
    const root = await repository();
    const foreign = await repository();
    await source(foreign, 'foreign.ts', 'export const unrelated = 1;');
    const sha = commit(foreign);
    await source(root, '.git/objects/info/alternates', `${path.join(foreign, '.git', 'objects')}\n`);
    await expect(indexCodebase(root, sha, [])).rejects.toThrow('unsupported Git object storage');
  });

  it('ignores repository-local configuration and replacement objects', async () => {
    const root = await repository();
    const outside = await repository();
    await source(root, 'checkout.ts', 'export const original = 1;');
    const sha = commit(root);
    const original = git(root, 'rev-parse', 'HEAD:checkout.ts');
    await source(root, 'replacement.ts', 'export const replaced = 2;');
    const replacement = git(root, 'hash-object', '-w', 'replacement.ts');
    git(root, 'replace', original, replacement);
    await source(outside, 'config', 'this is not a Git configuration file');
    const config = await readFile(path.join(root, '.git', 'config'), 'utf8');
    await source(root, '.git/config', `${config}\n[include]\n\tpath = ${path.posix.join(outside.replace(/\\/g, '/'), 'config')}\n`);
    const draft = await indexCodebase(root, sha, []);
    expect(draft.files[0].symbols.map(symbol => symbol.name)).toEqual(['original']);
  });

  it.skipIf(process.platform === 'win32')('refuses symlinked loose objects', async () => {
    const root = await repository();
    const outside = await repository();
    await source(root, 'checkout.ts', 'export const local = true;');
    const sha = commit(root);
    const blob = git(root, 'rev-parse', 'HEAD:checkout.ts');
    const looseObject = path.join(root, '.git', 'objects', blob.slice(0, 2), blob.slice(2));
    const moved = path.join(outside, 'loose-object');
    await rename(looseObject, moved);
    await symlink(moved, looseObject);
    await expect(indexCodebase(root, sha, [])).rejects.toThrow('unsupported Git object storage');
  });

  it('reports oversized eligible blobs, oversized symbol lists and oversized trees without a partial result', async () => {
    const root = await repository();
    await source(root, 'oversized.ts', ' '.repeat(256 * 1024 + 1));
    await expect(indexCodebase(root, commit(root), [])).rejects.toThrow('256 KiB');
    await rm(path.join(root, 'oversized.ts'));
    await source(root, 'too-many.ts', Array.from({ length: MAX_CODE_FILE_SYMBOLS + 1 }, (_, i) => `const v${i} = 1;`).join('\n'));
    await expect(indexCodebase(root, commit(root), [])).rejects.toThrow('declarations exceed');
    await rm(path.join(root, 'too-many.ts'));
    await Promise.all(Array.from({ length: MAX_CODE_FILES + 1 }, (_, i) => source(root, `source/${i}.ts`, '')));
    await expect(indexCodebase(root, commit(root), [])).rejects.toThrow(`${MAX_CODE_FILES} eligible files`);
  });
});
