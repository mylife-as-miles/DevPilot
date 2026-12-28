/**
 * Gateway accounts end to end on the bridge's side: what each agent's process is started with (Claude
 * Code's environment, Codex's model provider, OpenCode's config), the gateway service (the list, keys,
 * what it never writes or sends), the account a gateway makes, and the billing rules: Subscription Only,
 * and a chat on a gateway account that never moves to another source by itself.
 */
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { NoticeItem, TimelineItem } from '@shared/protocol';
import { GATEWAY_METHOD, type GatewayInfo } from '@shared/gateway';
import { App } from '../server/app';
import { DemoProvider } from '../server/providers/demo';
import { ClaudeProvider } from '../server/providers/claude';
import { CodexProvider } from '../server/providers/codex';
import type { GatewayLaunch, GatewayLink, ProviderContext } from '../server/providers/types';
import { claudeChatModelEnv, claudeGatewayEnv, codexGatewayConfig, gatewayAuth, opencodeGatewayEnv } from '../server/providers/gateway-agent';
import { GatewayService, gatewaysOf } from '../server/services/gateway';
import { registerServices } from '../server/services';

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});
const temp = (name = 'dp-gw-') => {
  const dir = mkdtempSync(path.join(tmpdir(), name));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
async function until(pred: () => boolean, what: string, ms = 5000) {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error(`Timed out waiting for ${what}`);
    await new Promise(r => setTimeout(r, 5));
  }
}

/** A gateway that speaks everything and lists two models, one of them unable to use tools. */
async function fakeGateway(opts: { anthropic?: boolean; responses?: boolean; only?: string } = {}): Promise<string> {
  const json = (res: ServerResponse, status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  const server: Server = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      if (req.url === '/v1/models') return json(res, 200, { data: [
        { id: 'coder-1', name: 'Coder One', supported_parameters: ['tools', 'reasoning'] },
        { id: 'plain-1', supported_parameters: ['temperature'] },
        { id: 'chat-2' },
      ] });
      // A key that may use one protocol only: the others refuse it.
      if (opts.only && req.method === 'POST' && req.url !== opts.only) return json(res, 403, { error: 'this key may not use this endpoint' });
      if (req.url === '/v1/messages' && opts.anthropic !== false) return json(res, 400, { error: 'model is required' });
      if (req.url === '/v1/responses' && opts.responses !== false) return json(res, 400, { error: 'model is required' });
      if (req.url === '/v1/chat/completions') return json(res, 400, { error: 'messages is required' });
      res.writeHead(404).end();
    });
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  cleanups.push(() => new Promise<void>(r => server.close(() => r())));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const launch: GatewayLaunch = {
  id: 'gw1', name: 'My proxy', billing: 'metered', protocol: 'anthropic',
  base: 'http://127.0.0.1:5555/g/gw1', token: 'dpg_relaytoken', helper: 'coder-1',
  models: [{ id: 'coder-1', kind: 'chat', tools: true, reasoning: true }, { id: 'chat-2', kind: 'chat' }],
};

describe('what each agent is started with', () => {
  it('Claude Code: the relay as its address, the relay token as its credential, nothing that routes elsewhere', () => {
    const env = claudeGatewayEnv({
      PATH: '/bin', CLAUDE_CONFIG_DIR: '/acc', ANTHROPIC_API_KEY: 'sk-ant-person', CLAUDE_CODE_OAUTH_TOKEN: 'oauth', CLAUDE_CODE_USE_BEDROCK: '1',
      ANTHROPIC_MODEL: 'x', ANTHROPIC_CUSTOM_HEADERS: 'a: b',
    }, launch);
    expect(env).toMatchObject({
      PATH: '/bin', CLAUDE_CONFIG_DIR: '/acc',
      ANTHROPIC_BASE_URL: 'http://127.0.0.1:5555/g/gw1', ANTHROPIC_AUTH_TOKEN: 'dpg_relaytoken', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      ANTHROPIC_DEFAULT_OPUS_MODEL: 'coder-1', ANTHROPIC_DEFAULT_SONNET_MODEL: 'coder-1', ANTHROPIC_DEFAULT_HAIKU_MODEL: 'coder-1',
    });
    for (const k of ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_USE_BEDROCK', 'ANTHROPIC_MODEL', 'ANTHROPIC_CUSTOM_HEADERS']) expect(env[k]).toBeUndefined();
    // A chat's own process: its sub-agents' Opus and Sonnet run on the chat's model, not one nobody picked.
    expect(claudeChatModelEnv(env, launch, 'chat-2')).toMatchObject({ ANTHROPIC_DEFAULT_OPUS_MODEL: 'chat-2', ANTHROPIC_DEFAULT_SONNET_MODEL: 'chat-2', ANTHROPIC_DEFAULT_HAIKU_MODEL: 'coder-1' });
    expect(claudeChatModelEnv(env, launch, 'not-the-gateways')).toBe(env);
  });

  it('Codex: a model provider of its own process speaking Responses to the relay, no OpenAI sign-in', () => {
    const { config, env } = codexGatewayConfig({ ...launch, protocol: 'responses', name: 'Say "hi"' });
    expect(config).toEqual([
      'model_provider="devpilot_gateway"',
      'model_providers.devpilot_gateway.name="Say \\"hi\\""',
      'model_providers.devpilot_gateway.base_url="http://127.0.0.1:5555/g/gw1/v1"',
      'model_providers.devpilot_gateway.env_key="DEVPILOT_GATEWAY_TOKEN"',
      'model_providers.devpilot_gateway.wire_api="responses"',
      'model_providers.devpilot_gateway.requires_openai_auth=false',
      'model_providers.devpilot_gateway.supports_websockets=false',
    ]);
    expect(env).toEqual({ DEVPILOT_GATEWAY_TOKEN: 'dpg_relaytoken' });
  });

  it('OpenCode: one provider per gateway over the person\'s own inline config, the token in the environment', () => {
    const own = JSON.stringify({ theme: 'x', provider: { mine: { npm: '@ai-sdk/openai-compatible' } } });
    const env = opencodeGatewayEnv([{ ...launch, protocol: 'chat' }], own)!;
    const cfg = JSON.parse(env.OPENCODE_CONFIG_CONTENT);
    expect(cfg.theme).toBe('x');
    expect(cfg.provider.mine).toEqual({ npm: '@ai-sdk/openai-compatible' });
    expect(cfg.provider['devpilot-gw1']).toEqual({
      npm: '@ai-sdk/openai-compatible', name: 'My proxy',
      options: { baseURL: 'http://127.0.0.1:5555/g/gw1/v1', apiKey: '{env:DEVPILOT_GATEWAY_GW1}' },
      models: { 'coder-1': { name: 'coder-1', tool_call: true, reasoning: true }, 'chat-2': { name: 'chat-2' } },
    });
    expect(env.DEVPILOT_GATEWAY_GW1).toBe('dpg_relaytoken');
    expect(env.OPENCODE_CONFIG_CONTENT).not.toContain('dpg_relaytoken');
    expect(opencodeGatewayEnv([], own)).toBeUndefined();
  });

  it('a gateway account reads as an API: signed in through its gateway, or why not', () => {
    expect(gatewayAuth(undefined).auth.loggedIn).toBe(false);
    const gw = { name: 'Proxy', probe: { at: 1, reached: true, protocols: { anthropic: 'yes' as const }, models: [], modelsAnswer: 'yes' as const } } as unknown as GatewayInfo;
    expect(gatewayAuth(gw)).toEqual({ auth: { loggedIn: true, method: GATEWAY_METHOD, plan: 'Proxy' } });
    expect(gatewayAuth({ ...gw, probe: { ...gw.probe!, modelsAnswer: 'auth' } }).auth.loggedIn).toBe(false);
    expect(gatewayAuth({ ...gw, probe: { ...gw.probe!, reached: false, problem: 'Devpilot could not reach the gateway: no answer.' } }).problem).toContain('could not reach');
  });
});

describe('the providers on a gateway account', () => {
  const link = (over: Partial<GatewayLaunch> = {}, info?: Partial<GatewayInfo>): GatewayLink => ({
    id: 'gw1',
    info: () => ({ name: 'My proxy', probe: { at: 1, reached: true, protocols: {}, models: [], modelsAnswer: 'yes' }, ...info }) as GatewayInfo,
    ready: async () => {},
    launch: () => ({ ...launch, ...over }),
  });
  const ctx = (gateway?: GatewayLink): ProviderContext => ({ log: () => {}, emit: () => {}, account: { id: 'acc1', dir: temp('dp-gw-acc-'), ...(gateway ? { gateway } : {}) } });

  it('Claude Code answers from its gateway: environment, sign-in row, models, no limits, no sign-in of its own', async () => {
    const p = new ClaudeProvider(ctx(link()));
    const env = p.env();
    expect(env.ANTHROPIC_BASE_URL).toBe(launch.base);
    expect(env.ANTHROPIC_AUTH_TOKEN).toBe(launch.token);
    expect((await p.info()).auth).toEqual({ loggedIn: true, method: GATEWAY_METHOD, plan: 'My proxy' });
    expect(await p.limits()).toEqual([]);
    await expect(p.login()).rejects.toThrow(/no sign-in of its own/);
    const caps = p.buildCaps(undefined, []);
    expect(caps.models.map(m => [m.id, m.efforts?.length ?? 0, m.isDefault])).toEqual([['coder-1', 3, true], ['chat-2', 0, false]]);
    expect(caps.features.fast).toBe(false);
  });

  it('Claude Code on any other account is unchanged', () => {
    const before = { ...process.env };
    const p = new ClaudeProvider(ctx());
    const env = p.env();
    expect(env.ANTHROPIC_BASE_URL).toBe(before.ANTHROPIC_BASE_URL);
    expect(env.ANTHROPIC_AUTH_TOKEN).toBe(before.ANTHROPIC_AUTH_TOKEN);
    expect(p.buildCaps(undefined, []).models.some(m => m.id === 'coder-1')).toBe(false);
  });

  it('Codex starts its app-server with the gateway\'s provider and answers from its gateway', async () => {
    const p = new CodexProvider(ctx(link({ protocol: 'responses' })));
    const opts = (p as unknown as { launchOptions(): { env?: Record<string, string>; config?: string[] } }).launchOptions();
    expect(opts.config).toContain('model_provider="devpilot_gateway"');
    expect(opts.env).toMatchObject({ DEVPILOT_GATEWAY_TOKEN: launch.token });
    expect(opts.env!.CODEX_HOME).toBeTruthy();
    expect((await p.info()).auth.method).toBe(GATEWAY_METHOD);
    expect(await p.limits()).toEqual([]);
    await expect(p.login()).rejects.toThrow(/no sign-in of its own/);
    // A delegated task's provider carries the same gateway.
    const d = p.forDelegate() as unknown as { launchOptions(): { config?: string[] } };
    expect(d.launchOptions().config).toContain('model_provider="devpilot_gateway"');
    await p.dispose?.();
  });

  it('Codex on any other account starts as before', () => {
    const p = new CodexProvider(ctx());
    const opts = (p as unknown as { launchOptions(): { env?: Record<string, string>; config?: string[] } }).launchOptions();
    expect(opts.config).toBeUndefined();
    expect(Object.keys(opts.env ?? {})).toEqual(['CODEX_HOME']);
  });
});

describe('the gateway service', () => {
  const service = (subscriptionOnly = false) => {
    const dir = temp();
    const states: unknown[] = [];
    const toasts: string[] = [];
    const s = new GatewayService(dir, { emit: st => states.push(st), toast: (_l, t) => toasts.push(t), subscriptionOnly: () => subscriptionOnly, log: () => {} });
    cleanups.push(() => s.dispose());
    return { s, dir, states, toasts };
  };

  it('adds a gateway, reads what it speaks, and never writes or sends its key', async () => {
    const root = await fakeGateway();
    const { s, dir } = service();
    await expect(s.add({ kind: 'cliproxyapi', url: root, billing: 'subscription', key: 'sk-proxy-key-123456' })).rejects.toThrow(/Confirm that you may use this key/);
    await expect(s.add({ kind: 'cliproxyapi', url: root })).rejects.toThrow(/who pays/);
    await expect(s.add({ kind: 'custom', url: 'http://example.com', billing: 'metered' })).rejects.toThrow(/https/);
    const gw = await s.add({ kind: 'cliproxyapi', url: `${root}/v1/`, billing: 'subscription', key: 'sk-proxy-key-123456', keyAuthorized: true });
    expect(gw).toMatchObject({ name: 'CLIProxyAPI', url: root, scope: 'loopback', protocols: ['anthropic', 'responses', 'chat'] });
    expect(gw.keys).toMatchObject([{ label: 'Key 1', authorized: true, enabled: true, state: 'ok', hint: '3456' }]);
    expect(gw.probe!.models.map(m => m.id)).toEqual(['coder-1', 'plain-1', 'chat-2']);
    // Nothing the window or the disk gets holds the key (without a secure store it lives in memory).
    expect(JSON.stringify(s.state())).not.toContain('sk-proxy-key-123456');
    expect(readFileSync(path.join(dir, 'gateways', 'gateways.json'), 'utf8')).not.toContain('sk-proxy-key-123456');
    expect(s.state().secrets).toBe('memory');
    // What an agent gets: the relay and its token, and only the models that can use tools.
    const l = s.launch(gw.id, 'claude');
    expect(l.base).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/g\//);
    expect(l.token).toMatch(/^dpg_/);
    expect(JSON.stringify(l)).not.toContain('sk-proxy-key-123456');
    expect(l.models.map(m => m.id)).toEqual(['coder-1', 'chat-2']);
    expect(l.helper).toBe('coder-1');
  });

  it('says which agent a gateway cannot serve, and keeps protocols the person chose', async () => {
    const root = await fakeGateway({ anthropic: false });
    const { s } = service();
    const gw = await s.add({ kind: 'litellm', url: root, billing: 'metered', authStyle: 'none' });
    expect(() => s.launch(gw.id, 'claude')).toThrow(/does not speak Anthropic Messages/);
    expect(s.launch(gw.id, 'codex').protocol).toBe('responses');
    s.update(gw.id, { protocols: ['anthropic'] });
    expect(s.launch(gw.id, 'claude').protocol).toBe('anthropic');
    await s.probe(gw.id);
    expect(s.get(gw.id)!.protocols).toEqual(['anthropic']);
    s.update(gw.id, { protocols: null });
    expect(s.get(gw.id)!.protocols).toEqual(['responses', 'chat']);
    s.update(gw.id, { enabledModels: ['chat-2', 'typed-only'], helperModel: 'chat-2', opencode: true });
    expect(s.launch(gw.id, 'codex').models.map(m => m.id)).toEqual(['chat-2', 'typed-only']);
    expect(s.launch(gw.id, 'codex').helper).toBe('chat-2');
    expect(s.forOpenCode().map(x => x.id)).toEqual([gw.id]);
  });

  it('a chat that runs on gets no model once every one is turned off', async () => {
    const { s } = service();
    const gw = await s.add({ kind: 'litellm', url: await fakeGateway(), billing: 'metered', authStyle: 'none' });
    const l = s.launch(gw.id, 'claude');
    const ask = async () => {
      const res = await fetch(`${l.base}/v1/messages`, { method: 'POST', headers: { authorization: `Bearer ${l.token}` }, body: JSON.stringify({ model: 'coder-1' }) });
      return res.text();
    };
    expect(await ask()).toContain('model is required');
    s.update(gw.id, { enabledModels: [] });
    expect(s.launch(gw.id, 'claude').models).toEqual([]);
    expect(await ask()).toContain('not enabled');
    s.update(gw.id, { enabledModels: null });
    expect(await ask()).toContain('model is required');
  });

  it('a key one protocol takes stays in use when another refuses it, and each agent is told of its own', async () => {
    const { s } = service();
    const gw = await s.add({ kind: 'custom', url: await fakeGateway({ only: '/v1/messages' }), billing: 'metered', key: 'sk-messages-only-1', keyAuthorized: true });
    expect(gw.protocols).toEqual(['anthropic']);
    expect(gw.probe!.protocols).toEqual({ anthropic: 'yes', responses: 'auth', chat: 'auth' });
    expect(gw.probe!.problem).toBeUndefined();
    expect(gw.keys[0].state).toBe('ok');
    const l = s.launch(gw.id, 'claude');
    const res = await fetch(`${l.base}/v1/messages`, { method: 'POST', headers: { authorization: `Bearer ${l.token}` }, body: JSON.stringify({ model: 'coder-1' }) });
    expect(await res.text()).toContain('model is required');
    expect(gatewayAuth(gw, 'claude')).toEqual({ auth: { loggedIn: true, method: GATEWAY_METHOD, plan: gw.name } });
    expect(gatewayAuth(gw, 'codex')).toMatchObject({ auth: { loggedIn: false }, problem: `${gw.name} refused the key for OpenAI Responses.` });
    // Refused wherever it was tried: the key itself is not good.
    const none = await s.add({ kind: 'custom', url: await fakeGateway({ only: '/none' }), billing: 'metered', key: 'sk-nothing-at-all-1', keyAuthorized: true });
    expect(none.keys[0].state).toBe('refused');
    expect(none.probe!.problem).toBe('The gateway refused the key.');
    expect(gatewayAuth(none, 'claude').auth.loggedIn).toBe(false);
  });

  it('keys: only confirmed ones, refused before use, kept apart by their last characters', async () => {
    const root = await fakeGateway();
    const { s } = service();
    const gw = await s.add({ kind: 'custom', url: root, billing: 'metered' });
    expect(() => s.addKey(gw.id, { secret: 'sk-aaaa-1111-2222', authorized: false })).toThrow(/Confirm/);
    const one = s.addKey(gw.id, { secret: 'sk-aaaa-1111-2222', label: 'Work', authorized: true });
    const two = s.addKey(gw.id, { secret: 'sk-bbbb-3333-4444', authorized: true });
    expect(two.keys.map(k => [k.label, k.hint])).toEqual([['Work', '2222'], ['Key 2', '4444']]);
    s.updateKey(gw.id, one.keys[0].id, { enabled: false });
    s.removeKey(gw.id, two.keys[1].id);
    expect(s.get(gw.id)!.keys.map(k => k.enabled)).toEqual([false]);
    expect(() => s.remove(gw.id, 1)).toThrow(/Remove the account that uses/);
    s.remove(gw.id, 0);
    expect(s.get(gw.id)).toBeUndefined();
  });

  it('Subscription Only lets automatic work run only on a subscription or local hardware', async () => {
    const root = await fakeGateway();
    const { s } = service(true);
    const metered = await s.add({ kind: 'openrouter', url: root, billing: 'metered', name: 'Router' });
    const unknown = await s.add({ kind: 'cliproxyapi', url: root, billing: 'unknown', name: 'Proxy' });
    const local = await s.add({ kind: 'ollama', url: root, billing: 'local', name: 'Home' });
    expect([metered, unknown, local].map(g => s.automaticAllowed(g.id))).toEqual([false, false, true]);
    expect(s.state().subscriptionOnly).toBe(true);
  });
});

describe('gateway accounts in the app', () => {
  function start() {
    const home = temp('dp-gw-home-');
    const app = new App({
      home,
      quiet: true,
      userHome: temp('dp-gw-user-'),
      providers: [
        (c) => new DemoProvider(c, { speed: 0 }),
        (c) => {
          const p = new DemoProvider(c, { speed: 0 });
          Object.assign(p, { id: 'claude', name: 'Claude Code' });
          return p as unknown as InstanceType<typeof DemoProvider>;
        },
      ],
    });
    registerServices(app, { userHome: temp('dp-gw-uh-') });
    cleanups.push(() => app.dispose());
    return { app, home };
  }

  it('makes an account of its own for a gateway, shows the gateway on it, and refuses what it cannot serve', async () => {
    const { app } = start();
    const root = await fakeGateway({ anthropic: false });
    const gw = await app.call('gateway.add', { kind: 'cliproxyapi', url: root, billing: 'subscription', authStyle: 'none' });
    await expect(app.call('account.addGateway', { provider: 'claude', gatewayId: gw.id })).rejects.toThrow(/does not speak Anthropic Messages/);
    await expect(app.call('account.addGateway', { provider: 'demo', gatewayId: gw.id })).rejects.toThrow(/Only Claude Code and Codex/);
    await app.call('gateway.update', { id: gw.id, patch: { protocols: ['anthropic', 'responses'] } });
    const { account } = await app.call('account.addGateway', { provider: 'claude', gatewayId: gw.id });
    expect(account).toMatchObject({ label: 'CLIProxyAPI', gateway: { id: gw.id, name: 'CLIProxyAPI', billing: 'subscription' } });
    expect(account.dir).toContain(path.join('accounts', 'claude'));
    expect(app.store.state.accounts.find(a => a.id === account.id)?.gatewayId).toBe(gw.id);
    // A second one is told apart; the gateway is not removed under it.
    const second = await app.call('account.addGateway', { provider: 'claude', gatewayId: gw.id });
    expect(second.account.label).toBe('CLIProxyAPI 2');
    await expect(app.call('gateway.remove', { id: gw.id })).rejects.toThrow(/Remove the 2 accounts/);
    // Gateway methods are the desktop's: none is on a paired browser's or phone's list.
    const { WEB_DESK } = await import('../server/services/web-desk');
    for (const m of ['gateway.state', 'gateway.add', 'gateway.addKey', 'account.addGateway'] as const) expect(WEB_DESK[m].allow).toBe(false);
  });

  it('Subscription Only: no title, no delegated task and no credits on a gateway billed per use', async () => {
    const { app } = start();
    const root = await fakeGateway();
    const gw = await app.call('gateway.add', { kind: 'openrouter', url: root, billing: 'metered', authStyle: 'none' });
    const { account } = await app.call('account.addGateway', { provider: 'claude', gatewayId: gw.id });
    const any = app as unknown as {
      automaticAllowed(p: string, a?: string): boolean;
      creditsAllowed(p: string, a: string): boolean;
      titleModel(o: { provider: string; accountId: string }): unknown;
      delegateProvider(p: string, a?: string): unknown;
    };
    await app.call('app.setSettings', { patch: { creditsAtLimit: { [`claude:${account.id}`]: true, 'claude:default': true } } });
    expect(any.automaticAllowed('claude', account.id)).toBe(true);
    expect(any.creditsAllowed('claude', 'default')).toBe(true);
    await app.call('app.setSettings', { patch: { subscriptionOnly: true } });
    expect(any.automaticAllowed('claude', account.id)).toBe(false);
    expect(any.automaticAllowed('claude', 'default')).toBe(true);
    // Credits are never spent at a limit, whatever the account's own setting says.
    expect(any.creditsAllowed('claude', 'default')).toBe(false);
    expect(any.titleModel({ provider: 'claude', accountId: account.id })).toBeUndefined();
    expect(() => any.delegateProvider('claude', account.id)).toThrow(/Subscription Only is on/);
    // The person can still say it is local or a subscription, and then it runs.
    await app.call('gateway.update', { id: gw.id, patch: { billing: 'subscription' } });
    expect(any.automaticAllowed('claude', account.id)).toBe(true);
  });

  it('a chat on a gateway account at a limit waits for the person, with continue-at-a-limit on', async () => {
    const { app, home } = start();
    await app.call('app.setSettings', { patch: { continueAtLimit: true } });
    const add = async (label: string, limits: 'cap' | 'light') => {
      const { account } = await app.call('account.add', { provider: 'demo', label });
      writeFileSync(path.join(account.dir!, 'demo-auth.json'), JSON.stringify({ email: `${label.toLowerCase()}@example.dev`, plan: 'Max', limits }));
      await app.call('auth.refresh', { provider: 'demo', accountId: account.id });
      await app.call('provider.limits', { provider: 'demo', accountId: account.id });
      return account;
    };
    const capped = await add('Studio', 'cap');
    const roomy = await add('Work', 'light');
    // The capped account stands for a gateway account (the Demo has none of its own).
    const gw = await gatewaysOf(app).add({ kind: 'custom', url: await fakeGateway(), billing: 'metered' });
    app.store.state.accounts.find(a => a.id === capped.id)!.gatewayId = gw.id;
    const snap = await app.call('session.create', { provider: 'demo', cwd: path.join(home, 'p'), accountId: capped.id });
    const rt = app.runtime(snap.session.id);
    await app.call('session.send', { sessionId: rt.id, text: 'hi' });
    const notices = (items: TimelineItem[]) => items.filter((i): i is NoticeItem => i.type === 'notice');
    await until(() => notices(rt.items).some(n => n.limit?.provider), 'limit notice');
    await new Promise(r => setTimeout(r, 400));
    const card = notices(rt.items).find(n => n.limit)!;
    expect(card.limit!.next).toBe(roomy.id);
    expect(card.limit!.moving).toBeFalsy();
    expect(card.limit!.continuedWith).toBeUndefined();
    expect(rt.meta.accountId).toBe(capped.id);
  });
});
