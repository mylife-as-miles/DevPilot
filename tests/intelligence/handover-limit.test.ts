import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HandoverPolicy } from '../../shared/handover';
import { DEFAULT_ACCOUNT, type NoticeItem, type ProviderId, type RateLimit, type UserItem } from '../../shared/protocol';
import { App } from '../../server/app';
import { DemoProvider } from '../../server/providers/demo';
import type { ProviderContext } from '../../server/providers/types';
import { registerIntelligence } from '../../server/services/intelligence';

type Agent = Extract<ProviderId, 'claude' | 'codex'>;
type Refusal = 'limit' | 'temporary';
interface Controls {
  next: Partial<Record<Agent, Refusal>>;
  beforeAuth?: (agent: Agent) => Promise<void>;
  afterAccepted?: (agent: Agent) => Promise<void>;
  used: Map<string, number>;
  omitFresh: Set<Agent>;
  sent: { agent: Agent; id: string; text: string }[];
}

const cleanup: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  for (const stop of cleanup.splice(0).reverse()) await stop();
});

function windows(percent: number): RateLimit[] {
  return [{ id: 'five-hour', label: '5-hour', percent, resetsAt: Date.now() + 3_600_000, windowMins: 300 }];
}

function standIn(agent: Agent, controls: Controls) {
  return (ctx: ProviderContext) => {
    const provider = new DemoProvider(ctx, { speed: 0 });
    const name = agent === 'claude' ? 'Claude Code' : 'Codex';
    Object.assign(provider, { id: agent, name });
    provider.info = async () => {
      await controls.beforeAuth?.(agent);
      return { id: agent, name, installed: true, auth: { loggedIn: true, plan: 'Pro' } };
    };
    const account = `${agent}:${ctx.account?.id ?? DEFAULT_ACCOUNT}`;
    provider.limits = async () => {
      const limits = windows(controls.used.get(account) ?? 20);
      if (!controls.omitFresh.has(agent)) ctx.emit({ type: 'limits.updated', provider: agent, limits, meta: { planLimits: true } });
      return limits;
    };
    const open = provider.open.bind(provider);
    provider.open = async (rt, options) => {
      const session = await open(rt, options);
      session.send = async (item, send) => {
        send?.check?.();
        controls.sent.push({ agent, id: item.id, text: item.text });
        rt.taken(item.id);
        rt.beginTurn('Thinking');
        send?.taken?.();
        await controls.afterAccepted?.(agent);
        const refused = controls.next[agent];
        delete controls.next[agent];
        if (refused === 'limit') {
          controls.used.set(account, 100);
          await provider.limits();
          const text = 'You have reached your usage limit.';
          rt.add<NoticeItem>({ type: 'notice', variant: 'error', text,
            limit: { origin: 'user', userItemId: item.id, window: '5-hour', resetsAt: windows(100)[0].resetsAt } });
          rt.endTurn(text);
        } else if (refused === 'temporary') {
          rt.endTurn('Connection reset by peer.');
        } else {
          rt.add({ type: 'text', text: 'Checkout work is ready for review.', streaming: false });
          rt.endTurn();
        }
      };
      return session;
    };
    return provider;
  };
}

async function setup(policy: Partial<HandoverPolicy> = {}, continueAtLimit = false) {
  const folder = mkdtempSync(path.join(tmpdir(), 'devpilot-handover-limit-'));
  cleanup.push(() => rmSync(folder, { recursive: true, force: true }));
  const home = path.join(folder, 'profile'), cwd = path.join(folder, 'repo');
  mkdirSync(home);
  mkdirSync(cwd);
  writeFileSync(path.join(home, 'state.json'), JSON.stringify({ projects: [], sessions: [], accounts: [],
    settings: { onboarded: true, prewarm: false, continueAtLimit } }));
  writeFileSync(path.join(cwd, 'checkout.ts'), 'export const quote = 1;\n');
  const git = (...args: string[]) => execFileSync('git', args, { cwd, stdio: 'ignore' });
  git('init', '-b', 'main');
  git('add', '.');
  git('-c', 'user.name=Handover test', '-c', 'user.email=handover@example.invalid', 'commit', '-m', 'Fixture');
  const controls: Controls = { next: { claude: 'limit' }, sent: [], used: new Map(), omitFresh: new Set() };
  const app = new App({ home, userHome: folder, providers: [standIn('claude', controls), standIn('codex', controls)], quiet: true, backgroundLimitMs: { settle: 0, max: 0 } });
  cleanup.push(() => app.dispose());
  registerIntelligence(app);
  const reply = await app.call('session.create', { provider: 'claude', cwd });
  const sessionId = reply.session.id;
  const rt = app.runtime(sessionId);
  await app.call('handover.configure', { sessionId, policy: { enabled: true, graph: false, ...policy } });
  await app.call('handover.editTask', { sessionId, edit: { action: 'start', objective: 'Preserve checkout response compatibility.' } });
  await app.call('handover.checkpoint', { sessionId });
  await app.call('provider.limits', { provider: 'codex', force: true });
  const text = 'Continue the checkout implementation.';
  const start = () => app.call('session.send', { sessionId, text });
  const overview = () => app.call('handover.overview', { sessionId });
  const notices = () => rt.items.filter((item): item is NoticeItem => item.type === 'notice' && !!item.limit);
  const decided = async (expected: Agent[] = ['claude']) => {
    const decisions = (app as unknown as { limitDecisions: Map<string, Set<string>> }).limitDecisions;
    await vi.waitFor(() => {
      expect(notices().map(item => item.limit?.provider)).toEqual(expected);
      expect(decisions.has(sessionId)).toBe(false);
    }, { timeout: 8000 });
  };
  return { app, sessionId, rt, controls, text, start, overview, notices, decided };
}

describe('controlled cross-provider limit handover', () => {
  it('leaves a confirmed limit on the source unless the user configured eligible providers', async () => {
    const fixture = await setup();
    await fixture.start();
    await fixture.decided();
    expect(fixture.rt.meta.provider).toBe('claude');
    expect(fixture.controls.sent.map(item => item.agent)).toEqual(['claude']);
    await expect(fixture.overview()).resolves.toMatchObject({ task: { owner: 'claude' }, transfers: [] });
  }, 15_000);

  it('switches and continues the original authored input once after a confirmed limit when authorized', async () => {
    const fixture = await setup({ fallbackProviders: ['codex'], continueAfterLimit: true, maxAutomaticTransitions: 1 });
    await fixture.start();
    await fixture.decided();
    await vi.waitFor(async () => expect(await fixture.overview()).toMatchObject({ task: { owner: 'codex' }, transfers: [
      { from: 'claude', to: 'codex', state: 'delivered', reason: 'limit', manifest: { destinationLeg: expect.stringMatching(/^[a-f\d]{64}$/) } },
    ] }), { timeout: 8000 });
    const [source, destination] = fixture.controls.sent;
    expect(fixture.controls.sent).toHaveLength(2);
    expect([source.agent, destination.agent]).toEqual(['claude', 'codex']);
    expect(destination.id).toBe(source.id);
    expect(destination.text).toContain('<handover_manifest>');
    expect(destination.text).toContain('Preserve checkout response compatibility.');
    expect(destination.text).toContain(fixture.text);
    const authored = fixture.rt.items.filter((item): item is UserItem => item.type === 'user' && !item.parentId);
    expect(authored.map(item => item.text)).toEqual([fixture.text]);
    expect(fixture.notices()[0]?.limit?.continuedWith).toBeTruthy();
  }, 15_000);

  it('honors the same-provider account rotation before considering a cross-provider handover', async () => {
    const fixture = await setup({ fallbackProviders: ['codex'], continueAfterLimit: true }, true);
    const { account } = await fixture.app.call('account.add', { provider: 'claude', label: 'Backup for replay' });
    await fixture.app.call('provider.limits', { provider: 'claude', accountId: account.id, force: true });
    await fixture.start();
    await fixture.decided();
    expect(fixture.rt.meta.provider).toBe('claude');
    expect(fixture.rt.meta.accountId).toBe(account.id);
    expect(fixture.controls.sent.map(item => item.agent)).toEqual(['claude', 'claude']);
    await expect(fixture.overview()).resolves.toMatchObject({ transfers: [] });
  }, 15_000);

  it('stops an automatic refusal chain at the work item cap even when the alternate has room', async () => {
    const fixture = await setup({ fallbackProviders: ['claude', 'codex'], continueAfterLimit: true, maxAutomaticTransitions: 1 });
    fixture.controls.next.codex = 'limit';
    fixture.controls.afterAccepted = async agent => {
      if (agent !== 'codex') return;
      await vi.waitFor(async () => expect(await fixture.overview()).toMatchObject({ task: { owner: 'codex' } }));
      fixture.controls.used.set(`claude:${DEFAULT_ACCOUNT}`, 20);
      await fixture.app.call('provider.limits', { provider: 'claude', force: true });
    };
    await fixture.start();
    await fixture.decided(['claude', 'codex']);
    expect(fixture.rt.meta.provider).toBe('codex');
    expect(fixture.controls.sent.map(item => item.agent)).toEqual(['claude', 'codex']);
    expect(fixture.notices()[1]?.limit?.continuedWith).toBeUndefined();
    await expect(fixture.overview()).resolves.toMatchObject({ transfers: [{ state: 'delivered', reason: 'limit' }] });
  }, 15_000);

  it('leaves a prepared transfer waiting for personal input when automatic continuation is off', async () => {
    const fixture = await setup({ fallbackProviders: ['codex'], continueAfterLimit: false });
    await fixture.start();
    await fixture.decided();
    expect(fixture.rt.meta.provider).toBe('codex');
    expect(fixture.controls.sent.map(item => item.agent)).toEqual(['claude']);
    await expect(fixture.overview()).resolves.toMatchObject({ task: { owner: 'claude' }, transfers: [{ to: 'codex', state: 'prepared' }] });
  }, 15_000);

  it('leaves cached-only destination quota for the user to resolve', async () => {
    const fixture = await setup({ fallbackProviders: ['codex'], continueAfterLimit: true });
    fixture.controls.omitFresh.add('codex');
    await fixture.start();
    await fixture.decided();
    expect(fixture.rt.meta.provider).toBe('claude');
    expect(fixture.controls.sent.map(item => item.agent)).toEqual(['claude']);
    await expect(fixture.overview()).resolves.toMatchObject({ transfers: [] });
  }, 15_000);

  it('does not transfer on a temporary provider error', async () => {
    const fixture = await setup({ fallbackProviders: ['codex'], continueAfterLimit: true });
    fixture.controls.next.claude = 'temporary';
    await fixture.start();
    await vi.waitFor(() => expect(fixture.rt.meta.status).toBe('error'));
    expect(fixture.rt.meta.provider).toBe('claude');
    expect(fixture.controls.sent.map(item => item.agent)).toEqual(['claude']);
    await expect(fixture.overview()).resolves.toMatchObject({ transfers: [] });
  }, 15_000);

  it('honors Stop while a destination becomes ready', async () => {
    const fixture = await setup({ fallbackProviders: ['codex'], continueAfterLimit: true });
    let release!: () => void;
    let entered = false;
    const heldAuth = new Promise<void>(resolve => { release = resolve; });
    fixture.controls.beforeAuth = async agent => {
      if (agent !== 'codex') return;
      entered = true;
      await heldAuth;
    };
    await fixture.start();
    try {
      await vi.waitFor(() => expect(entered).toBe(true), { timeout: 8000 });
      await fixture.app.call('session.interrupt', { sessionId: fixture.sessionId });
    } finally { release(); }
    await fixture.decided();
    expect(fixture.rt.meta.provider).toBe('claude');
    expect(fixture.controls.sent.map(item => item.agent)).toEqual(['claude']);
    await expect(fixture.overview()).resolves.toMatchObject({ transfers: [] });
  }, 15_000);
});
