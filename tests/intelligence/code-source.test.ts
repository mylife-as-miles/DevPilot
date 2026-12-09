import { execFileSync } from 'node:child_process';
import { link, mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { collectCodeSources } from '../../server/intelligence/code-source';
import { CODE_MAX_FILE_BYTES, type CodeBuildOptions } from '../../shared/code-intelligence';

const temporary: string[] = [];

const options = (mode: CodeBuildOptions['mode'], override: Partial<CodeBuildOptions> = {}): CodeBuildOptions => ({
  mode, include: [], exclude: [], untracked: false, ...override,
});

function git(root: string, ...args: string[]) {
  return execFileSync('git', ['-C', root, ...args], {
    env: { ...process.env, GIT_AUTHOR_NAME: 'Source catalog tests', GIT_AUTHOR_EMAIL: 'catalog@example.invalid',
      GIT_COMMITTER_NAME: 'Source catalog tests', GIT_COMMITTER_EMAIL: 'catalog@example.invalid' },
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

async function repository() {
  const folder = await mkdtemp(path.join(tmpdir(), 'devpilot-source-test-'));
  temporary.push(folder);
  const root = await realpath(folder);
  git(root, 'init', '--quiet', '--initial-branch=main');
  git(root, 'config', 'core.autocrlf', 'false');
  return root;
}

async function write(root: string, name: string, content: string | Buffer) {
  const file = path.join(root, name);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}

function commit(root: string) {
  git(root, 'add', '--all');
  git(root, 'commit', '--quiet', '-m', 'Fixture snapshot');
  return git(root, 'rev-parse', 'HEAD');
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(temporary.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

describe('code source catalog', () => {
  it('selects language and resolver configuration from the pinned commit and applies project rules', async () => {
    const root = await repository();
    await write(root, 'src/app.tsx', 'export const App = () => <main />;');
    await write(root, 'src/lib.mjs', 'export const unit = 1;');
    await write(root, 'src/lib.test.js', 'import "./lib.mjs";');
    await write(root, 'src/.env.local.ts', 'export const credentials = true;');
    await write(root, 'src/out/generated.ts', 'export const generated = true;');
    await write(root, 'src/generated.min.js', 'export const minified = true;');
    await write(root, 'elsewhere/main.ts', 'export const notIncluded = true;');
    await write(root, 'src-other/main.ts', 'export const outsidePrefix = true;');
    await write(root, 'src/ignored/nested.ts', 'export const excluded = true;');
    await write(root, 'src/ignored-sibling/kept.ts', 'export const sibling = true;');
    await write(root, 'package.json', '{"name":"fixture"}');
    await write(root, 'tsconfig.base.json', '{"compilerOptions":{"strict":true}}');
    await write(root, 'src/jsconfig.json', '{}');
    const sha = commit(root);
    await write(root, 'src/app.tsx', 'export const dirty = true;');
    await write(root, 'src/untracked.ts', 'export const untracked = true;');
    const rules = options('committed', { include: ['src'], exclude: ['src/ignored', 'src/lib.test.js', 'src/jsconfig.json'], untracked: true });
    const draft = await collectCodeSources(root, sha, rules);
    expect(draft.manifest).toMatchObject({ complete: true, commit: sha, mode: 'committed', fileCount: 3, changeCount: 0,
      excluded: { protected: 1, generated: 2, scope: 5 } });
    expect(draft.files.map(({ path, language, layer, text }) => ({ path, language, layer, text }))).toEqual([
      { path: 'src/app.tsx', text: 'export const App = () => <main />;', language: 'typescript', layer: 'committed' },
      { path: 'src/ignored-sibling/kept.ts', text: 'export const sibling = true;', language: 'typescript', layer: 'committed' },
      { path: 'src/lib.mjs', text: 'export const unit = 1;', language: 'javascript', layer: 'committed' },
    ]);
    expect(draft.configs.map(config => config.path)).toEqual(['package.json', 'tsconfig.base.json']);
    expect(draft.manifest.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect((await collectCodeSources(root, sha, rules)).manifest.fingerprint).toBe(draft.manifest.fingerprint);
    const exact = await collectCodeSources(root, sha, options('committed', { include: ['./src\\lib.mjs'] }));
    expect(exact.files.map(file => file.path)).toEqual(['src/lib.mjs']);
    await expect(collectCodeSources(root, sha, options('committed', { include: ['../src'] }))).rejects.toThrow('relative');
  });

  it('tracks staged, edited, renamed, deleted and eligible untracked files separately', async () => {
    const root = await repository();
    await write(root, '.gitignore', 'ignored.ts\n');
    await write(root, 'plain.ts', 'export const plain = 1;\n');
    await write(root, 'rename.ts', 'export const rename = 2;');
    await write(root, 'editor-delete.js', 'export const editorDelete = 3;');
    await write(root, 'stage-delete.js', 'export const stageDelete = 4;');
    await write(root, 'twice.ts', 'export const twice = 5;');
    await write(root, 'renamed-only.ts', 'export const untrackedRename = 10;');
    const sha = commit(root);
    git(root, 'mv', 'rename.ts', 'renamed.ts');
    git(root, 'rm', '--quiet', 'stage-delete.js');
    await rm(path.join(root, 'editor-delete.js'));
    await write(root, 'stage-add.cts', 'export const stageAdd = 6;');
    await write(root, 'twice.ts', 'export const twice = 7;');
    git(root, 'add', '--', 'stage-add.cts', 'twice.ts');
    await write(root, 'twice.ts', 'export const twice = 8;');
    await write(root, 'renamed.ts', 'export const rename = 9;');
    await write(root, 'plain.ts', 'export const plain = 1;\r\n');
    await rename(path.join(root, 'renamed-only.ts'), path.join(root, 'editor-rename.ts'));
    await write(root, 'untracked.jsx', 'export const untracked = true;');
    await write(root, 'ignored.ts', 'export const ignored = true;');
    await write(root, '.git/info/exclude', 'local-ignored.ts\n');
    await write(root, 'local-ignored.ts', 'export const localIgnored = true;');

    const optOut = await collectCodeSources(root, sha, options('effective'));
    expect(optOut.files.map(item => item.path)).toEqual(['plain.ts', 'renamed.ts', 'stage-add.cts', 'twice.ts']);
    expect(optOut.manifest.changes).toContainEqual({ path: 'renamed-only.ts', working: 'deleted' });

    const draft = await collectCodeSources(root, sha, options('effective', { untracked: true }));
    expect(draft.files.map(({ path, layer }) => [path, layer])).toEqual([
      ['editor-rename.ts', 'working_tree'], ['plain.ts', 'committed'], ['renamed.ts', 'working_tree'], ['stage-add.cts', 'staged'],
      ['twice.ts', 'working_tree'], ['untracked.jsx', 'working_tree'],
    ]);
    expect(draft.manifest).toMatchObject({ complete: true, changeCount: 7 });
    expect(draft.manifest.changes).toEqual([
      { path: 'editor-delete.js', working: 'deleted' },
      { path: 'editor-rename.ts', previousPath: 'renamed-only.ts', working: 'renamed' },
      { path: 'renamed.ts', previousPath: 'rename.ts', staged: 'renamed', working: 'modified' },
      { path: 'stage-add.cts', staged: 'added' },
      { path: 'stage-delete.js', staged: 'deleted' },
      { path: 'twice.ts', staged: 'modified', working: 'modified' },
      { path: 'untracked.jsx', working: 'added' },
    ]);
    expect(draft.manifest.fingerprint).not.toBe(optOut.manifest.fingerprint);
    await write(root, 'twice.ts', 'export const twice = 11;');
    expect((await collectCodeSources(root, sha, options('effective', { untracked: true }))).manifest.fingerprint).not.toBe(draft.manifest.fingerprint);
  });

  it('reads a linked worktree split index and preserves sparse entries that are absent on disk', async () => {
    const root = await repository();
    await write(root, 'one/visible.ts', 'export const visible = 1;');
    await write(root, 'two/sparse.ts', 'export const fromPinned = 2;');
    const sha = commit(root);
    const outside = await repository();
    const worktree = path.join(outside, 'linked');
    git(root, 'worktree', 'add', '--quiet', '-b', 'linked', worktree);
    git(worktree, 'sparse-checkout', 'set', 'one');
    git(worktree, 'update-index', '--split-index');
    await write(worktree, 'one/staged.ts', 'export const staged = 3;');
    git(worktree, 'add', '--', 'one/staged.ts');
    const draft = await collectCodeSources(worktree, sha, options('effective'));
    expect(draft.files.map(({ path, layer }) => [path, layer])).toEqual([
      ['one/staged.ts', 'staged'], ['one/visible.ts', 'committed'], ['two/sparse.ts', 'committed'],
    ]);
    expect(draft.manifest.changes).toEqual([{ path: 'one/staged.ts', staged: 'added' }]);
  });

  it('represents oversized and binary files as incomplete coverage with reduced counts', async () => {
    const root = await repository();
    await write(root, 'too-big.ts', ' '.repeat(CODE_MAX_FILE_BYTES + 1));
    await write(root, 'binary.js', Buffer.from([0xfe, 0xec, 0x00, 0xfd]));
    await write(root, 'normal.ts', 'export const healthy = 1;');
    const sha = commit(root);
    const draft = await collectCodeSources(root, sha, options('committed'));
    expect(draft.manifest).toMatchObject({ complete: false, fileCount: 1, excluded: { oversized: 1, encoding: 1 } });
    expect(draft.files.map(file => file.path)).toEqual(['normal.ts']);
  });

  it.skipIf(process.platform === 'win32')('cannot read an external symlink or hardlink as worktree source', async () => {
    const root = await repository();
    const foreign = await repository();
    const text = 'export const external = true;';
    await write(foreign, 'private.ts', text);
    await write(root, 'inside.ts', 'export const inside = true;');
    await write(root, 'tracked.ts', 'export const tracked = true;');
    await write(root, 'directory/tracked.ts', 'export const nested = true;');
    const sha = commit(root);
    await rm(path.join(root, 'tracked.ts'));
    await rm(path.join(root, 'directory'), { recursive: true });
    await symlink(path.join(foreign, 'private.ts'), path.join(root, 'tracked.ts'));
    await symlink(foreign, path.join(root, 'directory'));
    await link(path.join(foreign, 'private.ts'), path.join(root, 'hardlink.ts'));
    const draft = await collectCodeSources(root, sha, options('effective', { untracked: true }));
    expect(draft.files.map(file => file.path)).toEqual(['inside.ts']);
    expect(draft.manifest).toMatchObject({ complete: false, excluded: { unreadable: 3 }, changes: [] });
    expect(JSON.stringify(draft)).not.toContain(text);
  });

  it('keeps outer pinned and staged blobs while excluding working files in an independent nested checkout', async () => {
    const root = await repository();
    const inner = path.join(root, 'inner');
    await write(root, 'outer.ts', 'export const outer = true;');
    await write(root, 'inner/tracked.ts', 'export const outerPinned = true;');
    await write(root, 'inner/not-staged.js', 'export const outerPinnedUnchanged = true;');
    const sha = commit(root);
    await write(root, 'inner/tracked.ts', 'export const outerStaging = true;');
    git(root, 'add', '--', 'inner/tracked.ts');
    git(inner, 'init', '--quiet', '--initial-branch=main');
    await write(root, 'inner/tracked.ts', 'export const childWorking = true;');
    await write(root, 'inner/not-staged.js', 'export const childExport = true;');
    await write(root, 'inner/src/child-only.ts', 'export const childOnly = true;');
    commit(inner);

    const draft = await collectCodeSources(root, sha, options('effective', { untracked: true }));
    expect(draft.files.map(({ path, text, layer }) => [path, text, layer])).toEqual([
      ['inner/not-staged.js', 'export const outerPinnedUnchanged = true;', 'committed'],
      ['inner/tracked.ts', 'export const outerStaging = true;', 'staged'],
      ['outer.ts', 'export const outer = true;', 'committed'],
    ]);
    expect(draft.manifest).toMatchObject({ complete: true, excluded: { nestedCheckout: 3 },
      changes: [{ path: 'inner/tracked.ts', staged: 'modified' }] });
    expect(JSON.stringify(draft)).not.toMatch(/childWorking|childExport|childOnly|child-only/);
  });

  it('cannot be pointed at a foreign Git index, blob store or commit using the inherited environment', async () => {
    const root = await repository();
    const foreign = await repository();
    await write(root, 'local.ts', 'export const local = 1;');
    await write(foreign, 'not-ours.ts', 'export const foreign = 2;');
    const sha = commit(root);
    const foreignSha = commit(foreign);
    vi.stubEnv('GIT_DIR', path.join(foreign, '.git'));
    vi.stubEnv('GIT_INDEX_FILE', path.join(foreign, '.git', 'index'));
    vi.stubEnv('GIT_ALTERNATE_OBJECT_DIRECTORIES', path.join(foreign, '.git', 'objects'));
    const draft = await collectCodeSources(root, sha, options('effective'));
    expect(draft.files.map(file => file.path)).toEqual(['local.ts']);
    await expect(collectCodeSources(root, foreignSha, options('committed'))).rejects.toThrow('pinned local revision');
  });
});
