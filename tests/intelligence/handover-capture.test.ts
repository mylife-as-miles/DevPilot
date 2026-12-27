import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import type { HandoverTask } from '../../shared/handover';
import type { ToolItem, TurnItem, UserItem } from '../../shared/protocol';
import { SessionRuntime } from '../../server/core/runtime';
import { captureWorkspace, checkpointReport, collectCheckpoint } from '../../server/intelligence/handover-capture';
import { projectScope } from '../../server/intelligence/scope';

const temporary: string[] = [];

function git(root: string, ...args: string[]) {
  return execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_AUTHOR_NAME: 'Handover fixture', GIT_AUTHOR_EMAIL: 'handover@example.invalid',
      GIT_COMMITTER_NAME: 'Handover fixture', GIT_COMMITTER_EMAIL: 'handover@example.invalid' },
  }).trim();
}

function sessionWithTask(cwd: string) {
  const objective = 'Implement secure refresh.';
  const rt = new SessionRuntime({ id: 'chat', provider: 'codex', model: 'fixture', cwd, status: 'idle', title: 'Refresh',
    titleSource: 'user', mode: 'default', createdAt: 1, updatedAt: 1, usage: { inputTokens: 0, outputTokens: 0, turns: 0 } }, () => {}, () => {});
  const item = rt.add<UserItem>({ type: 'user', text: objective, authored: true, state: 'sent' });
  const task: HandoverTask = { id: 'task', sessionId: rt.id, owner: 'codex', revision: 1, createdAt: 1, updatedAt: 1, status: 'active',
    objective: { itemId: item.id, source: 'user', text: objective }, requirements: [] };
  return { rt, task };
}

async function directory() {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'devpilot-handover-capture-')));
  temporary.push(root);
  return root;
}

const fixtureFiles = {
  'session.ts': 'export const session = true;\n',
  'refresh.ts': 'export const refresh = true;\n',
  'old-name.ts': 'export const stableName = true;\n',
  'legacy.ts': 'export const legacy = true;\n',
  '.gitignore': 'ignored.ts\n',
  '.gitattributes': '*.ts filter=workspace\n',
};

async function repo(files: Record<string, string> = fixtureFiles) {
  const root = await directory();
  git(root, 'init', '-q', '-b', 'main');
  await Promise.all(Object.entries(files).map(([file, contents]) => writeFile(path.join(root, file), contents)));
  git(root, 'add', '--all');
  git(root, 'commit', '-qm', 'Workspace fixture');
  const scope = await projectScope({ cwd: root });
  expect(scope).toBeDefined();
  return { root, scope: scope! };
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(temporary.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

it('checks priority changes even when Git setup exhausts the scan budget', async () => {
  const files = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`file-${i}.ts`, 'export const n = 1;\n']));
  const { root, scope } = await repo(files);
  await writeFile(path.join(root, 'file-19.ts'), 'export const n = 2;\n');
  const clock = vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValue(500);
  try {
    const snapshot = await captureWorkspace(scope, [], ['file-19.ts']);
    expect(snapshot.changes).toEqual([{ path: 'file-19.ts', working: 'modified', attribution: 'previously_dirty' }]);
    expect(snapshot.completeness).toBe('partial');
    expect(snapshot.fingerprint).toBeUndefined();
  } finally { clock.mockRestore(); }
});

it('captures staged and working layers, exact renames, ignored files and pre-existing edits', async () => {
  const { root, scope } = await repo();
  await writeFile(path.join(root, 'legacy.ts'), 'export const legacy = 2;\n');
  const before = await captureWorkspace(scope);
  expect(before).toMatchObject({ state: 'dirty', completeness: 'complete', changes: [{ path: 'legacy.ts', working: 'modified', attribution: 'unknown' }] });
  await writeFile(path.join(root, 'refresh.ts'), 'export const refresh = 2;\n');
  git(root, 'add', 'refresh.ts');
  git(root, 'mv', 'old-name.ts', 'new-name.ts');
  await rm(path.join(root, 'session.ts'));
  await writeFile(path.join(root, 'refresh.ts'), 'export const refresh = 3;\n');
  await writeFile(path.join(root, 'fresh.ts'), 'export const fresh = true;\n');
  await writeFile(path.join(root, 'ignored.ts'), 'export const ignored = true;\n');
  await writeFile(path.join(root, '.env.local.ts'), 'export const token = "local-credential";\n');
  const head = git(root, 'rev-parse', 'HEAD');
  const changed = await captureWorkspace(scope, ['refresh.ts'], ['legacy.ts']);
  expect(changed).toMatchObject({ branch: 'main', worktree: scope.worktree, commit: head, state: 'dirty', completeness: 'complete' });
  expect(changed.changes).toEqual(expect.arrayContaining([
    { path: 'legacy.ts', working: 'modified', attribution: 'previously_dirty' },
    { path: 'refresh.ts', staged: 'modified', working: 'modified', attribution: 'observed' },
    { path: 'fresh.ts', working: 'added', attribution: 'unknown' },
    { path: 'session.ts', working: 'deleted', attribution: 'unknown' },
    { path: 'new-name.ts', previousPath: 'old-name.ts', staged: 'renamed', attribution: 'unknown' },
  ]));
  expect(changed.changes).toHaveLength(5);
  expect(changed.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  expect(changed.fingerprint).not.toBe(before.fingerprint);
});

it('detects changes in same-size bytes with restored times and keeps linked worktrees isolated', async () => {
  const { root, scope } = await repo();
  const lane = path.join(await directory(), 'lane');
  git(root, 'worktree', 'add', '--detach', lane);
  const child = (await projectScope({ cwd: lane }))!;
  const base = await captureWorkspace(scope);
  const source = path.join(lane, 'session.ts');
  const first = await captureWorkspace(child);
  const before = await stat(source);
  await writeFile(source, 'export const session = null;\n');
  await utimes(source, before.atime, before.mtime);
  expect((await stat(source)).size).toBe(before.size);
  const second = await captureWorkspace(child, ['session.ts']);
  expect(child.id).toBe(scope.id);
  expect(child.worktree).not.toBe(scope.worktree);
  expect(second.fingerprint).toBeDefined();
  expect(second.fingerprint).not.toBe(first.fingerprint);
  expect(second.changes).toEqual([{ path: 'session.ts', working: 'modified', attribution: 'observed' }]);
  expect(await captureWorkspace(scope)).toEqual(base);
});

it.skipIf(process.platform === 'win32')('leaves excluded checkout boundaries and links unread', async () => {
  const { root, scope } = await repo();
  const outside = await directory();
  await writeFile(path.join(outside, 'outside.ts'), 'export const outside = 1;');
  await symlink(path.join(outside, 'outside.ts'), path.join(root, 'link.ts'));
  const nested = path.join(root, 'nested');
  await mkdir(nested);
  git(nested, 'init', '-q', '-b', 'main');
  await writeFile(path.join(nested, 'inside.ts'), 'export const nested = true;');
  const capture = await captureWorkspace(scope, ['link.ts', 'nested/inside.ts']);
  expect(capture.fingerprint).toBeUndefined();
  expect(capture.completeness).toBe('partial');
  expect(capture.changes).toEqual([]);
});

it('reports oversized content as partial and preserves the Git operation marker without its contents', async () => {
  const { root, scope } = await repo();
  await writeFile(path.join(root, 'refresh.ts'), Buffer.alloc(410 * 1024, 90));
  await writeFile(path.join(root, '.git', 'MERGE_HEAD'), 'fixture-opaque-contents\n');
  const result = await captureWorkspace(scope);
  expect(result).toMatchObject({ operation: 'merge', completeness: 'partial', state: 'dirty' });
  expect(result.fingerprint).toBeUndefined();
  expect(JSON.stringify(result)).not.toContain('opaque');
});

it('ignores inherited Git index and executable filters for project capture', async () => {
  const { root, scope } = await repo();
  const outside = await directory();
  const marker = path.join(root, 'filter-ran');
  git(root, 'config', 'filter.workspace.clean', `touch '${marker}'; cat`);
  await writeFile(path.join(root, 'session.ts'), 'export const session = null;\n');
  vi.stubEnv('GIT_INDEX_FILE', path.join(outside, 'unavailable-index'));
  const result = await captureWorkspace(scope);
  expect(result.changes.map(change => change.path)).toEqual(['session.ts']);
  await expect(stat(marker)).rejects.toMatchObject({ code: 'ENOENT' });
});

it('separates agent progress from recorded exit evidence and derives stable checkpoint IDs', async () => {
  const { root, scope } = await repo();
  const { rt, task } = sessionWithTask(root);
  rt.setTodos([{ content: 'Wire the handler', status: 'in_progress' }, { content: 'Review tests', status: 'completed' }]);
  const edit = rt.add<ToolItem>({ type: 'tool', name: 'edit', kind: 'edit', status: 'done', title: 'Edit refresh', detail: { path: path.join(root, 'refresh.ts') } });
  const ok = rt.add<ToolItem>({ type: 'tool', name: 'bash', kind: 'bash', status: 'done', title: 'Tests', detail: { command: 'node --experimental-strip-types --test fixture.ts' }, result: { exitCode: 0, text: 'private output fixture' } });
  const fail = rt.add<ToolItem>({ type: 'tool', name: 'bash', kind: 'bash', status: 'error', title: 'Lint', detail: { command: 'pnpm lint' }, result: { exitCode: 2 } });
  const interrupted = rt.add<ToolItem>({ type: 'tool', name: 'bash', kind: 'bash', status: 'cancelled', title: 'Build', detail: { command: 'pnpm build' }, result: { interrupted: true, exitCode: 0 } });
  const claim = rt.add<ToolItem>({ type: 'tool', name: 'bash', kind: 'bash', status: 'done', title: 'Type check', detail: { command: 'pnpm typecheck' }, result: { text: 'all tests passed' } });
  rt.add<ToolItem>({ type: 'tool', parentId: edit.id, name: 'bash', kind: 'bash', status: 'done', title: 'Child run', detail: { command: 'pnpm test other-lane' }, result: { exitCode: 0 } });
  const turn = rt.add<TurnItem>({ type: 'turn', durationMs: 10, stopReason: 'interrupted' });
  const report = checkpointReport({ completed: ['Agent marked the service implemented.'], blockers: ['API_KEY=local-credential-fixture'] });
  const first = await collectCheckpoint(rt, task, 'interrupted', { scope, report, turnId: turn.id });
  const repeated = await collectCheckpoint(rt, task, 'interrupted', { scope, report, turnId: turn.id });
  expect(first.id).toBe(repeated.id);
  expect(first.sourceTurnId).toBe(turn.id);
  expect(first.observedFiles).toEqual(['refresh.ts']);
  expect(first.progress).toEqual([
    { source: 'agent', state: 'blocked', text: '[Credential removed]' },
    { source: 'agent', state: 'implemented', text: 'Agent marked the service implemented.' },
    { source: 'todo', state: 'in_progress', text: 'Wire the handler' },
    { source: 'todo', state: 'implemented', text: 'Review tests' },
  ]);
  expect(first.evidence).toMatchObject([
    { itemId: ok.id, category: 'test', outcome: 'succeeded', exitCode: 0 },
    { itemId: fail.id, category: 'lint', outcome: 'failed', exitCode: 2 },
    { itemId: interrupted.id, category: 'build', outcome: 'interrupted' },
    { itemId: claim.id, category: 'typecheck', outcome: 'unknown' },
  ]);
  expect(first.evidence.every(evidence => evidence.fingerprint === undefined)).toBe(true);
  const saved = JSON.stringify(first);
  expect(saved).not.toMatch(/private output fixture|local-credential-fixture|all tests passed|node --experimental|pnpm test|other-lane/);
  expect(() => checkpointReport({ files: ['../escape.ts'] })).toThrow();
  expect(() => checkpointReport({ completed: ['Done'], verified: true })).toThrow();
});

it('uses the settled timeline bounds and keeps remote turns and foreign commands out of evidence', async () => {
  const { root, scope } = await repo();
  const elsewhere = await directory();
  const { rt, task } = sessionWithTask(root);
  const from = rt.items.length;
  const local = rt.add<ToolItem>({ type: 'tool', name: 'bash', kind: 'bash', status: 'done', title: 'Local tests',
    detail: { command: 'pnpm test', cwd: root }, result: { exitCode: 0 } });
  rt.add<ToolItem>({ type: 'tool', name: 'bash', kind: 'bash', status: 'done', title: 'Unrelated tests',
    detail: { command: 'pnpm test', cwd: elsewhere }, result: { exitCode: 0 } });
  const turn = rt.add<TurnItem>({ type: 'turn', durationMs: 10 });
  const until = rt.items.length;
  rt.add<UserItem>({ type: 'user', text: 'Run another test', authored: true, remote: true, state: 'sent' });
  rt.add<ToolItem>({ type: 'tool', name: 'bash', kind: 'bash', status: 'done', title: 'Remote tests',
    detail: { command: 'pnpm test', cwd: root }, result: { exitCode: 0 } });
  rt.setTodos([{ content: 'Unrelated remote progress', status: 'completed' }]);
  rt.update({ provider: 'claude' });
  const settled = await collectCheckpoint(rt, task, 'turn', { scope, from, until, source: { provider: 'codex', model: 'fixture' } });
  expect(settled).toMatchObject({ provider: 'codex', sourceTurnId: turn.id, progress: [], evidence: [{ itemId: local.id }] });
  const manual = await collectCheckpoint(rt, task, 'manual', { scope });
  expect(manual).toMatchObject({ progress: [], evidence: [] });
});
