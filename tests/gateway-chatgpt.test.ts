/**
 * Sign in with ChatGPT (OpenAI's open-source flow) as a ChatGPT plan gateway, against a stand-in for
 * OpenAI's sign-in server and API: the authorize request, the callback, the code exchange, what is kept
 * and where, refresh and its rotation, a refused token renewed once, sign-out's revocation, and what Codex
 * is started with. Never OpenAI itself.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { GATEWAY_METHOD, protocolFor, readModels } from '@shared/gateway';
import { GatewayService } from '../server/services/gateway';
import { codexGatewayConfig, gatewayAuth } from '../server/providers/gateway-agent';
import type { SecretHost } from '../server/services/gateway/secrets';

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

const ISSUER = 'https://auth.openai.com';
const PLAN = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const jwt = (claims: Record<string, unknown>) => `${Buffer.from('{"alg":"RS256"}').toString('base64url')}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;

/** OpenAI's sign-in server and API, stood in for. */
async function fakeOpenAI(opts: { scope?: string } = {}) {
  const seen = { token: [] as Record<string, string>[], revoke: [] as Record<string, string>[], responses: [] as { auth?: string; originator?: string; body: Record<string, unknown> }[] };
  const state = { nonce: '', refused: new Set<string>(), dead: new Set<string>(), limited: false, n: 1 };
  const form = async (req: IncomingMessage) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString('utf8')));
  };
  const json = (res: ServerResponse, status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === '/.well-known/openid-configuration') return json(res, 200, { revocation_endpoint: `${base}/revoke` });
    if (url.pathname === '/token') {
      const f = await form(req);
      seen.token.push(f);
      if (f.grant_type === 'authorization_code') {
        if (f.code !== 'good') return json(res, 400, { error: 'invalid_grant' });
        return json(res, 200, { access_token: 'at1', refresh_token: 'rt1', id_token: jwt({ iss: ISSUER, aud: f.client_id, exp: Date.now() / 1000 + 3600, nonce: state.nonce, email: 'person@example.dev', sub: 'u1' }), expires_in: 3600, scope: opts.scope ?? PLAN, token_type: 'Bearer' });
      }
      if (state.dead.has(f.refresh_token)) return json(res, 400, { error: 'invalid_grant' });
      state.n++;
      return json(res, 200, { access_token: `at${state.n}`, refresh_token: `rt${state.n}`, expires_in: 3600, token_type: 'Bearer' });
    }
    if (url.pathname === '/revoke') {
      seen.revoke.push(await form(req));
      return res.writeHead(200).end();
    }
    if (url.pathname === '/v1/models') {
      if (req.headers.authorization !== 'Bearer at1' && !/^Bearer at\d+$/.test(req.headers.authorization ?? '')) return json(res, 401, {});
      return json(res, 200, { models: [
        { slug: 'gpt-6.1-sol', display_name: 'GPT-6.1 Sol', visibility: 'list', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }], context_window: 400000 },
        { slug: 'internal-x', display_name: 'Hidden', visibility: 'hide' },
      ] });
    }
    if (url.pathname === '/v1/responses') {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const auth = req.headers.authorization?.replace('Bearer ', '');
      seen.responses.push({ auth, originator: req.headers.originator as string | undefined, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
      if (auth && state.refused.has(auth)) return json(res, 401, { error: { code: 'subscription_sharing_invalid_user' } });
      if (state.limited) return json(res, 429, { error: { code: 'subscription_sharing_usage_limit_exceeded' } });
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      return res.end('event: response.completed\ndata: {"type":"response.completed","response":{"model":"gpt-6.1-sol"}}\n\n');
    }
    res.writeHead(404).end();
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  cleanups.push(() => new Promise<void>(r => { server.closeAllConnections?.(); server.close(() => r()); }));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, seen, state, endpoints: { issuer: ISSUER, authorize: `${base}/authorize`, token: `${base}/token`, config: `${base}/.well-known/openid-configuration`, api: base, port: 0 } };
}

function service(endpoints: Record<string, unknown>, secretHost?: SecretHost) {
  const dir = mkdtempSync(path.join(tmpdir(), 'dp-chatgpt-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const toasts: string[] = [];
  const heard: string[] = [];
  const s: GatewayService = new GatewayService(dir, { emit: () => {}, signInChanged: id => heard.push(gatewayAuth(s.link(id).info()).auth.loggedIn ? 'in' : 'out'), toast: (_l, t) => toasts.push(t), subscriptionOnly: () => true, log: () => {}, chatgptEndpoints: endpoints, secretHost });
  cleanups.push(() => s.dispose());
  return { s, dir, toasts, heard };
}

/** What the person's browser does: OpenAI sends it back to the loopback address with a code. */
async function finishInBrowser(authorizeUrl: string, fake: Awaited<ReturnType<typeof fakeOpenAI>>, answer: Record<string, string> = { code: 'good', client_id: 'oaiapp_test' }) {
  const q = new URL(authorizeUrl).searchParams;
  fake.state.nonce = q.get('nonce')!;
  const back = new URL(q.get('redirect_uri')!);
  for (const [k, v] of Object.entries({ state: q.get('state')!, ...answer })) back.searchParams.set(k, v);
  const res = await fetch(back);
  return res.text();
}

async function until(pred: () => boolean, what: string, ms = 3000) {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error(`Timed out waiting for ${what}`);
    await new Promise(r => setTimeout(r, 5));
  }
}

describe('Sign in with ChatGPT', () => {
  it('registers with the open-source flow, keeps the tokens out of every file, and lists the plan\'s models', async () => {
    const fake = await fakeOpenAI();
    const host: SecretHost = { available: () => true, encrypt: p => Buffer.from([...p].reverse().join('')).toString('base64'), decrypt: c => [...Buffer.from(c, 'base64').toString()].reverse().join('') };
    const { s, dir } = service(fake.endpoints, host);
    const { gateway, url } = await s.signInChatGpt(undefined);
    expect(gateway).toMatchObject({ name: 'ChatGPT plan', kind: 'chatgpt', source: { kind: 'chatgpt' }, billing: 'subscription', protocols: ['responses'], chatgpt: { state: 'signing-in' } });
    const q = new URL(url).searchParams;
    expect(url.startsWith(`${fake.base}/authorize?`)).toBe(true);
    expect(Object.fromEntries(['client_id', 'agent_name_hint', 'response_type', 'scope', 'resource', 'code_challenge_method'].map(k => [k, q.get(k)]))).toEqual({
      client_id: 'dynamic_agent_client', agent_name_hint: 'devpilot', response_type: 'code', scope: PLAN, resource: 'https://api.openai.com/v1', code_challenge_method: 'S256',
    });
    expect(q.get('ext_agent_host_id')).toMatch(/^urn:uuid:[0-9a-f-]{36}$/);
    expect(q.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/);
    expect(q.get('state')).toBeTruthy();
    expect(q.get('nonce')).toBeTruthy();
    expect(await finishInBrowser(url, fake)).toContain('Signed in to ChatGPT');
    await until(() => s.state().gateways[0].chatgpt?.state === 'in' && !!s.state().gateways[0].probe, 'signed in and read');
    // The exchange: the issued client id, the verifier that matches the challenge, the same redirect.
    const ex = fake.seen.token[0];
    expect(ex).toMatchObject({ grant_type: 'authorization_code', client_id: 'oaiapp_test', code: 'good', redirect_uri: q.get('redirect_uri'), resource: 'https://api.openai.com/v1' });
    expect(createHash('sha256').update(ex.code_verifier).digest('base64url')).toBe(q.get('code_challenge'));
    const gw = s.state().gateways[0];
    expect(gw.chatgpt).toMatchObject({ state: 'in', email: 'person@example.dev' });
    expect(gw.probe!.models).toEqual([{ id: 'gpt-6.1-sol', name: 'GPT-6.1 Sol', kind: 'chat', reasoning: true, context: 400000 }]);
    expect(gatewayAuth(gw)).toEqual({ auth: { loggedIn: true, method: GATEWAY_METHOD, plan: 'ChatGPT plan', email: 'person@example.dev', usageAt: 'https://chatgpt.com/settings/usage' } });
    // No token in what the window gets, in the list, or in plain text anywhere.
    expect(JSON.stringify(s.state())).not.toMatch(/at1|rt1|oaiapp_test/);
    expect(readFileSync(path.join(dir, 'gateways', 'gateways.json'), 'utf8')).not.toMatch(/at1|rt1/);
    expect(readFileSync(path.join(dir, 'gateways', 'keys.json'), 'utf8')).not.toMatch(/"at1"|rt1|access_token/);
    expect(JSON.parse(readFileSync(path.join(dir, 'gateways', 'chatgpt.json'), 'utf8'))).toEqual({ hostId: q.get('ext_agent_host_id'), clients: { [gw.id]: 'oaiapp_test' } });
    // Signing in again: the issued client id and the account, no registration hint.
    const again = new URL((await s.signInChatGpt(gw.id)).url).searchParams;
    expect([again.get('client_id'), again.get('login_hint'), again.get('agent_name_hint'), again.get('ext_agent_host_id')]).toEqual(['oaiapp_test', 'person@example.dev', null, q.get('ext_agent_host_id')]);
    s.chatgpt.cancel(gw.id);
  });

  it('a declined sign-in, an answer for another request, or no plan usage granted leaves it unusable, in words', async () => {
    const fake = await fakeOpenAI({ scope: 'openid profile email offline_access' });
    const { s } = service(fake.endpoints);
    const first = await s.signInChatGpt(undefined);
    expect(await finishInBrowser(first.url, fake, { error: 'access_denied' })).toContain('not signed in');
    expect(s.state().gateways[0].chatgpt).toMatchObject({ state: 'out', problem: 'The sign-in was declined.' });
    const second = await s.signInChatGpt(first.gateway.id);
    const forged = new URL(new URL(second.url).searchParams.get('redirect_uri')!);
    forged.searchParams.set('state', 'not-it');
    forged.searchParams.set('code', 'good');
    expect(await (await fetch(forged)).text()).toContain('did not belong to this sign-in');
    expect(fake.seen.token).toHaveLength(0);
    await finishInBrowser(second.url, fake);
    await until(() => s.state().gateways[0].chatgpt?.state === 'in', 'signed in');
    const gw = s.state().gateways[0];
    expect(gw.chatgpt!.noPlan).toBe(true);
    expect(gatewayAuth(gw).auth.loggedIn).toBe(false);
    expect(gatewayAuth(gw).problem).toMatch(/did not allow plan usage/);
  });

  it('Codex runs on it through the relay: the plan\'s token on each request, store off, its own client name', async () => {
    const fake = await fakeOpenAI();
    const { s } = service(fake.endpoints);
    const { gateway, url } = await s.signInChatGpt(undefined);
    await finishInBrowser(url, fake);
    await until(() => !!s.get(gateway.id)?.probe?.models.length, 'models');
    expect(protocolFor(s.get(gateway.id)!, 'claude')).toBeUndefined();
    expect(protocolFor(s.get(gateway.id)!, 'opencode')).toBeUndefined();
    expect(() => s.launch(gateway.id, 'claude')).toThrow(/does not speak Anthropic Messages/);
    const launch = s.launch(gateway.id, 'codex');
    expect(launch).toMatchObject({ protocol: 'responses', client: 'devpilot', models: [{ id: 'gpt-6.1-sol' }] });
    expect(codexGatewayConfig(launch).config).toContain('model_providers.devpilot_gateway.supports_websockets=false');
    expect(JSON.stringify(launch)).not.toContain('at1');
    const res = await fetch(`${launch.base}/v1/responses`, { method: 'POST', headers: { authorization: `Bearer ${launch.token}`, 'content-type': 'application/json', originator: 'devpilot' }, body: JSON.stringify({ model: 'gpt-6.1-sol', stream: true, store: true, input: [] }) });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('response.completed');
    expect(fake.seen.responses[0]).toEqual({ auth: 'at1', originator: 'devpilot', body: { model: 'gpt-6.1-sol', stream: true, store: false, input: [] } });
    // A model the plan does not list is refused before it leaves.
    const other = await fetch(`${launch.base}/v1/responses`, { method: 'POST', headers: { authorization: `Bearer ${launch.token}` }, body: JSON.stringify({ model: 'internal-x', input: [] }) });
    expect(other.status).toBe(400);
    // With every model turned off, not even one it lists.
    s.update(gateway.id, { enabledModels: [] });
    const off = await fetch(`${launch.base}/v1/responses`, { method: 'POST', headers: { authorization: `Bearer ${launch.token}` }, body: JSON.stringify({ model: 'gpt-6.1-sol', input: [] }) });
    expect(off.status).toBe(400);
    expect(fake.seen.responses).toHaveLength(1);
  });

  it('refreshes before the end, one refresh at a time, takes the rotated token, and renews once when OpenAI refuses one', async () => {
    const fake = await fakeOpenAI();
    const { s, heard } = service(fake.endpoints);
    const { gateway, url } = await s.signInChatGpt(undefined);
    await finishInBrowser(url, fake);
    await until(() => s.state().gateways[0].chatgpt?.state === 'in', 'signed in');
    // OpenAI refuses the first token: the relay gets a new one and sends the same request once more.
    fake.state.refused.add('at1');
    const launch = s.launch(gateway.id, 'codex');
    const res = await fetch(`${launch.base}/v1/responses`, { method: 'POST', headers: { authorization: `Bearer ${launch.token}` }, body: JSON.stringify({ model: 'gpt-6.1-sol', stream: true, input: [] }) });
    expect(res.status).toBe(200);
    expect(fake.seen.responses.map(r => r.auth)).toEqual(['at1', 'at2']);
    expect(fake.seen.token.at(-1)).toEqual({ grant_type: 'refresh_token', client_id: 'oaiapp_test', refresh_token: 'rt1', resource: 'https://api.openai.com/v1' });
    // Two callers at once: one refresh, and the rotated refresh token is the one used next.
    const [a, b] = await Promise.all([s.chatgpt.token(gateway.id, true), s.chatgpt.token(gateway.id, true)]);
    expect([a, b]).toEqual(['at3', 'at3']);
    expect(fake.seen.token.filter(f => f.grant_type === 'refresh_token').map(f => f.refresh_token)).toEqual(['rt1', 'rt2']);
    // A refresh token OpenAI no longer takes ends the sign-in; the registration stays.
    fake.state.dead.add('rt3');
    expect(await s.chatgpt.token(gateway.id, true)).toBeUndefined();
    expect(s.state().gateways[0].chatgpt).toMatchObject({ state: 'out', problem: 'ChatGPT ended this sign-in. Sign in with ChatGPT again.' });
    // The accounts on it heard of the sign-in and of its end, and of no refresh in between.
    expect(heard).toEqual(['in', 'out']);
    expect(new URL((await s.signInChatGpt(gateway.id)).url).searchParams.get('client_id')).toBe('oaiapp_test');
    s.chatgpt.cancel(gateway.id);
    const out = await fetch(`${launch.base}/v1/responses`, { method: 'POST', headers: { authorization: `Bearer ${launch.token}` }, body: JSON.stringify({ model: 'gpt-6.1-sol', input: [] }) });
    expect(out.status).toBe(401);
    expect(await out.text()).toContain('signed out');
  });

  it('signing out revokes the refresh token at OpenAI; removing the gateway forgets its registration', async () => {
    const fake = await fakeOpenAI();
    const { s, dir } = service(fake.endpoints);
    const { gateway, url } = await s.signInChatGpt(undefined);
    await finishInBrowser(url, fake);
    await until(() => s.state().gateways[0].chatgpt?.state === 'in', 'signed in');
    expect(s.welcomeChatGpt(gateway.id).chatgpt).toMatchObject({ state: 'in', welcomed: true });
    await s.chatgpt.signOut(gateway.id);
    expect(fake.seen.revoke).toEqual([{ token: 'rt1', token_type_hint: 'refresh_token', client_id: 'oaiapp_test' }]);
    expect(s.state().gateways[0].chatgpt).toMatchObject({ state: 'out', welcomed: true });
    expect(() => s.update(gateway.id, { url: 'https://elsewhere.example' })).toThrow(/always OpenAI/);
    s.remove(gateway.id, 0);
    await until(() => !JSON.parse(readFileSync(path.join(dir, 'gateways', 'chatgpt.json'), 'utf8')).clients[gateway.id], 'registration forgotten');
  });

  it('says a usage limit once, and passes OpenAI\'s own answer on unchanged', async () => {
    const fake = await fakeOpenAI();
    const { s, toasts } = service(fake.endpoints);
    const { gateway, url } = await s.signInChatGpt(undefined);
    await finishInBrowser(url, fake);
    await until(() => !!s.get(gateway.id)?.probe?.models.length, 'models');
    fake.state.limited = true;
    const launch = s.launch(gateway.id, 'codex');
    const ask = () => fetch(`${launch.base}/v1/responses`, { method: 'POST', headers: { authorization: `Bearer ${launch.token}` }, body: JSON.stringify({ model: 'gpt-6.1-sol', input: [] }) });
    for (let i = 0; i < 2; i++) {
      const res = await ask();
      expect(res.status).toBe(429);
      expect(await res.json()).toEqual({ error: { code: 'subscription_sharing_usage_limit_exceeded' } });
    }
    expect(toasts).toEqual(['ChatGPT plan reached a usage limit. See or change it at chatgpt.com/settings/usage.']);
    // No other source is tried: only the plan's own token was ever sent.
    expect(new Set(fake.seen.responses.map(r => r.auth))).toEqual(new Set(['at1']));
  });

  it('a sign-in kept in the secure store is there after a restart, once the store is', async () => {
    const fake = await fakeOpenAI();
    const host: SecretHost = { available: () => true, encrypt: p => Buffer.from(p).toString('base64'), decrypt: c => Buffer.from(c, 'base64').toString() };
    const { s, dir } = service(fake.endpoints, host);
    const { gateway, url } = await s.signInChatGpt(undefined);
    await finishInBrowser(url, fake);
    await until(() => !!s.get(gateway.id)?.probe?.models.length, 'models');
    await s.dispose();
    const heard: string[] = [];
    // As the desktop starts: the bridge first, the shell's store a moment later.
    const again = new GatewayService(dir, { emit: () => {}, signInChanged: id => heard.push(again.link(id).info()!.chatgpt!.state), subscriptionOnly: () => false, log: () => {}, chatgptEndpoints: fake.endpoints });
    cleanups.push(() => again.dispose());
    expect(again.state().gateways[0].chatgpt?.state).toBe('out');
    again.setSecretHost(host);
    expect(heard).toEqual(['in']);
    expect(again.state().gateways[0].chatgpt).toMatchObject({ state: 'in', email: 'person@example.dev' });
  });

  it('reads the plan catalog\'s shape: slugs, display names, only what it lists', () => {
    expect(readModels({ models: [{ slug: 'a', display_name: 'A', visibility: 'list' }, { slug: 'b', visibility: 'hide' }, { slug: 'c' }] }).map(m => m.id)).toEqual(['a', 'c']);
  });
});
