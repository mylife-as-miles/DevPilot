/**
 * The gateway relay (`server/services/gateway/relay.ts`), the probe (`probe.ts`) and the key store
 * (`secrets.ts`), against fake gateways on 127.0.0.1: what reaches the gateway (its own key, never the
 * relay token), what is refused before it does, how keys take turns and rest, that another model served
 * is told, and that a probe spends nothing and reads what CLIProxyAPI, LM Studio and Ollama answer.
 */
import { createServer, request, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { GatewayRelay, sameModel, servedModel, type RelayOptions, type RelayRoute, type RelayTarget } from '../server/services/gateway/relay';
import type { GatewayAuthStyle } from '../shared/gateway';
import { classifyAnswer, probeGateway } from '../server/services/gateway/probe';
import { GatewaySecrets, type SecretHost } from '../server/services/gateway/secrets';

const closers: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
});

interface Seen {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: string;
}

async function fakeGateway(handler: (seen: Seen, res: ServerResponse) => void): Promise<{ root: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const s = { method: req.method ?? '', url: req.url ?? '', headers: req.headers, body: Buffer.concat(chunks).toString('utf8') };
      seen.push(s);
      handler(s, res);
    });
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  closers.push(() => new Promise<void>(r => server.close(() => r())));
  return { root: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen };
}

/** A port nothing listens on (one just let go). */
async function freePort(): Promise<number> {
  const s = createServer();
  await new Promise<void>(r => s.listen(0, '127.0.0.1', r));
  const port = (s.address() as AddressInfo).port;
  await new Promise<void>(r => s.close(() => r()));
  return port;
}

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

function call(url: string, opts: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<{ status: number; body: string; headers: IncomingMessage['headers'] }> {
  return new Promise((resolve, reject) => {
    const r = request(url, { method: opts.method ?? 'POST', headers: { 'content-type': 'application/json', ...opts.headers } }, res => {
      const chunks: Buffer[] = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8'), headers: res.headers }));
    });
    r.on('error', reject);
    r.end(opts.body);
  });
}

async function relayFor(target: RelayTarget | (() => RelayTarget), opts: Partial<RelayOptions> = {}) {
  const relay = new GatewayRelay({ ...opts, resolve: id => (id === 'gw1' ? (typeof target === 'function' ? target() : target) : undefined) });
  await relay.start();
  closers.push(() => relay.close());
  return { relay, base: relay.base('gw1'), token: relay.token('gw1') };
}

/** A key each at one server (or none at all). */
const routes = (root: string, keys: Record<string, string>, authStyle: GatewayAuthStyle = 'bearer', server = 'gw'): RelayRoute[] =>
  Object.entries(keys).map(([keyId, secret]) => ({ id: `${server}/${keyId}`, server, root, authStyle, keyId, secret }));

function target(root: string, more: Partial<RelayTarget> = {}): RelayTarget & { uses: (string | number | undefined)[][]; told: [string, string][]; moves: [string, string][] } {
  const uses: (string | number | undefined)[][] = [];
  const told: [string, string][] = [];
  const moves: [string, string][] = [];
  return {
    routes: () => routes(root, { a: 'sk-real-key-aaaa' }),
    models: () => undefined,
    used: (route, outcome) => void uses.push(outcome === 'ok' ? [route.keyId, 'ok'] : outcome.kind === 'limit' ? [route.keyId, 'limit', outcome.ms] : [route.keyId, outcome.kind]),
    moved: (from, to) => void moves.push([from.id, to.id]),
    served: (asked, served) => void told.push([asked, served]),
    ...more,
    uses,
    told,
    moves,
  };
}

describe('the relay', () => {
  it('passes the request on with the gateway key in place of the relay token', async () => {
    const gw = await fakeGateway((_s, res) => json(res, 200, { id: 'msg_1', model: 'claude-x', content: [] }));
    const t = target(gw.root);
    const { base, token } = await relayFor(t);
    const r = await call(`${base}/v1/messages`, { headers: { authorization: `Bearer ${token}`, 'anthropic-version': '2023-06-01', 'x-custom': '1' }, body: JSON.stringify({ model: 'claude-x', messages: [] }) });
    expect(r.status).toBe(200);
    expect(gw.seen).toHaveLength(1);
    const s = gw.seen[0];
    expect(s.url).toBe('/v1/messages');
    expect(s.headers.authorization).toBe('Bearer sk-real-key-aaaa');
    expect(JSON.stringify(s.headers)).not.toContain(token);
    expect(s.headers['anthropic-version']).toBe('2023-06-01');
    expect(s.headers['x-custom']).toBe('1');
    expect(s.headers.origin).toBeUndefined();
    expect(JSON.parse(s.body).model).toBe('claude-x');
    expect(t.uses).toEqual([['a', 'ok']]);
  });

  it('takes the token as x-api-key too, and sends the key the way the gateway reads it', async () => {
    const gw = await fakeGateway((_s, res) => json(res, 200, { model: 'm' }));
    const { base, token } = await relayFor(target(gw.root, { routes: () => routes(gw.root, { a: 'sk-real-key-aaaa' }, 'x-api-key') }));
    const r = await call(`${base}/v1/chat/completions`, { headers: { 'x-api-key': token }, body: JSON.stringify({ model: 'm' }) });
    expect(r.status).toBe(200);
    expect(gw.seen[0].headers['x-api-key']).toBe('sk-real-key-aaaa');
    expect(gw.seen[0].headers.authorization).toBeUndefined();
  });

  it('refuses a wrong token, a browser, another path and a model that is not enabled, before the gateway hears of it', async () => {
    const gw = await fakeGateway((_s, res) => json(res, 200, {}));
    const { base, token, relay } = await relayFor(target(gw.root, { models: () => new Set(['allowed']) }));
    expect((await call(`${base}/v1/messages`, { headers: { authorization: 'Bearer nope' }, body: '{}' })).status).toBe(401);
    expect((await call(`${base}/v1/messages`, { body: '{}' })).status).toBe(401);
    expect((await call(`${base}/v1/messages`, { headers: { authorization: `Bearer ${token}`, origin: 'https://evil.example' }, body: '{}' })).status).toBe(403);
    expect((await call(`${base}/v0/management/config`, { headers: { authorization: `Bearer ${token}` }, body: '{}' })).status).toBe(404);
    expect((await call(`${base}/v1/messages`, { method: 'GET', headers: { authorization: `Bearer ${token}` } })).status).toBe(405);
    const refused = await call(`${base}/v1/messages`, { headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ model: 'other' }) });
    expect(refused.status).toBe(400);
    expect(JSON.parse(refused.body).error.message).toContain('not enabled');
    expect((await call(`${base}/v1/messages`, { headers: { authorization: `Bearer ${token}` }, body: 'not json' })).status).toBe(400);
    // Another host header (a page that renamed itself to 127.0.0.1) is refused.
    const port = relay.boundPort;
    expect((await call(`http://127.0.0.1:${port}/g/gw1/v1/messages`, { headers: { authorization: `Bearer ${token}`, host: 'evil.example' }, body: '{}' })).status).toBe(403);
    // A gateway it does not know.
    expect((await call(`http://127.0.0.1:${port}/g/other/v1/messages`, { headers: { authorization: `Bearer ${token}` }, body: '{}' })).status).toBe(401);
    expect(gw.seen).toHaveLength(0);
    // A forgotten gateway's token stops working.
    relay.forget('gw1');
    expect((await call(`${base}/v1/messages`, { headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ model: 'allowed' }) })).status).toBe(401);
  });

  it('tries the next key when one is refused or rests, before anything reaches the agent', async () => {
    const gw = await fakeGateway((s, res) => {
      const key = s.headers.authorization;
      if (key === 'Bearer one') return res.writeHead(429, { 'retry-after': '30' }).end('slow down');
      if (key === 'Bearer two') return res.writeHead(401).end('no');
      json(res, 200, { model: 'm', ok: true });
    });
    const t = target(gw.root, { routes: () => routes(gw.root, { k1: 'one', k2: 'two', k3: 'three' }) });
    const { base, token } = await relayFor(t);
    const r = await call(`${base}/v1/responses`, { headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ model: 'm' }) });
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body).ok).toBe(true);
    expect(gw.seen.map(s => s.headers.authorization)).toEqual(['Bearer one', 'Bearer two', 'Bearer three']);
    expect(t.uses).toEqual([['k1', 'limit', 30_000], ['k2', 'refused'], ['k3', 'ok']]);
    // Every attempt carried the same request.
    expect(new Set(gw.seen.map(s => s.body)).size).toBe(1);
  });

  it('gives the last answer as it is when every key is refused, and says so when there is no key at all', async () => {
    const gw = await fakeGateway((_s, res) => res.writeHead(429).end(JSON.stringify({ error: { message: 'quota' } })));
    const t = target(gw.root);
    const { base, token } = await relayFor(t);
    const r = await call(`${base}/v1/responses`, { headers: { authorization: `Bearer ${token}` }, body: '{"model":"m"}' });
    expect(r.status).toBe(429);
    expect(r.body).toContain('quota');
    t.routes = () => [];
    const none = await call(`${base}/v1/responses`, { headers: { authorization: `Bearer ${token}` }, body: '{"model":"m"}' });
    expect(none.status).toBe(401);
    expect(JSON.parse(none.body).error.message).toContain('no key');
  });

  it('sends no key to a gateway that takes none', async () => {
    const gw = await fakeGateway((_s, res) => json(res, 200, { model: 'qwen3' }));
    const { base, token } = await relayFor(target(gw.root, { routes: () => [{ id: 'gw', server: 'gw', root: gw.root, authStyle: 'none' }] }));
    expect((await call(`${base}/v1/chat/completions`, { headers: { authorization: `Bearer ${token}` }, body: '{"model":"qwen3"}' })).status).toBe(200);
    expect(gw.seen[0].headers.authorization).toBeUndefined();
  });

  it('streams an answer through, and tells once when the gateway served another model', async () => {
    const gw = await fakeGateway((_s, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('event: message_start\ndata: {"type":"message_start","message":{"model":"cheaper-model","id":"m1"}}\n\n');
      setTimeout(() => { res.write('data: {"type":"content_block_delta"}\n\n'); res.end(); }, 20);
    });
    const t = target(gw.root);
    const { base, token } = await relayFor(t);
    const r = await call(`${base}/v1/messages`, { headers: { authorization: `Bearer ${token}` }, body: '{"model":"asked-model","stream":true}' });
    expect(r.headers['content-type']).toBe('text/event-stream');
    expect(r.body).toContain('cheaper-model');
    expect(r.body).toContain('content_block_delta');
    await call(`${base}/v1/messages`, { headers: { authorization: `Bearer ${token}` }, body: '{"model":"asked-model","stream":true}' });
    expect(t.told).toEqual([['asked-model', 'cheaper-model']]);
  });

  it('says in words when the gateway cannot be reached', async () => {
    const t = target(`http://127.0.0.1:${await freePort()}`);
    const { base, token } = await relayFor(t);
    const r = await call(`${base}/v1/messages`, { headers: { authorization: `Bearer ${token}` }, body: '{"model":"m"}' });
    expect(r.status).toBe(502);
    expect(JSON.parse(r.body).error.message).toMatch(/could not reach the gateway/);
  });

  it('knows a snapshot of the asked model from another model', () => {
    expect(sameModel('gpt-x', 'gpt-x-2026-05-01')).toBe(true);
    expect(sameModel('claude-y', 'claude-y-20260101')).toBe(true);
    expect(sameModel('vendor/coder', 'coder')).toBe(true);
    expect(sameModel('m', 'm-latest')).toBe(true);
    expect(sameModel('gpt-x', 'gpt-x-mini')).toBe(false);
    expect(sameModel('opus', 'haiku')).toBe(false);
    expect(servedModel('{"id":"1","model":"abc"}')).toBe('abc');
    expect(servedModel('{"id":"1"}')).toBeUndefined();
  });
});

describe('the probe', () => {
  it('reads CLIProxyAPI: the protocols it has, its models, and spends nothing', async () => {
    const gw = await fakeGateway((s, res) => {
      if (s.method === 'GET' && s.url === '/v1/models') return json(res, 200, { object: 'list', data: [{ id: 'gemini-4-argon', object: 'model', owned_by: 'google' }, { id: 'claude-opus-5-5', object: 'model' }] });
      if (s.url === '/v1/messages' || s.url === '/v1/responses') return json(res, 400, { error: { message: 'model is required' } });
      if (s.url === '/v1/chat/completions') return json(res, 400, { error: 'messages is required' });
      res.writeHead(404).end('404 page not found');
    });
    const p = await probeGateway({ root: gw.root, kind: 'cliproxyapi', authStyle: 'bearer', key: 'k' });
    expect(p.reached).toBe(true);
    expect(p.protocols).toEqual({ anthropic: 'yes', responses: 'yes', chat: 'yes' });
    expect(p.models.map(m => m.id)).toEqual(['gemini-4-argon', 'claude-opus-5-5']);
    expect(p.problem).toBeUndefined();
    // Every request it made names no model and no message: nothing could run.
    for (const s of gw.seen.filter(x => x.method === 'POST')) expect(s.body).toBe('{}');
    expect(gw.seen.every(s => s.headers.authorization === 'Bearer k')).toBe(true);
  });

  it("reads LM Studio's catch-all answer as no such endpoint, and its own listing for capabilities", async () => {
    const gw = await fakeGateway((s, res) => {
      if (s.url === '/v1/models') return json(res, 200, { data: [{ id: 'qwen-coder' }, { id: 'nomic-embed' }] });
      if (s.url === '/api/v0/models') return json(res, 200, { data: [{ id: 'qwen-coder', type: 'llm', max_context_length: 32768, capabilities: ['tool_use'] }, { id: 'nomic-embed', type: 'embeddings' }] });
      if (s.url === '/v1/chat/completions' || s.url === '/v1/responses') return json(res, 400, { error: "'messages' field is required" });
      json(res, 200, { error: 'Unexpected endpoint or method. (POST /v1/messages)' });
    });
    const p = await probeGateway({ root: gw.root, kind: 'lmstudio', authStyle: 'none' });
    expect(p.protocols).toEqual({ anthropic: 'no', responses: 'yes', chat: 'yes' });
    expect(p.models).toEqual([{ id: 'qwen-coder', kind: 'chat', tools: true, context: 32768 }, { id: 'nomic-embed', kind: 'embedding' }]);
  });

  it("asks Ollama what each model can do", async () => {
    const gw = await fakeGateway((s, res) => {
      if (s.url === '/v1/models') return json(res, 200, { object: 'list', data: [{ id: 'qwen3:8b' }, { id: 'gemma:2b' }] });
      if (s.url === '/api/show') {
        const model = JSON.parse(s.body).model;
        return json(res, 200, model === 'qwen3:8b'
          ? { capabilities: ['completion', 'tools', 'thinking'], model_info: { 'qwen3.context_length': 40960 } }
          : { capabilities: ['completion'] });
      }
      if (s.url === '/v1/chat/completions' || s.url === '/v1/responses' || s.url === '/v1/messages') return json(res, 400, { error: { message: 'model is required' } });
      res.writeHead(404).end('404 page not found');
    });
    const p = await probeGateway({ root: gw.root, kind: 'ollama', authStyle: 'none' });
    expect(p.models).toEqual([
      { id: 'qwen3:8b', kind: 'chat', tools: true, vision: false, reasoning: true, context: 40960 },
      { id: 'gemma:2b', kind: 'chat', tools: false, vision: false },
    ]);
  });

  it('says when the key is refused, when nothing answers, and when nothing it speaks is there', async () => {
    const refusing = await fakeGateway((_s, res) => json(res, 401, { error: 'invalid api key' }));
    expect((await probeGateway({ root: refusing.root, kind: 'litellm', authStyle: 'bearer', key: 'bad' })).problem).toBe('The gateway refused the key.');
    expect((await probeGateway({ root: refusing.root, kind: 'litellm', authStyle: 'bearer' })).problem).toBe('The gateway asks for a key.');
    const nothing = await probeGateway({ root: `http://127.0.0.1:${await freePort()}`, kind: 'custom', authStyle: 'none', timeoutMs: 2000 });
    expect(nothing.reached).toBe(false);
    expect(nothing.problem).toBe('Devpilot could not reach the gateway: nothing answers at that address.');
    const other = await fakeGateway((_s, res) => res.writeHead(404).end('not here'));
    expect((await probeGateway({ root: other.root, kind: 'custom', authStyle: 'none' })).problem).toMatch(/speaks none of the protocols/);
  });

  it('reads an empty request\'s answer', () => {
    expect(classifyAnswer(400, '{"error":"model is required"}')).toBe('yes');
    expect(classifyAnswer(422, '')).toBe('yes');
    expect(classifyAnswer(404, '')).toBe('no');
    expect(classifyAnswer(405, '')).toBe('no');
    expect(classifyAnswer(200, '{"error":"Unexpected endpoint or method."}')).toBe('no');
    expect(classifyAnswer(401, '')).toBe('auth');
    expect(classifyAnswer(500, 'missing field messages')).toBe('yes');
    expect(classifyAnswer(502, 'bad gateway')).toBe('unknown');
  });
});

describe('keys', () => {
  const temp = () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'dp-gw-keys-'));
    closers.push(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
  };
  /** A stand-in for the system's store: reversible, and marked, so a plain key on disk would show. */
  const host = (available = true): SecretHost => ({
    available: () => available,
    encrypt: plain => `ENC:${Buffer.from(plain).toString('base64').split('').reverse().join('')}`,
    decrypt: cipher => Buffer.from(cipher.slice(4).split('').reverse().join(''), 'base64').toString(),
  });

  it('writes only ciphertext with the system store, and reads the key back in a new run', () => {
    const dir = temp();
    const a = new GatewaySecrets(dir, host());
    a.put('k1', '  sk-live-secret-1234  ');
    const file = path.join(dir, 'gateways', 'keys.json');
    const text = readFileSync(file, 'utf8');
    expect(text).not.toContain('sk-live-secret-1234');
    expect(text).toContain('ENC:');
    expect(a.kind()).toBe('os');
    const b = new GatewaySecrets(dir, host());
    expect(b.get('k1')).toBe('sk-live-secret-1234');
    b.remove('k1');
    expect(new GatewaySecrets(dir, host()).get('k1')).toBeUndefined();
  });

  it('keeps a key in memory only, and writes nothing, without a secure store', () => {
    const dir = temp();
    const s = new GatewaySecrets(dir, host(false));
    s.put('k1', 'sk-memory-only-5678');
    expect(s.kind()).toBe('memory');
    expect(s.get('k1')).toBe('sk-memory-only-5678');
    expect(existsSync(path.join(dir, 'gateways', 'keys.json'))).toBe(false);
    expect(new GatewaySecrets(dir).get('k1')).toBeUndefined();
  });

  it('forgets keys nothing names any more', () => {
    const dir = temp();
    const s = new GatewaySecrets(dir, host());
    s.put('keep', 'a-secret-to-keep');
    s.put('gone', 'a-secret-to-drop');
    s.prune(new Set(['keep']));
    const again = new GatewaySecrets(dir, host());
    expect(again.get('keep')).toBe('a-secret-to-keep');
    expect(again.get('gone')).toBeUndefined();
  });
});
