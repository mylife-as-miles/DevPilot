import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import type { HandoverState } from '../../shared/handover';
import type { ProviderId, TurnItem } from '../../shared/protocol';
import { App } from '../../server/app';
import { SessionRuntime } from '../../server/core/runtime';
import { DemoProvider } from '../../server/providers/demo';
import type { Provider, ProviderContext } from '../../server/providers/types';
import { registerIntelligence } from '../../server/services/intelligence';

const file = 'refresh.ts';
const objective = 'Implement the token refresh feature.';
const memoryTitle = 'The original refresh contract requires mobile parity';
const expectedContent = 'Keep the event indicator for old mobile clients.';

function recordProvider(id: ProviderId, context: ProviderContext, received: { provider: ProviderId; text: string }[]): Provider {
  const provider = new DemoProvider(context, { speed: 0 });
  Object.assign(provider, { id, name: id === 'claude' ? 'Claude Code' : 'Codex' });
  const open = provider.open.bind(provider);
  provider.open = async (rt, options) => {
    const handle = await open(rt, options);
    handle.send = async (item, send) => {
      send?.check?.();
      received.push({ provider: id, text: item.text });
      send?.taken?.();
      if (rt.get(item.id)) rt.taken(item.id);
      rt.beginTurn();
      rt.add<TurnItem>({ type: 'turn', durationMs: 10, stopReason: 'completed' });
      rt.endTurn();
    };
    return handle;
  };
  return provider as unknown as Provider;
}

async function fixture(run: (fixture: Awaited<ReturnType<typeof startFixture>>) => Promise<void>) {
  const setup = await startFixture();
  try { await run(setup); }
  finally { try { await setup.close(); } finally { await rm(setup.root, { recursive: true, force: true }); } }
}

async function startFixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'handover-app-recovery-'));
  const cwd = path.join(root, 'repo');
  const home = path.join(root, 'profile');
  function git(...args: string[]) {
    return execFileSync('git', ['-C', cwd, ...args], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: {
        ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull,
        GIT_AUTHOR_NAME: 'Recovery fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
        GIT_COMMITTER_NAME: 'Recovery fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
      },
    }).trim();
  }
  const received: { provider: ProviderId; text: string }[] = [];
  let app: App | undefined;
  const start = () => {
    const next = new App({ home, userHome: root, quiet: true,
      providers: [ctx => recordProvider('claude', ctx, received), ctx => recordProvider('codex', ctx, received)] });
    registerIntelligence(next);
    return app = next;
  };
  const close = async () => {
    const active = app;
    app = undefined;
    await active?.dispose();
  };
  try {
    await Promise.all([mkdir(cwd), mkdir(home)]);
    await writeFile(path.join(home, 'state.json'), JSON.stringify({ projects: [], settings: { onboarded: true, prewarm: false }, sessions: [], accounts: [] }));
    await writeFile(path.join(cwd, file), 'export function refresh() { return true; }\n');
    git('init', '-qb', 'main');
    git('add', file);
    git('commit', '-qm', 'Initial refresh fixture');
    const first = start();
    const sessionId = (await first.call('session.create', { provider: 'claude', cwd, title: 'Refresh task' })).session.id;
    await first.call('handover.configure', { sessionId, policy: { enabled: true } });
    await first.call('handover.editTask', { sessionId, edit: { action: 'start', objective } });
    await writeFile(path.join(cwd, file), 'export function refresh() { return null; }\n');
    const checkpoint = (await first.call('handover.checkpoint', { sessionId })).checkpoint;
    expect(checkpoint?.files).toContain(file);
    const prepare = async () => {
      const active = app!;
      expect(await active.call('session.switchAgent', { sessionId, provider: 'codex' })).toMatchObject({ ok: true });
      const record = (await active.call('handover.overview', { sessionId })).transfers.find(transfer => transfer.state === 'prepared');
      expect(record?.checkpointId).toBe(checkpoint?.id);
      expect(record).toBeDefined();
      return record!;
    };
    return { root, cwd, git, received, sessionId, first, prepare, close, start };
  } catch (error) {
    try { await close(); } finally { await rm(root, { recursive: true, force: true }); }
    throw error;
  }
}

async function state(app: App, sessionId: string, id: string, next: HandoverState) {
  await vi.waitFor(async () => {
    const overview = await app.call('handover.overview', { sessionId });
    expect(overview.transfers.find(transfer => transfer.id === id)?.state).toBe(next);
  }, { timeout: 7_000 });
}

it('recovers a durable in-flight offer as uncertain and only acts on a new explicit input', async () => {
  await fixture(async ({ first, sessionId, prepare, close, start, received }) => {
    const record = await prepare();
    const offer = await first.intelligence.handover.offer(first.runtime(sessionId), record.id, 'receipt-lost-at-exit');
    expect(offer?.text).toContain(record.id);
    await state(first, sessionId, record.id, 'offering');
    // Exit at the durable offer boundary without simulating a provider receipt.
    await close();
    const recovered = start();
    expect(received).toHaveLength(0);
    await state(recovered, sessionId, record.id, 'uncertain');
    const continuation = 'Review the current worktree before continuing.';
    const input = { sessionId, text: continuation, submitId: 'new-explicit-continuation' };
    expect((await recovered.call('session.send', input)).ok).toBe(true);
    expect((await recovered.call('session.send', input)).ok).toBe(true);
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ provider: 'codex', text: expect.stringContaining(continuation) });
    expect(received[0].text).not.toContain(record.id);
    await state(recovered, sessionId, record.id, 'uncertain');
    const snapshot = await recovered.call('session.snapshot', { sessionId });
    expect(snapshot.items.filter(row => row.type === 'user').map(row => row.text)).toEqual([continuation]);
  });
}, 30_000);

it.each(['cancel', 'undo'] as const)('keeps a %s before delivery from becoming a provider receipt', async (action) => {
  await fixture(async ({ first, sessionId, prepare, received }) => {
    const record = await prepare();
    if (action === 'undo') {
      expect(await first.call('session.switchAgent', { sessionId, provider: 'claude' })).toMatchObject({ ok: true, undone: true });
      await state(first, sessionId, record.id, 'superseded');
    } else {
      await first.call('handover.cancel', { sessionId, id: record.id });
      await state(first, sessionId, record.id, 'cancelled');
    }
    expect(received).toHaveLength(0);
    expect((await first.call('session.send', { sessionId, text: 'Inspect the unfinished work.' })).ok).toBe(true);
    expect(received).toHaveLength(1);
    expect(received[0].provider).toBe(action === 'undo' ? 'claude' : 'codex');
    expect(received[0].text).not.toContain(record.id);
    await state(first, sessionId, record.id, action === 'undo' ? 'superseded' : 'cancelled');
  });
}, 30_000);

it('keeps checkpoint identities scoped to the originating session and flags a changed HEAD', async () => {
  await fixture(async ({ first, sessionId, prepare, root, git }) => {
    const record = await prepare();
    const lane = path.join(root, 'lane');
    git('worktree', 'add', '--detach', lane);
    const other = (await first.call('session.create', { provider: 'codex', cwd: lane })).session.id;
    expect(await first.call('handover.preview', { sessionId: other, id: record.id })).toBeNull();
    expect(await first.intelligence.handover.offer(first.runtime(other), record.id, 'other-worktree-submission')).toBeUndefined();
    git('add', file);
    git('commit', '-qm', 'Advance the original worktree');
    const current = await first.call('handover.preview', { sessionId, id: record.id });
    expect(current?.checkpoint.id).toBe(record.checkpointId);
    expect(current?.compatibility).toBe('changed_workspace');
    expect(current?.checkpoint.workspace.commit).not.toBe(git('rev-parse', 'HEAD'));
  });
}, 30_000);

it('retains current graph links when supplemental search stalls and invalidates them on removal', async () => {
  await fixture(async ({ first, sessionId, prepare }) => {
    await first.call('intelligence.policy', { sessionId, policy: { enabled: true, context: false } });
    const decision = await first.call('intelligence.save', { sessionId, memory: {
      kind: 'architectural_decision', title: memoryTitle, content: expectedContent, scope: 'project', relatedFiles: [file],
    } });
    const record = await prepare();
    const search = vi.spyOn(first.intelligence, 'search').mockImplementation(() => new Promise<never>(() => {}));
    try {
      const offer = await first.intelligence.handover.offer(first.runtime(sessionId), record.id, 'slow-search');
      expect(search).toHaveBeenCalled();
      expect(offer?.text).toContain(memoryTitle);
      expect(offer?.text).toContain('supplemental memory search unavailable');
      expect(offer?.valid()).toBe(true);
      await first.call('intelligence.change', { sessionId, id: decision.id, action: 'forget' });
      expect(offer?.valid()).toBe(false);
      offer?.release(true);
      await state(first, sessionId, record.id, 'prepared');
      const rebuilt = await first.call('handover.preview', { sessionId, id: record.id });
      expect(rebuilt?.memory).toEqual([]);
      expect(rebuilt?.omitted).toContain('memory lookup unavailable');
    } finally {
      search.mockRestore();
    }
  });
}, 30_000);

it('rebuilds a prepared payload after a linked memory was forgotten', async () => {
  await fixture(async ({ first, sessionId, prepare, received }) => {
    await first.call('intelligence.policy', { sessionId, policy: { enabled: true, context: false } });
    const decision = await first.call('intelligence.save', { sessionId, memory: {
      kind: 'architectural_decision', title: memoryTitle, content: expectedContent, scope: 'project', relatedFiles: [file],
    } });
    const record = await prepare();
    const preview = await first.call('handover.preview', { sessionId, id: record.id });
    expect(preview?.memory).toContainEqual(expect.objectContaining({ id: decision.id, title: memoryTitle }));
    await first.call('intelligence.change', { sessionId, id: decision.id, action: 'forget' });
    const rebuilt = await first.call('handover.preview', { sessionId, id: record.id });
    expect(rebuilt?.memory.some(memory => memory.id === decision.id)).toBe(false);
    const text = 'Continue with the implementation.';
    expect((await first.call('session.send', { sessionId, text })).ok).toBe(true);
    await state(first, sessionId, record.id, 'delivered');
    expect(received).toEqual([{ provider: 'codex', text: expect.stringContaining(record.id) }]);
    expect(received[0].text).not.toContain(memoryTitle);
    expect(received[0].text).not.toContain(expectedContent);
    const snapshot = await first.call('session.snapshot', { sessionId });
    expect(snapshot.items.filter(row => row.type === 'user').map(row => row.text)).toEqual([text]);
    expect(JSON.stringify(snapshot.items)).not.toContain('<handover_manifest>');
  });
}, 30_000);

it('scopes delegation context to the parent worktree and keeps parent ownership after contributions', async () => {
  await fixture(async ({ first, sessionId, cwd, root, git }) => {
    const parent = first.runtime(sessionId);
    const handover = first.intelligence.handover;
    const child = (subtaskId: string, folder: string) => new SessionRuntime({ id: subtaskId, provider: 'codex', model: 'controlled',
      cwd: folder, status: 'idle', title: subtaskId, titleSource: 'user', mode: 'default', createdAt: 1, updatedAt: 1,
      usage: { inputTokens: 0, outputTokens: 0, turns: 0 } }, () => {}, () => {});
    const check = child('review-refresh', cwd);
    await vi.waitFor(async () => {
      const block = await handover.delegation(parent, check, 'Investigate the failed refresh checks.');
      expect(block).toContain(objective);
      expect(block).toContain('"parentOwnsTask":true');
    }, { timeout: 3_000 });
    handover.contribution(parent, check, 'same-worktree-result', 'done');
    await vi.waitFor(async () => {
      const overview = await first.call('handover.overview', { sessionId });
      expect(overview.task?.owner).toBe('claude');
      expect(overview.checkpoint?.reason).toBe('delegate');
      expect(overview.checkpoint?.progress).toContainEqual({ source: 'delegate', state: 'unknown', text: 'Delegate codex returned a report (same worktree)' });
    }, { timeout: 5_000 });

    const lane = path.join(root, 'child-lane');
    git('worktree', 'add', '--detach', lane);
    await writeFile(path.join(lane, 'experimental-only.ts'), 'export const experimental = true;\n');
    const isolated = child('experiment', lane);
    await vi.waitFor(async () => {
      expect(await handover.delegation(parent, isolated, 'Try a separate implementation.')).toBeUndefined();
      handover.contribution(parent, isolated, 'separate-worktree-result', 'failed');
      const overview = await first.call('handover.overview', { sessionId });
      expect(overview.checkpoint?.progress).toContainEqual({ source: 'delegate', state: 'blocked', text: 'Delegate codex failed (separate worktree)' });
    }, { timeout: 6_000 });
    const settled = await first.call('handover.overview', { sessionId });
    expect(settled.task?.owner).toBe('claude');
    expect(settled.checkpoint?.files).not.toContain('experimental-only.ts');
    expect(settled.checkpoint?.workspace.changes.some(change => change.path === 'experimental-only.ts')).toBe(false);
  });
}, 30_000);
