import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '../server/app';
import { SessionRuntime } from '../server/core/runtime';
import { DemoProvider } from '../server/providers/demo';
import { registerServices } from '../server/services';
import * as proof from '../server/verification';
import type { ToolItem, TurnItem, UserItem } from '../shared/protocol';
import { parseWorkflow, workflowDraft } from '../shared/workflows';

const laws = 'import Base\n\nlaw example:\n  {True{} == True{} : Bool}\n';
const digest = createHash('sha256').update(laws).digest('hex');
const passed = { status: 'passed', detail: 'The Bend proof passed.', snapshot: 'proof-snapshot' } as const;
const text = workflowDraft('verified', 'Fix the parser');
const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const dispose of cleanup.splice(0).reverse()) await dispose();
  vi.restoreAllMocks();
});

async function fixture(mode = 'default') {
  const home = await realpath(await mkdtemp(path.join(tmpdir(), 'verified-coding-')));
  cleanup.push(() => rm(home, { recursive: true, force: true }));
  await writeFile(path.join(home, 'LAWS.bend'), laws);
  const seen: string[] = [];
  const check = vi.spyOn(proof, 'checkProof').mockResolvedValue(passed);
  const app = new App({ home, userHome: home, quiet: true, providers: [ctx => {
    const provider = new DemoProvider(ctx, { speed: 0 });
    const open = provider.open.bind(provider);
    provider.open = async (rt, opts) => {
      const handle = await open(rt, opts);
      handle.send = async (item, send) => {
        send?.check?.();
        seen.push(item.text);
        rt.taken(item.id);
        if (!rt.turnActive) rt.beginTurn();
      };
      return handle;
    };
    return provider;
  }] });
  cleanup.push(() => app.dispose());
  registerServices(app, { userHome: home });
  const { session } = await app.call('session.create', { provider: 'demo', cwd: home, mode });
  const rt = app.runtime(session.id);
  const send = (words = text, steer = false) => app.call('session.send', { sessionId: rt.id, text: words, steer });
  const card = () => rt.items.findLast((i): i is UserItem => i.type === 'user' && i.workflowMode === 'verified')!;
  const end = (error?: string) => {
    rt.add<TurnItem>({ type: 'turn', durationMs: 1, stopReason: error ? 'failed' : 'completed' });
    rt.endTurn(error);
  };
  return { app, home, rt, seen, check, send, card, end };
}

it('requires desktop selection, preserves permissions and separates proof from provider claims', async () => {
  const { home, rt, seen, check, send, card, end } = await fixture();
  expect(parseWorkflow('/poteto-mode verify the parser')?.mode).toBe('rigorous');
  await send();
  expect(rt.meta.mode).toBe('default');
  expect(seen[0]).toContain('Verified Coding workflow');
  expect(seen[0]).toContain('LAWS.bend');
  expect(card()).toMatchObject({ text: 'Fix the parser', verification: { status: 'pending', lawsDigest: digest, accepted: false } });
  expect(check).not.toHaveBeenCalled();
  rt.add<ToolItem>({ type: 'tool', kind: 'bash', title: 'All tests passed', name: 'Bash', detail: { command: 'npm test' }, status: 'done' });
  end();
  await vi.waitFor(() => expect(card().verification).toMatchObject({ status: 'passed', snapshot: passed.snapshot, checks: 'unverified', accepted: false }));
  expect(check.mock.calls[0][0]).toEqual({ root: home, realRoot: home, digest });
  await send('ordinary follow-up');
  expect(seen.at(-1)).toBe('ordinary follow-up');
  expect(check).toHaveBeenCalledTimes(1);
  end();
});

it('requires approved project commands from this turn for a combined pass', async () => {
  const { app, home, rt, send, card, end } = await fixture();
  await app.call('checks.save', { cwd: home, check: { id: 'tests', kind: 'command', say: 'Run tests', run: 'node -e "process.exit(0)"' } });
  await send();
  rt.add<ToolItem>({ type: 'tool', kind: 'bash', title: 'Change', name: 'Bash', status: 'done', detail: { command: 'echo x > example.ts' } });
  end();
  await vi.waitFor(() => expect(card().verification).toMatchObject({ status: 'passed', checks: 'passed', commands: 1, accepted: true }), { timeout: 5000 });
  await send();
  end();
  await vi.waitFor(() => expect(card().verification).toMatchObject({ status: 'passed', checks: 'unverified', commands: 0, accepted: false }));
});

it('does not credit a queued verified docs edit for a source check triggered by the previous turn', async () => {
  const { app, home, rt, send, card, end } = await fixture();
  await app.call('checks.save', { cwd: home, check: {
    id: 'sources', kind: 'command', files: ['src/**'], say: 'Check sources',
    run: `node -e "require('node:fs').appendFileSync('checks.log', 'x')"`,
  } });
  const write = async (file: string) => {
    const target = path.join(home, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, 'content');
    rt.add<ToolItem>({ type: 'tool', kind: 'write', title: file, name: 'Write', status: 'done', detail: { path: target, content: 'content' } });
  };
  await send('change the source');
  await write('src/a.ts');
  expect(await send(workflowDraft('verified', 'update the docs'))).toMatchObject({ queued: true });
  end();
  await vi.waitFor(() => expect(rt.turnActive && card()?.state === 'sent').toBe(true));
  await write('docs/readme.md');
  end();
  await vi.waitFor(() => expect(card().verification?.status).toBe('passed'), { timeout: 5000 });
  expect(await readFile(path.join(home, 'checks.log'), 'utf8')).toBe('x');
  expect(card().verification).toMatchObject({ checks: 'unverified', commands: 0, accepted: false });
});

it.each(['unfinished edit', 'late background agent'])('withholds combined acceptance while work remains (%s)', async (kind) => {
  const { app, home, rt, send, card, check, end } = await fixture();
  await app.call('checks.save', { cwd: home, check: { id: 'tests', kind: 'command', say: 'Run tests', run: 'node -e "process.exit(0)"' } });
  let finish!: () => void;
  check.mockImplementation(() => new Promise(resolve => { finish = () => resolve(passed); }));
  await send();
  const target = path.join(home, 'source.ts');
  await writeFile(target, 'updated');
  rt.add<ToolItem>({ type: 'tool', kind: 'write', title: 'Source', name: 'Write', status: 'done', detail: { path: target, content: 'updated' } });
  if (kind === 'unfinished edit') {
    rt.add<ToolItem>({ type: 'tool', kind: 'write', title: 'Pending', name: 'Write', status: 'running', detail: { path: path.join(home, 'pending.ts') } });
  }
  end();
  await vi.waitFor(() => expect(check).toHaveBeenCalledTimes(1), { timeout: 5000 });
  expect(card().verification?.commands).toBe(1);
  if (kind === 'late background agent') {
    rt.add<ToolItem>({ type: 'tool', kind: 'agent', title: 'More edits', name: 'Agent', status: 'done', detail: {}, result: { agent: { background: 'running' } } });
    expect(rt.meta.background).toBe(1);
  }
  finish();
  await vi.waitFor(() => expect(card().verification?.status).toBe('passed'));
  expect(card().verification).toMatchObject({ checks: 'unverified', commands: 1, accepted: false });
});

it('does not start Bend from a phone, web desk, or plan turn', async () => {
  const { app, rt, check, send, card, end } = await fixture('plan');
  const sessionId = rt.id;
  await expect(app.call('session.send', { sessionId, text }, { allowed: () => true })).rejects.toThrow('desktop');
  await expect(app.call('session.send', { sessionId, text }, { phoneSender: { kind: 'web', deviceId: 'web', generation: 1 } })).rejects.toThrow('desktop');
  await send();
  expect(rt.meta.mode).toBe('plan');
  expect(card().verification).toMatchObject({ status: 'unavailable', accepted: false });
  end();
  expect(check).not.toHaveBeenCalled();
});

it('queues the whole command instead of steering, and refuses remote edits and remote dispatch', async () => {
  const { app, rt, check, send, card, end } = await fixture();
  await send('first');
  expect(await send(text, true)).toMatchObject({ queued: true });
  const id = rt.queue[0].id;
  const sessionId = rt.id;
  const remote = { allowed: () => true };
  await expect(app.call('queue.update', { sessionId, id, text }, remote)).rejects.toThrow('desktop');
  await expect(app.call('queue.sendNow', { sessionId, id }, remote)).rejects.toThrow('desktop');
  await expect(app.call('queue.resume', { sessionId }, remote)).rejects.toThrow('desktop');
  expect(rt.queue[0].text).toBe(text);
  end();
  await vi.waitFor(() => expect(card()?.verification?.lawsDigest).toBe(digest));
  end('provider failed');
  expect(card().verification).toMatchObject({ status: 'interrupted', accepted: false });
  expect(check).not.toHaveBeenCalled();
});

it('rejects missing or empty laws before sending the task to a provider', async () => {
  const { home, seen, check, send, rt } = await fixture();
  await rm(path.join(home, 'LAWS.bend'));
  await expect(send()).rejects.toThrow('Use Standard');
  await writeFile(path.join(home, 'LAWS.bend'), 'import Base');
  await expect(send()).rejects.toThrow('Define at least one law');
  expect(seen).toEqual([]);
  expect(rt.queue).toEqual([]);
  expect(rt.items.some(i => i.type === 'user')).toBe(false);
  expect(check).not.toHaveBeenCalled();
});

it('holds a verified retry for manual correction when the original laws changed', async () => {
  const { app, home, rt, seen, check, send, card, end } = await fixture();
  await send();
  const id = card().id;
  expect(rt.returnUntaken({ ids: new Set([id]) })).toBe(1);
  expect(rt.queue[0]).toMatchObject({ text, lawsDigest: digest });
  await writeFile(path.join(home, 'LAWS.bend'), laws.replace('example', 'replacement'));
  end();
  await vi.waitFor(() => expect(rt.queue[0]?.byHand).toBe(true));
  await expect(app.call('queue.sendNow', { sessionId: rt.id, id })).rejects.toThrow('changed since the first attempt');
  expect(seen).toHaveLength(1);
  expect(check).not.toHaveBeenCalled();
  await writeFile(path.join(home, 'LAWS.bend'), laws);
  await app.call('queue.sendNow', { sessionId: rt.id, id });
  await vi.waitFor(() => expect(seen).toHaveLength(2));
  expect(rt.queue).toHaveLength(0);
  end();
  await vi.waitFor(() => expect(check).toHaveBeenCalledTimes(1));
});

it('rejects a combined verdict for multiple user messages taken in the same turn', async () => {
  const { rt, send, card, check, end } = await fixture();
  await send();
  await send('a second task', true);
  expect(rt.queue).toHaveLength(0);
  end();
  expect(card().verification).toMatchObject({ status: 'interrupted', accepted: false });
  expect(check).not.toHaveBeenCalled();
});

it('keeps a rejected proof separate from passing command results', async () => {
  const { app, home, rt, send, card, check, end } = await fixture();
  check.mockResolvedValueOnce({ status: 'failed', detail: 'The laws changed.' });
  await app.call('checks.save', { cwd: home, check: { id: 'tests', kind: 'command', say: 'Run tests', run: 'node -e "process.exit(0)"' } });
  await send();
  rt.add<ToolItem>({ type: 'tool', kind: 'bash', title: 'Change', name: 'Bash', status: 'done', detail: { command: 'echo x > example.ts' } });
  end();
  await vi.waitFor(() => expect(card().verification).toMatchObject({ status: 'failed', checks: 'passed', commands: 1, accepted: false }), { timeout: 5000 });
});

it('rejects stale proof results after the next turn and restores pending evidence as interrupted', async () => {
  const { check, rt, send, card, end } = await fixture();
  let finish!: () => void;
  check.mockImplementation(() => new Promise(resolve => { finish = () => resolve(passed); }));
  await send();
  end();
  await vi.waitFor(() => expect(check).toHaveBeenCalledTimes(1));
  const restored = new SessionRuntime({ ...rt.meta }, () => {}, () => {});
  restored.loadRestored([structuredClone(card())]);
  expect(restored.get<UserItem>(card().id)?.verification?.status).toBe('interrupted');
  await send('next task');
  expect(check.mock.calls[0][1].aborted).toBe(true);
  finish();
  await Promise.resolve();
  expect(card().verification).toMatchObject({ status: 'interrupted', accepted: false });
  end();
});

it('a stop during baseline capture prevents the provider write even if the file read finishes late', async () => {
  const { home, rt, app, send, seen, check } = await fixture();
  let finish!: () => void;
  const capture = vi.spyOn(proof, 'captureLaws').mockImplementation(() => new Promise(resolve => {
    finish = () => resolve({ root: home, realRoot: home, digest });
  }));
  const pending = send();
  await vi.waitFor(() => expect(capture).toHaveBeenCalledTimes(1));
  await app.call('session.interrupt', { sessionId: rt.id });
  expect(capture.mock.calls[0][1].aborted).toBe(true);
  finish();
  await expect(pending).rejects.toThrow(/stopped or changed/);
  expect(seen).toEqual([]);
  expect(check).not.toHaveBeenCalled();
});

it('does not accept a partial set of commands if another applicable check lacks approval', async () => {
  const { app, home, rt, send, card, end } = await fixture();
  const withheld = { id: 'withheld', kind: 'command' as const, say: 'Needs approval', run: 'node -e "process.exit(1)"' };
  await app.call('checks.save', { cwd: home, check: withheld });
  await app.call('checks.allow', { cwd: home, id: withheld.id, run: withheld.run, allow: false });
  await app.call('checks.save', { cwd: home, check: { id: 'tests', kind: 'command', say: 'Run tests', run: 'node -e "process.exit(0)"' } });
  await send();
  rt.add<ToolItem>({ type: 'tool', kind: 'bash', title: 'Change', name: 'Bash', status: 'done', detail: { command: 'echo x > example.ts' } });
  end();
  await vi.waitFor(() => expect(card().verification).toMatchObject({ status: 'passed', checks: 'unverified', commands: 1, accepted: false }), { timeout: 5000 });
});

it('keeps failing project checks separate from an automatic correction turn', async () => {
  const { app, home, rt, send, card, end } = await fixture();
  await app.call('checks.save', { cwd: home, check: { id: 'tests', kind: 'command', say: 'Run tests', run: 'node -e "process.exit(1)"' } });
  await send();
  rt.add<ToolItem>({ type: 'tool', kind: 'bash', title: 'Change', name: 'Bash', status: 'done', detail: { command: 'echo x > example.ts' } });
  end();
  await vi.waitFor(() => expect(card().verification).toMatchObject({ checks: 'failed', commands: 1, accepted: false }), { timeout: 5000 });
  await vi.waitFor(() => expect(rt.turnActive).toBe(true));
  end('correction stopped');
  expect(card().verification?.accepted).toBe(false);
});
