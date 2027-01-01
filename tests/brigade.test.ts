import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BrigadeUnit, BrigadeAction } from '@shared/brigade';
import type { UserItem } from '@shared/protocol';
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

function setup(services = false, autoApprove = true) {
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
    if (autoApprove) setImmediate(() => void app.call('permission.respond', { sessionId, requestId: id, optionId: 'allow' }));
  });
  return { app, open, repo, approvals, coordinator, start };
}

describe('Brigade in temporary repositories', { timeout: 65_000 }, () => {
  it('recalls only approved advice on local dispatch and keeps memory failures optional', async () => {
    const { app, coordinator, start } = setup();
    const coordinatorId = await coordinator();
    const memory = (op: import('../shared/agent-memory').MemoryAction) => app.call('brigade.memory', { coordinatorId, op });
    expect((await memory({ kind: 'read' })).enabled).toBe(false);
    await memory({ kind: 'enable', enabled: true });
    const entry = (await memory({ kind: 'note', topic: 'Authorization', text: 'Validate login sessions', evidence: 'Regression suite' })).entries[0];
    const dispatch = vi.spyOn(app['brigade']['host'], 'dispatch').mockResolvedValue(undefined);
    const first = await start(coordinatorId, { task: 'Repair credentials' });
    expect(dispatch.mock.calls[0][1]).not.toContain(entry.text);
    await memory({ kind: 'approve', id: entry.id, text: entry.text, replace: '' });
    await start(coordinatorId, { name: 'Authentication', task: 'Repair credentials' });
    expect(dispatch.mock.calls[1][1]).toContain(entry.text);
    app['brigade'].turnEnded(first, true, 'TypeScript TS2304 compilation failed');
    expect((await memory({ kind: 'read' })).entries[0].evidence).toContain('Compilation');
    app['brigade']['host'].memoryFile = () => { throw Error('storage unavailable'); };
    await start(coordinatorId, { name: 'Third', task: 'Repair credentials' });
    expect(dispatch.mock.calls[2][1]).not.toContain(entry.text);
  });

  it('claims one reviewed skill, keeps its worktree across restart and requeues only a discarded lane', async () => {
    const { app, coordinator, start, open } = setup(false, false);
    const coordinatorId = await coordinator();
    const initial = await app.call('brigade.schedule', { coordinatorId });
    expect(initial).toEqual({ enabled: false, limit: 2, items: [] });
    await app.call('brigade.schedule', { coordinatorId, op: { kind: 'configure', enabled: true, limit: 2 } });
    const markdown = '---\nname: Store\nschedule: backlog.ready\npaths: src\ncriteria: Tests pass\n---\n' + TASK;
    const added = await app.call('brigade.schedule', { coordinatorId, op: { kind: 'import', markdown } });
    const scheduleKey = added.items[0].key;
    const unit = { scheduleKey, paths: ['src'], task: TASK + '\n\nAcceptance criteria\nTests pass' };
    const dispatch = vi.spyOn(app['brigade']['host'], 'dispatch').mockResolvedValue(undefined);
    await expect(start(coordinatorId, { ...unit, paths: [] })).rejects.toThrow(/changed/);
    expect(dispatch).not.toHaveBeenCalled();
    const results = await Promise.allSettled([start(coordinatorId, unit), start(coordinatorId, unit)]);
    const success = results.find(r => r.status === 'fulfilled');
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    if (!success || success.status !== 'fulfilled') throw Error('No worker opened');
    const workerId = success.value.id;
    expect(dispatch).toHaveBeenCalledOnce();
    expect(success.value.meta.lane?.root).toBeTruthy();
    const watch = markdown.replace('Store', 'Docs').replace('paths: src', 'paths: docs').replace('backlog.ready', 'change.saved');
    const waiting = await app.call('brigade.schedule', { coordinatorId, op: { kind: 'import', markdown: watch } });
    expect(waiting.items.find(j => j.name === 'Docs')?.state).toBe('waiting');
    const worker = success.value;
    worker.beginTurn();
    worker.add({ type: 'tool', kind: 'write', name: 'Write', title: 'Edit', status: 'done', detail: { path: 'src/a.ts' } } as import('../shared/protocol').ToolItem);
    worker.endTurn();
    const armed = await app.call('brigade.schedule', { coordinatorId });
    expect(armed.items.find(j => j.name === 'Docs')?.state).toBe('ready');
    expect(dispatch).toHaveBeenCalledOnce();
    await app.dispose();
    apps.splice(apps.indexOf(app), 1);
    const restored = open();
    const board = () => restored.call('brigade.schedule', { coordinatorId });
    expect((await board()).items.find(j => j.name === 'Store')).toMatchObject({ key: scheduleKey, state: 'active' });
    await expect(restored.call('brigade.start', { coordinatorId, unit: { ...unit, name:'Store', model:'demo-large', provider:'demo', autoReview:false } })).rejects.toThrow();
    expect(await restored.call('lane.discard', { sessionId: workerId })).toEqual({ ok: true });
    expect((await board()).items.find(j => j.name === 'Store')?.state).toBe('retry');
    const retry = await restored.call('brigade.schedule', { coordinatorId, op: { kind: 'retry', key: scheduleKey } });
    expect(retry.items.find(j => j.name === 'Store')).toMatchObject({ state: 'ready', key: expect.not.stringMatching(scheduleKey) });
  });

  it.each(['worker stop', 'worker model change', 'coordinator stop', 'repeated coordinator stop', 'coordinator deletion', 'coordinator archive'] as const)(
    'does not dispatch after %s while the worker is entering its lane', async event => {
      const { app, coordinator, start, approvals } = setup(false, false);
      const id = await coordinator();
      if (event === 'repeated coordinator stop') await app.call('session.interrupt', { sessionId: id, hold: true });
      const lanes = app['lanes'];
      const enter = lanes.enterNow.bind(lanes);
      // The app publishes the new chat before Git finishes creating its worktree.
      vi.spyOn(lanes, 'enterNow').mockImplementationOnce(async (worker, ...args) => {
        if (event === 'worker model change') await app.call('session.setModel', { sessionId: worker.id, model: 'demo-fast' });
        else if (event === 'coordinator deletion') await app.call('session.close', { sessionId: id, remove: true });
        else if (event === 'coordinator archive') await app.call('session.update', { sessionId: id, patch: { archived: true } });
        else await app.call('session.interrupt', { sessionId: event === 'worker stop' ? worker.id : id, hold: true });
        return enter(worker, ...args);
      });
      const dispatch = vi.spyOn(app['brigade']['host'], 'dispatch');
      const worker = await start(id, { autoReview: true });
      expect(dispatch.mock.calls).toHaveLength(0);
      expect(approvals).toEqual([]);
      expect(worker.items.some(item => item.type === 'user')).toBe(false);
      expect(worker.meta.brigade?.autoReview).toBe(false);
      expect(worker.meta.lane).toBeTruthy();
      expect(await app.call('lane.discard', { sessionId: worker.id })).toEqual({ ok: true });
    },
  );

  it('leaves the newer reservation intact when an interrupted lane finishes opening late', async () => {
    const { app, coordinator, start } = setup(false, false);
    const id = await coordinator();
    const service = app['brigade'];
    const preparing = service['preparing'];
    const dispatch = vi.spyOn(service['host'], 'dispatch').mockResolvedValue(undefined);
    const lanes = app['lanes'];
    const enter = lanes.enterNow.bind(lanes);
    const paths = ['src'];
    let oldId = '';
    let newId = '';
    let resumeOld!: () => void;
    let resumeNew!: () => void;
    const oldGate = new Promise<void>(resolve => { resumeOld = resolve; });
    const newGate = new Promise<void>(resolve => { resumeNew = resolve; });
    vi.spyOn(lanes, 'enterNow')
      .mockImplementationOnce(async (worker, ...args) => {
        oldId = worker.id;
        await oldGate;
        return enter(worker, ...args);
      })
      .mockImplementationOnce(async (worker, ...args) => {
        newId = worker.id;
        await newGate;
        return enter(worker, ...args);
      });
    try {
      const old = start(id, { name: 'Old', paths });
      await until(() => !!oldId, 'first lane');
      await app.call('session.interrupt', { sessionId: oldId, hold: true });
      const replace = () => start(id, { name: 'Replacement', paths });
      await expect(replace()).rejects.toThrow(/overlap/);
      // In normal operation release waits for open(). Inject an early release
      // to exercise a delayed finally block after another owner has reserved.
      expect(preparing.size).toBe(1);
      preparing.delete([...preparing.keys()][0]);
      const replacement = replace();
      await until(() => !!newId, 'replacement lane');
      resumeOld();
      await old;
      expect(dispatch).not.toHaveBeenCalled();
      expect([...preparing.keys()].map(t => t.name)).toEqual(['Replacement']);
      resumeNew();
      await replacement;
      expect(dispatch.mock.calls.map(([worker]) => worker.id)).toEqual([newId]);
      expect(preparing.size).toBe(0);
    } finally {
      resumeOld();
      resumeNew();
    }
  });

  it.each(['earlier coordinator stop', 'copied assignment'] as const)('honours a fresh explicit launch (%s)', async event => {
    const { app, coordinator, start, approvals } = setup();
    const id = await coordinator();
    const host = app['brigade']['host'];
    if (event === 'earlier coordinator stop') {
      await app.call('session.interrupt', { sessionId: id, hold: true });
      expect(app.runtime(id).stopRequested).toBe(true);
    } else {
      const open = host.open;
      vi.spyOn(host, 'open').mockImplementationOnce((parent, unit, task) => open(parent, unit, structuredClone(task)));
    }
    const dispatch = vi.spyOn(host, 'dispatch');
    const worker = await start(id, { autoReview: true });
    expect(dispatch.mock.calls).toHaveLength(1);
    await until(() => !!worker.meta.brigade?.review && worker.meta.brigade.review.state !== 'running', 'the approved review');
    expect(approvals).toContain(worker.id);
    expect(worker.items.filter(i => i.type === 'tool' && i.check)).toMatchObject([{ status: 'done' }]);
    expect(worker.meta.brigade?.review?.reviewer).toBe('demo');
    expect(worker.meta.brigade?.review?.state).not.toBe('passed');
    expect(worker.meta.brigade?.autoReview).toBe(false);
    if (event === 'earlier coordinator stop') expect(app.runtime(id).stopRequested).toBe(true);
  });

  it('does not spend an archived worker’s review on a later personal turn', async () => {
    const { app, coordinator, start } = setup();
    const brigade = app['brigade'];
    const request = vi.spyOn(brigade, 'act');
    const rest = vi.spyOn(brigade, 'atRest');
    // Archive while the first turn is waiting for permission, before the demo answers it.
    const unsubscribe = app.subscribe(e => {
      if (e.type === 'permission.added') {
        unsubscribe();
        void app.call('session.update', { sessionId: e.request.sessionId, patch: { archived: true } });
      }
    });
    const worker = await start(await coordinator(), { autoReview: true });
    const rests = () => rest.mock.calls.filter(([chat]) => chat === worker).length;
    await until(() => rests() > 0 && !brigade['scheduled'].has(worker), 'archived worker to settle');
    expect(worker.meta.archived).toBe(true);
    expect(request).not.toHaveBeenCalled();

    const previous = rests();
    await app.call('session.update', { sessionId: worker.id, patch: { archived: false } });
    await app.call('session.send', { sessionId: worker.id, text: 'Explain the work' });
    await until(() => rests() > previous && !brigade['scheduled'].has(worker), 'personal turn to settle');
    expect(request).not.toHaveBeenCalled();
    expect(worker.meta.brigade?.autoReview).toBe(false);
  });

  it.each(['replacement', 'archive'])('rejects a pending reviewer callback after %s', async event => {
    const { app, coordinator, start } = setup();
    const brigade = app['brigade'];
    vi.spyOn(brigade['host'], 'dispatch').mockResolvedValue(undefined);
    const worker = await start(await coordinator(), { autoReview: true });
    const review = vi.spyOn(brigade, 'act').mockResolvedValue({ ok: true });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      brigade.atRest(worker);
      expect(brigade['scheduled'].has(worker)).toBe(true);
      if (event === 'archive') worker.update({ archived: true });
      else worker.update({ brigade: { ...worker.meta.brigade!, name: 'New assignment' } });
      vi.runOnlyPendingTimers();
      expect(review).not.toHaveBeenCalled();
      if (event === 'replacement') expect(worker.meta.brigade?.autoReview).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not request an automatic review for a discarded assignment even if already scheduled', async () => {
    const { app, coordinator, start } = setup();
    const worker = await start(await coordinator());
    await until(() => worker.items.some(i => i.type === 'turn') && !worker.turnActive, 'worker turn');
    const brigade = app['brigade'];
    const request = vi.spyOn(brigade, 'act');
    const task = { ...worker.meta.brigade!, autoReview: true };
    worker.update({ brigade: task });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      brigade.atRest(worker);
      // A discard may be observed before its old opt-in and lane disappear.
      worker.update({ brigade: { ...task, outcome: 'discarded' } });
      vi.runOnlyPendingTimers();
      brigade.atRest(worker);
      vi.runOnlyPendingTimers();
      expect(request).not.toHaveBeenCalled();
      expect(worker.meta.brigade?.outcome).toBe('discarded');
    } finally {
      vi.useRealTimers();
    }
  });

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

  it('checks the saved queue before sharing a final report after restart', async () => {
    const { app, open, start, coordinator } = setup();
    const worker = await start(await coordinator());
    await until(() => worker.items.some(i => i.type === 'turn') && !worker.turnActive, 'worker turn');
    const taskId = 'incoming-task';
    worker.update({ brigade: { ...worker.meta.brigade!, remoteId: taskId }, queuePaused: 'restart' });
    const pending = worker.enqueue('Check the migration first');
    await app.dispose();
    apps.splice(apps.indexOf(app), 1);

    const restored = open();
    expect(restored.brigadeWorker(taskId)?.status).toBe('idle');
    expect(restored.runtime(worker.id).queue).toHaveLength(0);
    const read = vi.spyOn(restored.store, 'loadSessionAsync').mockRejectedValueOnce(Error('temporarily unavailable'));
    await expect(restored.hydrateBrigadeWorker('missing')).resolves.toBeUndefined();
    expect(read).not.toHaveBeenCalled();
    await expect(restored.hydrateBrigadeWorker(taskId)).rejects.toThrow(/read from disk/);
    await expect(restored.hydrateBrigadeWorker(taskId)).resolves.toBe(restored.brigadeWorker(taskId));
    expect(restored.runtime(worker.id).queue).toMatchObject([{ id: pending.id }]);
  });

  it('allows another coordinator in the project to manage an orphaned incoming task after discard', async () => {
    const { app, repo, start, coordinator } = setup();
    const owner = app.runtime(await coordinator());
    const replacement = app.runtime(await coordinator());
    const foreign = (await app.call('session.create', { cwd: path.dirname(repo), provider: 'demo' })).session;
    const worker = await start(owner.id);
    await until(() => worker.items.some(i => i.type === 'turn') && !worker.turnActive, 'worker turn');
    expect(app.canManageBrigadeWorker(owner.meta, worker.meta)).toBe(false);
    worker.update({ brigade: { ...worker.meta.brigade!, remoteId: 'incoming-task' } });
    expect(app.canManageBrigadeWorker(owner.meta, worker.meta)).toBe(true);
    expect(app.canManageBrigadeWorker(replacement.meta, worker.meta)).toBe(false);
    const active = { ...worker.meta };
    expect(await app.call('lane.discard', { sessionId: worker.id })).toEqual({ ok: true });
    expect(worker.meta.cwd).toBe(repo);
    expect(app.canManageBrigadeWorker(replacement.meta, worker.meta)).toBe(false);

    await app.call('session.close', { sessionId: owner.id, remove: true });
    for (const state of [active, worker.meta]) {
      expect(app.canManageBrigadeWorker(replacement.meta, state)).toBe(true);
      expect(app.canManageBrigadeWorker(foreign, state)).toBe(false);
    }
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

  it('cancels a pending verification when a new turn starts while history loads', async () => {
    const { app, start, coordinator } = setup();
    const worker = await start(await coordinator());
    await until(() => worker.items.some(i => i.type === 'turn') && !worker.turnActive, 'worker turn');
    writeFileSync(path.join(worker.meta.cwd, 'local.txt'), 'ready');
    let release!: () => void;
    const loading = new Promise<void>(resolve => { release = resolve; });
    let checks = 0;
    const service = new Brigade({
      sessions: app['sessions'], checks: app['checks'], hydrate: () => loading,
      open: async () => { throw Error(); }, dispatch: async () => {}, land: async () => ({ ok: false }),
      test: async () => { checks++; return { code: 0, output: '', durationMs: 5 }; },
    });
    const request = service.act({ sessionId: worker.id, action: 'check', command: 'git diff --check' });
    service.turnStarted(worker);
    release();
    expect((await request).ok).toBe(false);
    expect(checks).toBe(0);
    expect(worker.meta.brigade?.check).toBeUndefined();
  });

  it('requires a clean cross-family verdict over every file, exact test evidence and FIFO order', async () => {
    const { app, start, coordinator, repo } = setup();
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
      memoryFile: app['brigade']['host'].memoryFile!,
      sessions: app['sessions'], checks, hydrate: async () => {}, open: async () => { throw Error(); },
      dispatch: async () => {}, land: (rt, revision) => app['landLane'](rt, 'Verified unit', revision),
      test: async (command, cwd) => {
        if (command === 'mutate') writeFileSync(path.join(cwd, 'terminal.txt'), 'formatter changed the file\n');
        return { code: command === 'fail' ? 1 : 0, output: '', durationMs: 5 };
      },
    });
    await service.memory(id, { kind: 'enable', enabled: true });
    const act = (sessionId: string, action: BrigadeAction, command = 'pass') => service.act({ sessionId, action, command });
    for (const worker of [a, b]) {
      worker.update({ provider: 'claude', brigade: { ...worker.meta.brigade!, provider: 'claude' } });
      writeFileSync(path.join(worker.meta.cwd, 'terminal.txt'), 'terminal edit\n');
    }
    // A correction delivered mid-turn belongs in the brief, but the follow-up starts the turn.
    const followUp = a.add<UserItem>({ type: 'user', state: 'sent', text: 'Move expiry into the store' });
    const correction = a.add<UserItem>({ type: 'user', state: 'queued', steered: true, text: 'Keep the public error codes' });
    a.taken(correction.id);
    a.add({ type: 'user', state: 'queued', steered: true, text: 'Not delivered' });
    a.add({ type: 'user', state: 'sent', text: '<system-reminder>Automatic reminder</system-reminder>' });
    a.add({ type: 'turn', durationMs: 5 });
    expect((await act(a.id, 'review')).error).toMatch(/findings/);
    expect(prompts[0]).toContain('terminal edit');
    expect(prompts[0]).toContain(JSON.stringify([TASK, followUp.text, correction.text]));
    expect(a.items.find(i => i.type === 'tool' && i.check)).toMatchObject({ check: { turn: followUp.id } });
    expect((await act(a.id, 'check', 'fail')).ok).toBe(false);
    expect((await act(a.id, 'queue')).ok).toBe(false);
    verdict = NO_PROBLEMS;
    expect(await act(a.id, 'review')).toEqual({ ok: true });
    // A passing command that edits the candidate cannot preserve a green review or announce success.
    expect((await act(a.id, 'check', 'mutate')).error).toMatch(/moved/);
    expect(a.meta.brigade?.review?.state).toBe('failed');
    expect(a.items.some(i => i.type === 'notice' && i.text === 'Brigade check passed')).toBe(false);
    // A local edit between the check and review also invalidates the previous result.
    expect(await act(a.id, 'check')).toEqual({ ok: true });
    writeFileSync(path.join(a.meta.cwd, 'terminal.txt'), 'edited between gates\n');
    expect(await act(a.id, 'review')).toEqual({ ok: true });
    expect(a.meta.brigade?.check?.state).toBe('failed');
    for (const worker of [a, b]) {
      expect(await act(worker.id, 'review')).toEqual({ ok: true });
      expect(await act(worker.id, 'check')).toEqual({ ok: true });
      expect(await act(worker.id, 'queue')).toEqual({ ok: true });
    }
    expect((await act(b.id, 'land')).error).toContain('first');
    writeFileSync(path.join(a.meta.cwd, 'terminal.txt'), 'changed\n');
    expect((await act(a.id, 'land')).error).toContain('moved');
    expect(a.meta.brigade?.queuedAt).toBeUndefined();
    expect(a.meta.brigade?.review?.state).toBe('failed');
    expect(a.meta.brigade?.check?.state).toBe('failed');
    // Fresh evidence puts the changed worker at the back of the queue.
    expect(await act(a.id, 'check')).toEqual({ ok: true });
    expect((await act(a.id, 'queue')).ok).toBe(false);
    expect(await act(a.id, 'review')).toEqual({ ok: true });
    expect(await act(a.id, 'queue')).toEqual({ ok: true });
    expect((await act(a.id, 'land')).error).toContain('first');
    expect(await act(a.id, 'withdraw')).toEqual({ ok: true });
    expect(await act(a.id, 'queue')).toEqual({ ok: true });
    // Local conflict in the destination alone leaves the candidate and its queue position intact.
    const slot = b.meta.brigade?.queuedAt;
    writeFileSync(path.join(repo, 'terminal.txt'), 'uncommitted change');
    expect((await act(b.id, 'land')).ok).toBe(false);
    expect(b.meta.brigade?.queuedAt).toBe(slot);
    expect(b.meta.brigade?.review?.state).toBe('passed');
    rmSync(path.join(repo, 'terminal.txt'));
    writeFileSync(path.join(repo, '.git', 'info', 'exclude'), 'private-file\n');
    writeFileSync(path.join(b.meta.cwd, 'private-file'), 'local build artifact');
    expect(await act(b.id, 'land')).toEqual({ ok: true });
    expect(b.meta.brigade?.outcome).toBe('landed');
    const entries = (await service.memory(id, { kind: 'read' })).entries;
    expect(entries.some(x => x.run === a.id && x.source === 'failure')).toBe(true);
    expect(entries.some(x => x.run === b.id && x.source === 'landing' && x.state === 'pending')).toBe(true);
    expect(a.meta.brigade?.queuedAt).toBeUndefined();
    expect(a.meta.brigade?.review?.state).toBe('failed');
    expect(a.meta.brigade?.check?.state).toBe('failed');
    expect((await act(a.id, 'queue')).ok).toBe(false);
    expect(await app.call('lane.discard', { sessionId: a.id })).toEqual({ ok: true });
    expect(a.meta.brigade?.outcome).toBe('discarded');
    for (const worker of [a, b]) {
      expect(await app.call('lane.create', { sessionId: worker.id })).toMatchObject({ ok: false, error: expect.stringContaining('Brigade') });
      expect(worker.meta.lane).toBeFalsy();
      expect(worker.meta.cwd).toBe(repo);
    }
    // Removing ignored files retained after landing does not undo a worker's successful outcome.
    expect(await app.call('lane.discard', { sessionId: b.id })).toEqual({ ok: true });
    expect(b.meta.brigade?.outcome).toBe('landed');

    // The original coordinator can be removed before a landed task has shared its final report.
    b.update({ brigade: { ...b.meta.brigade!, remoteId: 'landed-task' } });
    const replacement = app.runtime(await coordinator());
    expect(app.canManageBrigadeWorker(replacement.meta, b.meta)).toBe(false);
    await app.call('session.close', { sessionId: id, remove: true });
    expect(app.canManageBrigadeWorker(replacement.meta, b.meta)).toBe(true);
  });
});

// Replay the same validated steps as Cordlia. Only the host boundaries are replaced.
if (process.env.BRIGADE_TRACE_V1) {
  const cases: { id: string; steps: string[]; launches: number; reviews: number }[] =
    JSON.parse(process.env.BRIGADE_TRACE_V1);
  for (const { id: traceId, steps, launches, reviews } of cases) {
    it(`Blood v1 ${traceId}`, async () => {
      const { app, coordinator, start } = setup(false, false);
      const id = await coordinator();
      const service = app['brigade'];
      const lanes = app['lanes'];
      const enter = lanes.enterNow.bind(lanes);
      let resume!: () => void;
      const pending = new Promise<void>(resolve => { resume = resolve; });
      let entering = '';
      vi.spyOn(lanes, 'enterNow').mockImplementationOnce(async (worker, ...args) => {
        entering = worker.id;
        await pending;
        return enter(worker, ...args);
      });
      const dispatch = vi.spyOn(service['host'], 'dispatch').mockResolvedValue(undefined);
      const review = vi.spyOn(service, 'act').mockResolvedValue({ ok: true });
      expect(steps.slice(0, 2)).toEqual(['Reserve', 'Approve']);
      const launched = start(id, { autoReview: true });
      await until(() => !!entering, 'lane preparation');
      const worker = app.runtime(entering);
      try {
        for (const op of steps.slice(2)) {
          switch (op) {
            case 'Stop':
              await app.call('session.interrupt', { sessionId: entering, hold: true });
              break;
            case 'Launch':
              resume();
              await launched;
              expect(dispatch).toHaveBeenCalledTimes(launches);
              vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
              break;
            case 'Complete':
            case 'Fail':
              service.turnEnded(worker, op === 'Fail', op === 'Fail' ? 'provider disconnected' : undefined);
              service.atRest(worker);
              break;
            case 'Review':
              vi.runOnlyPendingTimers();
              expect(review).toHaveBeenCalledTimes(reviews);
              break;
            case 'Restart':
              service.cancel(worker);
              worker.update({ brigade: service.restore(worker.meta.brigade!) });
              expect(worker.meta.brigade?.autoReview).toBe(false);
              break;
            default: throw Error('Unexpected replay action');
          }
        }
        expect(dispatch).toHaveBeenCalledTimes(launches);
        expect(review.mock.calls.map(([request]) => request.action)).toEqual(Array(reviews).fill('review'));
      } finally {
        resume();
        vi.useRealTimers();
      }
    }, 45_000);
  }
}
