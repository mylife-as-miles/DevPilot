import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { BrigadeUnit, BrigadeAction } from '@shared/brigade';
import { Brigade } from '../server/core/brigade';
import { NO_PROBLEMS, TurnChecks } from '../server/core/check';
import { App } from '../server/app';
import { projectScope } from '../server/intelligence/scope';
import { DemoProvider } from '../server/providers/demo';
import { registerServices } from '../server/services';

const temps: string[] = [];
const apps: App[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.dispose();
  // A deleted chat's lane check may still run git there for a moment (Windows holds the folder meanwhile).
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();

async function until(pred: () => boolean, what: string, ms = 45_000) {
  const end = Date.now() + ms;
  while (!pred()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

const TASK = 'refactor the session module';

function setup(services = false) {
  const home = mkdtempSync(path.join(tmpdir(), 'sable-brigade-'));
  temps.push(home);
  const repo = path.join(home, 'code', 'relay');
  mkdirSync(repo, { recursive: true });
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'config', 'user.name', 'Test');
  git(repo, 'config', 'user.email', 'test@example.com');
  git(repo, 'config', 'commit.gpgsign', 'false');
  git(repo, 'config', 'core.autocrlf', 'false');
  writeFileSync(path.join(repo, 'README.md'), '# relay\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'first');
  const open = () => {
    const app = new App({ home: path.join(home, 'profile'), providers: [(ctx) => new DemoProvider(ctx, { speed: 0 })], quiet: true, userHome: home });
    if (services) registerServices(app, { userHome: home });
    apps.push(app);
    return app;
  };
  const app = open();
  const start = async (coordinatorId: string, changes: Partial<BrigadeUnit> = {}) => {
    const unit: BrigadeUnit = { provider: 'demo', model: 'demo-large', task: TASK, name: 'Store', autoReview: false, paths: [], ...changes };
    const { sessionId } = await app.call('brigade.start', { coordinatorId, unit });
    return app.runtime(sessionId);
  };
  const coordinator = async () => (await app.call('session.create', { cwd: repo, provider: 'demo', mode: 'bypassPermissions' })).session.id;
  const approvals: string[] = [];
  app.subscribe(e => {
    if (e.type !== 'permission.added') return;
    const { sessionId, id } = e.request;
    approvals.push(sessionId);
    setImmediate(() => void app.call('permission.respond', { sessionId, requestId: id, optionId: 'allow' }));
  });
  return { app, open, repo, approvals, coordinator, start };
}

describe('Brigade in temporary repositories', { timeout: 65_000 }, () => {
  it('waits with its one review until the project’s checks have looked and what they sent back is fixed', async () => {
    const { app, start, coordinator } = setup(true);
    const worker = await start(await coordinator(), { autoReview: true, task: 'Do it with a workaround' });
    const early: string[] = [];
    app.subscribe(() => {
      if (worker.meta.brigade?.review && (worker.turnActive || worker.meta.checking)) early.push(worker.meta.brigade.review.detail);
    });
    await until(() => !!worker.meta.brigade?.review && worker.meta.brigade.review.state !== 'running', 'the review');
    expect(early).toEqual([]);
    expect(worker.meta.brigade).toMatchObject({ autoReview: false, review: { state: 'simulated', reviewer: 'demo' } });
    // The round of the checks came first, and there was one review, of what it left.
    const order = worker.items.flatMap(i => i.type === 'user' && i.until?.project ? ['sent back'] : i.type === 'tool' && i.check ? ['review ' + i.status] : []);
    expect(order).toEqual(['sent back', 'review done']);
    expect(readFileSync(path.join(worker.meta.cwd, 'src/palette.js'), 'utf8')).not.toContain('setTimeout');
  });

  it('verifies nothing while the project’s checks look, and a stop of theirs uses up the automatic review', async () => {
    const { app, start, coordinator } = setup(true);
    const worker = await start(await coordinator());
    await until(() => worker.items.some(i => i.type === 'turn') && !worker.turnActive && worker.meta.status === 'idle' && !worker.meta.checking, 'the worker');
    worker.update({ checking: Date.now() });
    expect((await app.call('brigade.action', { sessionId: worker.id, action: 'check', command: 'git diff --check' })).error).toMatch(/project checks/);
    worker.update({ checking: undefined });

    const brigade = app['brigade'];
    worker.update({ brigade: { ...worker.meta.brigade!, autoReview: true, check: undefined, review: undefined } });
    app['checkLoop']['host'].stopped(worker);
    brigade.atRest(worker);
    await new Promise(r => setTimeout(r, 50));
    expect(worker.meta.brigade).toMatchObject({ autoReview: false, review: undefined });
  });

  it('runs ordinary, separately approved chats, consumes one review, and restores status without spending again', async () => {
    const { app, repo, open, start, coordinator, approvals } = setup();
    const id = await coordinator();
    const [a, b] = await Promise.all([
      start(id, { autoReview: true }), start(id, { name: 'Middleware', model: 'demo-fast' }),
    ]);
    expect(a.meta.lane?.root).toBe(path.resolve(repo));
    expect(a.meta.cwd).not.toBe(b.meta.cwd);
    expect(b.meta.cwd).not.toBe(repo);
    expect(a.meta.lane?.branch).not.toBe(b.meta.lane?.branch);
    expect(b.meta.model).toBe('demo-fast');
    await until(() => !!a.meta.brigade?.review && a.meta.brigade.review.state !== 'running' && b.items.some(i => i.type === 'turn'), 'automatic review');
    expect(approvals).toEqual(expect.arrayContaining([a.id, b.id]));
    expect(a.meta.brigade?.review?.reviewer).toBe('demo');
    expect(a.meta.brigade?.review?.state).not.toBe('passed');
    expect(a.meta.brigade?.autoReview).toBe(false);
    expect(a.items.filter(i => i.type === 'tool' && i.check)).toHaveLength(1);
    expect(a.items.find(i => i.type === 'user')).toMatchObject({ text: TASK, workflowMode: 'rigorous' });
    expect(git(repo, 'status', '--porcelain')).toBe('');
    const parentScope = await projectScope(app.runtime(id).meta);
    const workerScope = await projectScope(a.meta);
    expect(workerScope?.id).toBe(parentScope?.id);
    expect(workerScope?.worktree).not.toBe(parentScope?.worktree);
    expect(workerScope?.branch).toBe(a.meta.lane?.branch);
    expect((await app.call('lane.land', { sessionId: a.id })).ok).toBe(false);
    expect(await app.call('brigade.action', { sessionId: a.id, action: 'check', command: 'git diff --check' })).toEqual({ ok: true });
    expect((await app.call('brigade.action', { sessionId: a.id, action: 'queue' })).ok).toBe(false);
    await expect(app.call('session.close', { sessionId: id, remove: true })).rejects.toThrow(/active workers/);

    b.update({ brigade: { ...b.meta.brigade!, autoReview: true, review: { state: 'running', at: Date.now(), detail: 'Checking' } } });
    await app.dispose();
    apps.splice(apps.indexOf(app), 1);
    const restored = open();
    expect(restored.runtime(a.id).meta.brigade).toMatchObject({
      coordinatorId: id, autoReview: false, check: { state: 'passed' }, review: { reviewer: 'demo' },
    });
    expect(restored.runtime(b.id).meta.brigade).toMatchObject({
      name: 'Middleware', autoReview: false, review: { state: 'failed', detail: expect.stringContaining('restart') },
    });
    await restored.call('session.send', { sessionId: a.id, text: 'Explain the work' });
    await until(() => !restored.runtime(a.id).meta.brigade?.check, 'new turn to invalidate evidence');
  });

  it('reserves non-overlapping paths before dispatch and refuses unsafe or unavailable units', async () => {
    const { app, start, coordinator } = setup();
    const id = await coordinator();
    await expect(start(id, { paths: ['../src'] })).rejects.toThrow(/relative/);
    await expect(start(id, { task: '/clear' })).rejects.toThrow(/plain text/);
    await expect(start(id, { model: 'missing' })).rejects.toThrow(/available/);
    await expect(start(id, { remoteId: 'injected' })).rejects.toThrow(/inbox/);
    const contenders = await Promise.allSettled([
      start(id, { paths: ['src'] }), start(id, { name: 'API', paths: ['src/api'] }),
    ]);
    expect(contenders.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = contenders.find(r => r.status === 'rejected');
    expect(rejected?.reason.message).toMatch(/overlaps/);
    const worker = contenders.find(r => r.status === 'fulfilled')!.value;
    await until(() => worker.items.some(i => i.type === 'turn'), 'the worker');
    await expect(start(worker.id)).rejects.toThrow(/project chat/);
    writeFileSync(path.join(worker.meta.cwd, 'outside.txt'), 'Outside scope');
    const result = await app.call('brigade.action', { action: 'check', command: 'git diff --check', sessionId: worker.id });
    expect(result.error).toMatch(/outside/);
  });

  it('requires a clean cross-family verdict over every file, exact test evidence and FIFO order', async () => {
    const { app, start, coordinator } = setup();
    const id = await coordinator();
    const a = await start(id), b = await start(id, { name: 'API' });
    await until(() => [a, b].every(w => w.items.some(i => i.type === 'turn') && !w.turnActive), 'worker turns');
    // Replace just the provider runner with a deterministic reviewer. No paid agent is contacted.
    let verdict = 'middleware.ts:15 High: tests missing';
    const prompts: string[] = [];
    const checks = new TurnChecks({
      busy: () => false, available: provider => provider === 'codex', log: () => {},
      run: async (_parent, call) => { prompts.push(call.prompt); return { ok: true, text: verdict }; },
    });
    const service = new Brigade({
      sessions: app['sessions'], checks, hydrate: async () => {}, open: async () => { throw Error(); },
      dispatch: async () => {}, land: (rt, revision) => app['landLane'](rt, 'Verified unit', revision),
      test: async command => ({ code: command === 'pass' ? 0 : 1, output: '', durationMs: 5 }),
    });
    const act = (sessionId: string, action: BrigadeAction, command = 'pass') => service.act({ sessionId, action, command });
    for (const worker of [a, b]) {
      worker.update({ provider: 'claude', brigade: { ...worker.meta.brigade!, provider: 'claude' } });
      writeFileSync(path.join(worker.meta.cwd, 'terminal.txt'), 'terminal edit\n');
    }
    expect((await act(a.id, 'review')).error).toMatch(/findings/);
    expect(prompts[0]).toContain('terminal edit');
    expect(prompts[0]).toContain(TASK);
    expect((await act(a.id, 'check', 'fail')).ok).toBe(false);
    expect((await act(a.id, 'queue')).ok).toBe(false);
    verdict = NO_PROBLEMS;
    for (const worker of [a, b]) {
      expect(await act(worker.id, 'review')).toEqual({ ok: true });
      expect(await act(worker.id, 'check')).toEqual({ ok: true });
      expect(await act(worker.id, 'queue')).toEqual({ ok: true });
    }
    expect((await act(b.id, 'land')).error).toContain('first');
    writeFileSync(path.join(a.meta.cwd, 'terminal.txt'), 'changed\n');
    expect((await act(a.id, 'land')).error).toContain('moved');
    expect(await act(a.id, 'withdraw')).toEqual({ ok: true });
    expect(await act(b.id, 'land')).toEqual({ ok: true });
    expect(b.meta.brigade?.outcome).toBe('landed');
    expect((await act(a.id, 'queue')).ok).toBe(false);
  });
});
