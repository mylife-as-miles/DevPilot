/**
 * The gateway balancer (`server/services/gateway/balancer.ts`): where a conversation goes and that it stays
 * there, what the providers' headers and refusals say, servers that fail and come back; the relay that
 * uses it against fake gateways (what goes on elsewhere, what is never sent twice, what the agent is
 * told when every key waits); groups of gateways in the service; and a simulated day of agents, the old
 * way of taking turns beside this one.
 */
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Balancer, HOME_MS, ORDER_HOME_MS, conversationOf, judge, judgeEvent, readLimits, readReset, readWait, tokensOf, type Ask, type Route } from '../server/services/gateway/balancer';
import { GatewayRelay, type RelayOptions, type RelayRoute, type RelayTarget } from '../server/services/gateway/relay';
import { GatewayService } from '../server/services/gateway';
import type { GatewayInfo, GatewayKeyInfo, GatewayLoad } from '../shared/gateway';
import { canGroup, keyWords, loadWords, moveUp, nextRestEnd } from '../src/features/gateways/load';
import { simulate } from './gateway-balancer-sim';

const closers: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
});

const T0 = Date.parse('2026-12-25T10:00:00Z');
const clock = () => {
  let now = T0;
  return { now: () => now, go: (ms: number) => void (now += ms) };
};
const keys: Route[] = [{ id: 'a', server: 's' }, { id: 'b', server: 's' }, { id: 'c', server: 's' }];
const ask = (conversation: string | undefined, more: Partial<Ask> = {}): Ask => ({ target: 'gw', conversation, model: 'm', tokens: 20_000, ...more });

/** One request answered, on the route picked. */
function run(b: Balancer, a: Ask, routes: readonly Route[] = keys): string {
  const p = b.pick(a, routes)!;
  if (!p.route) return `wait ${p.soonest.id}`;
  const f = b.begin(a, p.route);
  f.answered();
  f.end('ok');
  return p.route.id;
}

describe('where a conversation goes', () => {
  it('stays on its key turn after turn, while new ones spread out', () => {
    const c = clock();
    const b = new Balancer(c.now, () => 0.5);
    const first = ['x', 'y', 'z'].map(id => run(b, ask(id)));
    expect(new Set(first).size).toBe(3);
    for (let turn = 0; turn < 20; turn++) {
      c.go(20_000);
      expect(['x', 'y', 'z'].map(id => run(b, ask(id)))).toEqual(first);
    }
    // Its cache is long gone after an hour: it goes wherever there is most room.
    c.go(HOME_MS + 1);
    expect(b.homeOf(ask('x'))).toBeUndefined();
    // Another model of the same chat, and the same chat of another gateway, have homes of their own.
    run(b, ask('x'));
    expect(b.homeOf(ask('x', { model: 'other' }))).toBeUndefined();
    expect(b.homeOf(ask('x', { target: 'gw2' }))).toBeUndefined();
  });

  it('gives requests without a conversation to the least busy key', () => {
    const c = clock();
    const b = new Balancer(c.now, () => 0.5);
    expect([1, 2, 3, 4, 5, 6].map(() => { c.go(10); return run(b, ask(undefined)); })).toEqual(['a', 'b', 'c', 'a', 'b', 'c']);
    // One big request weighs as much as many small ones.
    c.go(3_600_000);
    run(b, ask(undefined, { tokens: 200_000 }));
    const next = [1, 2, 3, 4, 5, 6].map(() => run(b, ask(undefined, { tokens: 10_000 })));
    expect(next.filter(k => k === 'a')).toHaveLength(0);
  });

  it('gives a key with four times the limit four times the work, and passes over one without room', () => {
    const c = clock();
    const b = new Balancer(c.now, () => 0.5);
    const headers = (limit: number, left: number) => ({ 'anthropic-ratelimit-input-tokens-limit': `${limit}`, 'anthropic-ratelimit-input-tokens-remaining': `${left}`, 'anthropic-ratelimit-input-tokens-reset': new Date(c.now() + 60_000).toISOString() });
    const two = keys.slice(0, 2);
    b.learn(two[0], 'm', headers(400_000, 400_000));
    b.learn(two[1], 'm', headers(100_000, 100_000));
    const got = Array.from({ length: 50 }, () => run(b, ask(undefined, { tokens: 5_000 }), two));
    expect(got.filter(k => k === 'a').length).toBeGreaterThanOrEqual(38);
    expect(got.filter(k => k === 'b').length).toBeGreaterThanOrEqual(8);
    const d = new Balancer(c.now, () => 0.5);
    d.learn(two[0], 'm', headers(400_000, 9_000));
    expect(run(d, ask('big', { tokens: 50_000 }), two)).toBe('b');
    // What is left counts for the model it was said of.
    expect(run(d, ask('big', { tokens: 50_000, model: 'other' }), two)).toBe('a');
  });

  it('prefers the server that answers sooner', () => {
    const c = clock();
    const b = new Balancer(c.now, () => 0.5);
    const two: Route[] = [{ id: 'slow', server: 'slow' }, { id: 'quick', server: 'quick' }];
    for (const [r, ms] of [[two[0], 8_000], [two[1], 1_000]] as const) {
      const f = b.begin(ask(undefined), r);
      c.go(ms);
      f.answered();
      f.end('ok');
    }
    expect([b.lookServer('slow').ms, b.lookServer('quick').ms]).toEqual([8_000, 1_000]);
    c.go(3_600_000);
    // Each is still under way: the quick one takes eight for one of the slow.
    const got = Array.from({ length: 18 }, () => {
      const r = b.pick(ask(undefined), two)!.route!;
      b.begin(ask(undefined), r);
      return r.id;
    });
    expect(got.filter(k => k === 'quick')).toHaveLength(16);
  });

  it('in the person\'s order: the first that is free, back to it after a pause', () => {
    const c = clock();
    const b = new Balancer(c.now, () => 0.5);
    const o = (id: string) => ask(id, { ordered: true });
    expect([1, 2, 3].map(n => run(b, o(`n${n}`)))).toEqual(['a', 'a', 'a']);
    b.begin(o('n1'), keys[0]).end({ kind: 'limit', ms: 60_000 });
    expect(run(b, o('n1'))).toBe('b');
    c.go(61_000);
    // `a` is free again: a new chat takes it, the one that moved keeps the cache it has now.
    expect(run(b, o('new'))).toBe('a');
    expect(run(b, o('n1'))).toBe('b');
    c.go(ORDER_HOME_MS + 1);
    expect(run(b, o('n1'))).toBe('a');
  });
});

describe('limits and failures', () => {
  it('waits a few seconds for its own key, and leaves for good when it takes longer', () => {
    const c = clock();
    const b = new Balancer(c.now, () => 0.5);
    const home = run(b, ask('x'));
    const route = keys.find(k => k.id === home)!;
    b.begin(ask('x'), route).end({ kind: 'limit', ms: 3_000 });
    expect(b.pick(ask('x'), keys)).toMatchObject({ soonest: { id: home }, until: c.now() + 3_000, sure: true });
    // A small one is read again elsewhere for next to nothing, and a new one has nothing to wait for.
    expect(b.pick(ask('x', { tokens: 500 }), keys)!.route!.id).not.toBe(home);
    expect(b.pick(ask('new'), keys)!.route!.id).not.toBe(home);
    c.go(3_001);
    expect(run(b, ask('x'))).toBe(home);
    b.begin(ask('x'), route).end({ kind: 'limit', ms: 45_000 });
    const next = run(b, ask('x'));
    expect(next).not.toBe(home);
    c.go(60_000);
    expect(run(b, ask('x'))).toBe(next);
  });

  it('rests a key for the model it was limited for, and altogether when it has no credit', () => {
    const c = clock();
    const b = new Balancer(c.now, () => 0.5);
    b.begin(ask('x'), keys[0]).end({ kind: 'limit', ms: 60_000 });
    expect(b.pick(ask(undefined, { ordered: true }), keys)!.route!.id).toBe('b');
    expect(b.pick(ask(undefined, { ordered: true, model: 'other' }), keys)!.route!.id).toBe('a');
    b.begin(ask('x'), keys[1]).end({ kind: 'spent' });
    expect(b.pick(ask(undefined, { ordered: true, model: 'other' }), [keys[1], keys[2]])!.route!.id).toBe('c');
    expect(b.look('a').rest).toMatchObject({ why: 'limit', model: 'm' });
    expect(b.look('b').rest).toMatchObject({ why: 'spent' });
    expect(b.look('b').rest!.model).toBeUndefined();
  });

  it('says when the first is free when all wait, and asks a spent key again when nothing else is there', () => {
    const c = clock();
    const b = new Balancer(c.now, () => 0.5);
    b.begin(ask('1'), keys[0]).end({ kind: 'limit', ms: 90_000 });
    b.begin(ask('2'), keys[1]).end({ kind: 'limit', ms: 30_000 });
    b.begin(ask('3'), keys[2]).end({ kind: 'limit', ms: 60_000 });
    expect(b.pick(ask('4'), keys)).toEqual({ soonest: keys[1], until: c.now() + 30_000, sure: true });
    b.begin(ask('5'), keys[2]).end({ kind: 'spent' });
    // Topped up meanwhile? Asking costs nothing.
    expect(b.pick(ask('6'), keys)!.route!.id).toBe('c');
  });

  it('an answer that began before a limit does not lift it', () => {
    const c = clock();
    const b = new Balancer(c.now, () => 0.5);
    const early = b.begin(ask('x'), keys[0]);
    c.go(100);
    b.begin(ask('y'), keys[0]).end({ kind: 'limit', ms: 60_000 });
    c.go(100);
    early.answered();
    early.end('ok');
    expect(b.look('a').rest?.why).toBe('limit');
  });

  it('knows a key of an organization that is full before it is refused', () => {
    const c = clock();
    const b = new Balancer(c.now, () => 0.5);
    for (const [k, org] of [[keys[0], 'one'], [keys[1], 'one'], [keys[2], 'two']] as const) b.learn(k, 'm', { 'anthropic-organization-id': org });
    b.begin(ask('x'), keys[0]).end({ kind: 'limit', ms: 60_000 });
    expect(b.pick(ask('new'), keys)!.route!.id).toBe('c');
    expect(b.look('b').org).toBe('one');
  });

  it('leaves a server that fails alone for longer each time, and lets one request try it', () => {
    const c = clock();
    const b = new Balancer(c.now, () => 1);
    const two: Route[] = [{ id: 'one', server: 'one' }, { id: 'two', server: 'two' }];
    const o = ask(undefined, { ordered: true });
    b.begin(o, two[0]).end({ kind: 'server', dead: true });
    expect(b.pick(o, two)!.route!.id).toBe('two');
    c.go(1_001);
    // One tries it; until it is answered the others go on elsewhere.
    const trial = b.begin(o, b.pick(o, two)!.route!);
    expect(b.pick(o, two)!.route!.id).toBe('two');
    trial.end({ kind: 'server', dead: true });
    c.go(1_001);
    expect(b.pick(o, two)!.route!.id).toBe('two');
    c.go(1_001);
    const again = b.begin(o, b.pick(o, two)!.route!);
    again.answered();
    again.end('ok');
    expect(b.pick(o, two)!.route!.id).toBe('one');
    // An error now and then is no outage: three in a row are.
    for (const n of [1, 2]) { b.begin(o, two[0]).end({ kind: 'server' }); expect([n, b.pick(o, two)!.route!.id]).toEqual([n, 'one']); }
    b.begin(o, two[0]).end({ kind: 'server' });
    expect(b.pick(o, two)!.route!.id).toBe('two');
    // Everything down: still asked, refusing helps nobody.
    b.begin(o, two[1]).end({ kind: 'server', dead: true });
    expect(b.pick(o, two)!.route).toBeDefined();
  });

  it('forgets an edited key', () => {
    const b = new Balancer(() => T0, () => 0.5);
    run(b, ask('x'), [keys[0]]);
    b.begin(ask('x'), keys[0]).end({ kind: 'spent' });
    b.forget('a');
    expect(b.look('a')).toEqual({ busy: 0, chats: 0 });
    expect(b.homeOf(ask('x'))).toBeUndefined();
  });
});

describe('reading requests and answers', () => {
  it('knows a conversation by what the agent says, else by how it begins', () => {
    expect(conversationOf({ 'x-claude-code-session-id': 's1' }, {})).toBe('s1');
    expect(conversationOf({ 'x-claude-code-session-id': 's1', 'x-claude-code-agent-id': 'h2' }, {})).toBe('s1/h2');
    expect(conversationOf({ 'session-id': 'codex-1' }, { prompt_cache_key: 'k' })).toBe('codex-1');
    expect(conversationOf({}, { prompt_cache_key: 'k' })).toBe('k');
    const user = conversationOf({}, { metadata: { user_id: 'user_x_account__session_1' } });
    expect(user).toBe(conversationOf({}, { metadata: { user_id: 'user_x_account__session_1' }, messages: [{ role: 'user', content: 'other' }] }));
    const chat = (...m: string[]) => ({ messages: [{ role: 'system', content: `It is ${m.length} o'clock` }, ...m.map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content }))] });
    expect(conversationOf({}, chat('fix the build'))).toBe(conversationOf({}, chat('fix the build', 'done', 'and the tests')));
    expect(conversationOf({}, chat('fix the build'))).not.toBe(conversationOf({}, chat('write docs')));
    expect(conversationOf({}, { model: 'm' })).toBeUndefined();
  });

  it('counts text by its length and a picture by about what it costs', () => {
    expect(tokensOf(Buffer.from('x'.repeat(4_000)))).toBe(1_000);
    const picture = JSON.stringify({ source: { type: 'base64', data: 'A'.repeat(4_000_000) } });
    expect(tokensOf(Buffer.from(picture))).toBeLessThan(2_000);
    expect(tokensOf(Buffer.from(JSON.stringify({ image_url: `data:image/png;base64,${'A'.repeat(400_000)}` })))).toBeLessThan(2_000);
  });

  it('reads the providers\' limits and resets', () => {
    expect(readReset('6m0s', T0)).toBe(T0 + 360_000);
    expect(readReset('120ms', T0)).toBe(T0 + 120);
    expect(readReset('1s', T0)).toBe(T0 + 1_000);
    expect(readReset('30', T0)).toBe(T0 + 30_000);
    expect(readReset('2026-12-25T10:01:00Z', T0)).toBe(T0 + 60_000);
    expect(readReset(String(T0 + 5_000), T0)).toBe(T0 + 5_000);
    expect(readReset('soon', T0)).toBeUndefined();
    const openai = { 'x-ratelimit-limit-requests': '60', 'x-ratelimit-remaining-requests': '0', 'x-ratelimit-reset-requests': '1s', 'x-ratelimit-limit-tokens': '150000', 'x-ratelimit-remaining-tokens': '149984', 'x-ratelimit-reset-tokens': '6m0s' };
    expect(readLimits(openai, T0)).toEqual([{ of: 'requests', limit: 60, left: 0, resetAt: T0 + 1_000 }, { of: 'tokens', limit: 150_000, left: 149_984, resetAt: T0 + 360_000 }]);
    expect(readWait(openai, T0)).toBe(1_000);
    expect(readWait({ 'retry-after': '12' }, T0)).toBe(12_000);
    expect(readWait({ 'retry-after-ms': '250', 'retry-after': '12' }, T0)).toBe(250);
    expect(readWait({}, T0)).toBeUndefined();
  });

  it('tells a limit from no credit, a refused key, a model that is not there, and the request\'s own fault', () => {
    const j = (status: number, body = '') => judge(status, {}, body, T0).kind;
    expect(j(429, '{"error":{"type":"rate_limit_error"}}')).toBe('limit');
    expect(j(429, '{"error":{"code":"insufficient_quota"}}')).toBe('spent');
    expect(j(429, '{"error":{"code":"credit_balance_exhausted"}}')).toBe('spent');
    expect(j(429, '{"error":{"details":{"error_code":"enforced_spend_limit_reached"}}}')).toBe('spent');
    expect(j(400, '{"error":{"message":"You have reached your specified API usage limits"}}')).toBe('spent');
    expect(j(402)).toBe('spent');
    expect(j(401)).toBe('refused');
    expect(j(403)).toBe('denied');
    expect(j(404, '{"error":{"code":"model_not_found"}}')).toBe('denied');
    expect(j(404, 'no such page')).toBe('request');
    expect(j(400, '{"error":{"message":"messages: at least one is required"}}')).toBe('request');
    expect(j(529)).toBe('server');
    expect(j(503)).toBe('server');
    const sse = (o: unknown, event = 'error') => judgeEvent(`event: ${event}\ndata: ${JSON.stringify(o)}\n\n`)?.kind;
    expect(sse({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } })).toBe('server');
    expect(sse({ type: 'message_start', message: { model: 'm' } }, 'message_start')).toBeUndefined();
    expect(judgeEvent(': keep-alive\n\n')).toBeUndefined();
  });
});

// ── through the relay ──

type Handler = (req: { headers: IncomingMessage['headers']; url: string; body: string }, res: ServerResponse, n: number) => void;

async function server(handler: Handler): Promise<{ root: string; seen: string[]; stop(): Promise<void> }> {
  const seen: string[] = [];
  const s = createServer((req, res) => {
    let body = '';
    req.on('data', c => (body += c));
    req.on('end', () => {
      seen.push(String(req.headers.authorization ?? '').replace('Bearer ', ''));
      handler({ headers: req.headers, url: req.url ?? '', body }, res, seen.length);
    });
  });
  await new Promise<void>(r => s.listen(0, '127.0.0.1', r));
  const stop = () => new Promise<void>(r => { s.closeAllConnections(); s.close(() => r()); });
  closers.push(stop);
  return { root: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, seen, stop };
}

const json = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(body));

function post(url: string, token: string, body: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: string; headers: IncomingMessage['headers'] }> {
  return new Promise((resolve, reject) => {
    const r = request(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...headers } }, res => {
      let text = '';
      res.on('data', c => (text += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text, headers: res.headers }));
      res.on('error', reject);
    });
    r.on('error', reject);
    r.end(JSON.stringify(body));
  });
}

const route = (root: string, keyId: string, at = root): RelayRoute => ({ id: `${at}/${keyId}`, server: at, root, authStyle: 'bearer', keyId, secret: keyId });

async function relayOf(routes: RelayRoute[], more: Partial<RelayTarget> = {}, opts: Partial<RelayOptions> = {}) {
  const moves: string[] = [];
  const target: RelayTarget = { name: 'Proxy', routes: () => routes, models: () => undefined, used: () => {}, moved: (a, b) => void moves.push(`${a.keyId}>${b.keyId}`), ...more };
  const relay = new GatewayRelay({ resolve: () => target, ...opts });
  await relay.start();
  closers.push(() => relay.close());
  const token = relay.token('g');
  const send = (session: string | undefined, body: Record<string, unknown> = {}) => post(`${relay.base('g')}/v1/messages`, token, { model: 'm', messages: [], ...body }, session ? { 'x-claude-code-session-id': session } : {});
  return { relay, send, moves };
}

describe('the relay with several routes', () => {
  it('keeps each chat on its key, and spreads new ones', async () => {
    const gw = await server((_q, res) => json(res, 200, { model: 'm' }));
    const { send } = await relayOf([route(gw.root, 'k1'), route(gw.root, 'k2')]);
    for (let i = 0; i < 3; i++) for (const s of ['one', 'two']) await send(s);
    expect(gw.seen).toEqual(['k1', 'k2', 'k1', 'k2', 'k1', 'k2']);
  });

  it('tells the agent when the first key is free, never that it is signed out, when all are limited', async () => {
    const gw = await server((q, res) => json(res, q.headers.authorization === 'Bearer k3' ? 401 : 429, { error: { type: 'rate_limit_error', message: 'slow down' } }, { 'retry-after': q.headers.authorization === 'Bearer k1' ? '90' : '40' }));
    const { send } = await relayOf([route(gw.root, 'k1'), route(gw.root, 'k2'), route(gw.root, 'k3')]);
    const first = await send('x');
    expect(first.status).toBe(429);
    expect(first.headers['retry-after']).toMatch(/^(39|40)$/);
    expect(first.body).toContain('slow down');
    expect(gw.seen).toHaveLength(3);
    const { send: two } = await relayOf([route(gw.root, 'k1'), route(gw.root, 'k2')]);
    await two('x');
    const n = gw.seen.length;
    const again = await two('x');
    expect(again.status).toBe(429);
    expect(JSON.parse(again.body).error).toMatchObject({ type: 'rate_limit_error', message: expect.stringMatching(/Every key of Proxy is at its rate limit. The first is free again in (39|40) s\./) });
    // Nobody was asked again for nothing.
    expect(gw.seen).toHaveLength(n);
  });

  it('holds a request for a key that is free in a moment', async () => {
    const gw = await server((_q, res, n) => (n <= 2 ? json(res, 429, { error: { message: 'slow' } }, { 'retry-after-ms': '120' }) : json(res, 200, { model: 'm' })));
    const { send } = await relayOf([route(gw.root, 'k1'), route(gw.root, 'k2')]);
    expect((await send('x')).status).toBe(200);
    expect(gw.seen).toHaveLength(3);
  });

  it('goes on at another server when one is down, answers 5xx, or opens its stream with an error', async () => {
    const good = await server((_q, res) => json(res, 200, { model: 'm', ok: 1 }));
    const down = await server(() => {});
    await down.stop();
    const { send, moves } = await relayOf([route(down.root, 'down'), route(good.root, 'up')], { ordered: true });
    expect(JSON.parse((await send('x')).body).ok).toBe(1);
    expect(moves).toEqual(['down>up']);
    const busy = await server((_q, res) => json(res, 529, { error: { type: 'overloaded_error' } }));
    const b = await relayOf([route(busy.root, 'b1'), route(busy.root, 'b2'), route(good.root, 'up')], { ordered: true });
    expect((await b.send('x')).status).toBe(200);
    // Another key at an overloaded server is no other server.
    expect(busy.seen).toEqual(['b1']);
    const late = await server((_q, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end('event: error\r\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\r\n\r\n');
    });
    const l = await relayOf([route(late.root, 'late'), route(good.root, 'up')], { ordered: true });
    expect(JSON.parse((await l.send('x')).body).ok).toBe(1);
    // Alone, it is passed on as it was said.
    const alone = await relayOf([route(late.root, 'late')]);
    const r = await alone.send('x');
    expect([r.status, r.body.includes('overloaded_error')]).toEqual([200, true]);
  });

  it('never sends twice what a gateway took and is slow to answer, nor once a word was said', async () => {
    const good = await server((_q, res) => json(res, 200, { model: 'm' }));
    const slow = await server(() => {});
    const { send } = await relayOf([route(slow.root, 'slow'), route(good.root, 'up')], { ordered: true }, { headersTimeoutMs: 150 });
    const r = await send('x');
    expect([r.status, good.seen.length]).toEqual([502, 0]);
    const broken = await server((_q, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('event: message_start\ndata: {"type":"message_start","message":{"model":"m"}}\n\n');
      setTimeout(() => res.destroy(), 30);
    });
    const b = await relayOf([route(broken.root, 'broken'), route(good.root, 'up')], { ordered: true });
    await expect(b.send('x')).rejects.toThrow();
    expect(good.seen).toHaveLength(0);
  });

  it('gives a request\'s own fault back at once, as the gateway said it', async () => {
    const gw = await server((_q, res) => json(res, 400, { error: { message: 'messages: too few' } }, { 'x-should-retry': 'false' }));
    const { send } = await relayOf([route(gw.root, 'k1'), route(gw.root, 'k2')]);
    const r = await send('x');
    expect([r.status, r.headers['x-should-retry'], gw.seen.length]).toEqual([400, 'false', 1]);
    expect(r.body).toContain('too few');
  });

  it('passes a stream on event by event, whole', async () => {
    const parts = Array.from({ length: 200 }, (_, i) => `event: content_block_delta\ndata: {"type":"content_block_delta","n":${i}}\n\n`);
    const gw = await server((_q, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('event: message_start\ndata: {"type":"message_start","message":{"model":"m"}}\n\n');
      parts.forEach((p, i) => setTimeout(() => { res.write(p); if (i === parts.length - 1) res.end(); }, 5 + Math.floor(i / 20)));
    });
    const { send } = await relayOf([route(gw.root, 'k1'), route(gw.root, 'k2')]);
    const r = await send('x');
    expect(r.body.endsWith(parts.join(''))).toBe(true);
  });
});

describe('the relay when everything goes wrong at once', () => {
  it('ends every request once, never repeats one that was being answered, and leaves no key busy', async () => {
    let seed = 11;
    const random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
    // How often a gateway began to answer each request: more than once would have run, and billed, it twice.
    const answered = new Map<string, number>();
    const handler: Handler = (q, res) => {
      const { n } = JSON.parse(q.body) as { n: string };
      const r = random();
      if (r < 0.12) return json(res, 429, { error: { type: 'rate_limit_error' } }, { 'retry-after-ms': `${Math.round(random() * 80)}` });
      if (r < 0.2) return json(res, 529, { error: { type: 'overloaded_error' } });
      if (r < 0.26) return void res.destroy();
      // A right is a key's, not chance: one of the four may not use the model.
      if (q.headers.authorization === 'Bearer k4') return json(res, 403, { error: { type: 'permission_error' } });
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (r < 0.36) return void res.end('event: error\ndata: {"type":"error","error":{"type":"overloaded_error"}}\n\n');
      answered.set(n, (answered.get(n) ?? 0) + 1);
      res.write('event: message_start\ndata: {"type":"message_start","message":{"model":"m"}}\n\n');
      if (r < 0.44) return void setTimeout(() => res.destroy(), 2);
      setTimeout(() => res.end('event: message_stop\ndata: {"type":"message_stop"}\n\n'), random() * 15);
    };
    const [one, two] = [await server(handler), await server(handler)];
    const routes = [route(one.root, 'k1'), route(one.root, 'k2'), route(two.root, 'k3'), route(two.root, 'k4')];
    const balancer = new Balancer();
    const { relay } = await relayOf(routes, {}, { balancer, holdMs: 2_000 });
    const token = relay.token('g');
    const count = { whole: 0, refused: 0, broken: 0, left: 0 };
    const send = (n: number) => new Promise<void>((resolve) => {
      const leaves = random() < 0.1;
      const req = request(`${relay.base('g')}/v1/messages`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'x-claude-code-session-id': `s${n % 9}` } }, (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => {
          if (res.statusCode === 200 && text.includes('message_stop')) count.whole++;
          else if ((res.statusCode ?? 0) >= 400 || text.includes('overloaded_error')) count.refused++;
          else count.broken++;
          resolve();
        });
        res.on('error', () => { count[leaves ? 'left' : 'broken']++; resolve(); });
      });
      req.on('error', () => { count[leaves ? 'left' : 'broken']++; resolve(); });
      req.end(JSON.stringify({ model: 'm', n: `${n}`, messages: [] }));
      if (leaves) setTimeout(() => req.destroy(), random() * 10);
    });
    let n = 0;
    await Promise.all(Array.from({ length: 24 }, async () => { while (n < 600) await send(n++); }));
    expect(count.whole + count.refused + count.broken + count.left).toBe(600);
    // Most get their answer though a third of all attempts fail.
    expect(count.whole).toBeGreaterThan(400);
    expect([...answered.values()].filter((x) => x > 1)).toEqual([]);
    await new Promise((r) => setTimeout(r, 60));
    expect(routes.map((r) => balancer.look(r.id).busy)).toEqual([0, 0, 0, 0]);
  }, 30_000);
});

// ── groups in the service ──

describe('a group of gateways', () => {
  const gateway = (models: string[], answer?: (res: ServerResponse) => void) => server((q, res) => {
    if (q.url === '/v1/models') return json(res, 200, { data: models.map(id => ({ id, supported_parameters: ['tools'] })) });
    const body = JSON.parse(q.body || '{}') as { model?: string };
    if (!body.model) return json(res, 400, { error: 'model is required' });
    if (answer) return answer(res);
    json(res, 200, { model: body.model, by: q.headers.authorization });
  });
  const service = () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'dp-gw-group-'));
    closers.push(() => rmSync(dir, { recursive: true, force: true }));
    const toasts: string[] = [];
    const make = () => {
      const s = new GatewayService(dir, { emit: () => {}, toast: (_l, t) => void toasts.push(t), subscriptionOnly: () => false, log: () => {} });
      closers.push(() => s.dispose());
      return s;
    };
    return { s: make(), make, dir, toasts };
  };
  const call = (s: GatewayService, id: string, model: string, session = 'x') => {
    const l = s.launch(id, 'claude');
    return post(`${l.base}/v1/messages`, l.token, { model, messages: [] }, { 'x-claude-code-session-id': session });
  };

  it('sends each request to a gateway that offers its model, goes on when one stops, and says so', async () => {
    const one = await gateway(['shared', 'only-one']);
    const two = await gateway(['shared', 'only-two']);
    const { s, make, toasts } = service();
    const a = await s.add({ kind: 'litellm', name: 'Desk', url: one.root, billing: 'metered', key: 'sk-desk-key-1111', keyAuthorized: true });
    const b = await s.add({ kind: 'litellm', name: 'Tower', url: two.root, billing: 'metered', key: 'sk-tower-key-2222', keyAuthorized: true });
    const g = await s.addGroup({ name: 'Both', members: [a.id, b.id], balance: 'order' });
    expect(g).toMatchObject({ name: 'Both', kind: 'group', billing: 'metered', protocols: ['anthropic', 'responses', 'chat'], source: { kind: 'group', members: [a.id, b.id] } });
    expect(s.launch(g.id, 'claude').models.map(m => m.id)).toEqual(['shared', 'only-one', 'only-two']);
    expect(JSON.parse((await call(s, g.id, 'only-two')).body).by).toBe('Bearer sk-tower-key-2222');
    expect(JSON.parse((await call(s, g.id, 'shared')).body).by).toBe('Bearer sk-desk-key-1111');
    // A model nobody offers is refused here, never matched with another.
    expect((await call(s, g.id, 'vendor/shared')).status).toBe(400);
    expect(s.state().gateways.find(x => x.id === g.id)!.loads![a.id]).toMatchObject({ chats: 1, busy: 0 });
    await one.stop();
    const r = await call(s, g.id, 'shared');
    expect(JSON.parse(r.body)).toMatchObject({ model: 'shared', by: 'Bearer sk-tower-key-2222' });
    expect(toasts).toEqual(['Desk could not take a request, so Both went on with Tower.']);
    await call(s, g.id, 'shared', 'y');
    expect(toasts).toHaveLength(1);
    expect(s.state().gateways.find(x => x.id === g.id)!.loads![a.id].rest?.why).toBe('down');
    // Not reached now is not "offers nothing": the group keeps what it said last, for when it is back.
    await s.probe(g.id);
    expect(s.get(a.id)).toMatchObject({ protocols: ['anthropic', 'responses', 'chat'], probe: { reached: false, problem: expect.stringContaining('could not reach') } });
    expect(s.launch(g.id, 'claude').models.map(m => m.id)).toContain('only-one');
    // The listing of a group is its own.
    const l = s.launch(g.id, 'claude');
    const listing = await fetch(`${l.base}/v1/models`, { headers: { authorization: `Bearer ${l.token}` } }).then(x => x.json()) as { data: { id: string }[] };
    expect(listing.data.map(m => m.id)).toEqual(['shared', 'only-one', 'only-two']);
    // Its order is the person's.
    s.update(g.id, { members: [b.id, a.id] });
    expect(s.get(g.id)!.source).toEqual({ kind: 'group', members: [b.id, a.id] });
    expect(() => s.addKey(g.id, { secret: 'sk-x', authorized: true })).toThrow(/no keys of its own/);
    // Kept for the next run.
    expect(make().get(g.id)).toMatchObject({ name: 'Both', balance: 'order', billing: 'metered' });
  });

  it('refuses to cross payers, to spread a plan, and to pull a gateway out from under a group', async () => {
    const root = (await gateway(['m'])).root;
    const { s } = service();
    const add = (name: string, billing: string) => s.add({ kind: 'custom', name, url: root, billing, authStyle: 'none' });
    const [paid, paid2, home, plan, unsure] = [await add('Paid', 'metered'), await add('Paid 2', 'metered'), await add('Home', 'local'), await add('Plan', 'subscription'), await add('Unsure', 'unknown')];
    await expect(s.addGroup({ members: [paid.id] })).rejects.toThrow(/at least two/);
    await expect(s.addGroup({ members: [paid.id, home.id] })).rejects.toThrow(/bill the same way/);
    await expect(s.addGroup({ members: [paid.id, plan.id] })).rejects.toThrow(/Plan cannot be in a group: runs on a subscription/);
    await expect(s.addGroup({ members: [paid.id, unsure.id] })).rejects.toThrow(/say who pays/);
    const g = await s.addGroup({ members: [paid.id, paid2.id] });
    await expect(s.addGroup({ members: [paid.id, g.id] })).rejects.toThrow(/is a group itself/);
    expect(() => s.update(paid.id, { billing: 'subscription' })).toThrow(/Take Paid out of Group first/);
    expect(() => s.remove(paid.id, 0)).toThrow(/Take Paid out of Group first/);
    expect(() => s.update(g.id, { billing: 'local' })).toThrow(/protocols and the billing of its gateways/);
    s.remove(g.id, 0);
    s.remove(paid.id, 0);
  });

  it('says once that a key has no credit left, goes on with the other, and shows how each key does', async () => {
    const gw = await server((q, res) => {
      if (q.url === '/v1/models') return json(res, 200, { data: [{ id: 'm', supported_parameters: ['tools'] }] });
      if (!(JSON.parse(q.body || '{}') as { model?: string }).model) return json(res, 400, { error: 'model is required' });
      if (q.headers['x-api-key'] === 'sk-empty-key-1111') return json(res, 402, { error: { type: 'billing_error' } });
      json(res, 200, { model: 'm' }, { 'x-ratelimit-limit-tokens': '100000', 'x-ratelimit-remaining-tokens': '25000', 'x-ratelimit-reset-tokens': '30s' });
    });
    const { s, dir, toasts } = service();
    const g = await s.add({ kind: 'custom', name: 'Shop', url: gw.root, billing: 'metered', authStyle: 'x-api-key', key: 'sk-empty-key-1111', keyLabel: 'Old', keyAuthorized: true });
    s.addKey(g.id, { secret: 'sk-full-key-2222', label: 'New', authorized: true });
    expect((await call(s, g.id, 'm')).status).toBe(200);
    expect((await call(s, g.id, 'm')).status).toBe(200);
    expect(toasts).toEqual(['Shop says the key Old has no credit left or reached a spending limit.']);
    const [old, fresh] = s.state().gateways[0].keys;
    expect(old.load?.rest?.why).toBe('spent');
    expect(fresh).toMatchObject({ state: 'ok', load: { chats: 1, busy: 0, room: 0.25 } });
    s.update(g.id, { keyOrder: [fresh.id, old.id], balance: 'order' });
    expect(s.get(g.id)!.keys.map(k => k.label)).toEqual(['New', 'Old']);
    // How it does now is no setting: nothing of it is written.
    expect(readFileSync(path.join(dir, 'gateways', 'gateways.json'), 'utf8')).not.toMatch(/load|room|chats/);
  });
});

describe('a simulated half hour of agents (a model of the load, no measurement)', () => {
  it('keeps the cache taking turns throws away, and runs into no limit where that does', () => {
    const turns = simulate('turns');
    const home = simulate('balancer');
    expect(home.requests).toBe(turns.requests);
    // 2.7M input tokens read afresh instead of 9.8M; with cached ones at a tenth, 57% of the price.
    expect(home.uncached).toBeLessThan(turns.uncached / 3);
    expect(home.cost).toBeLessThan(turns.cost * 0.6);
    // Every key does its part.
    expect(Math.min(...Object.values(home.byKey))).toBeGreaterThanOrEqual(home.requests / 4);
    const tight = simulate('balancer', 150_000);
    expect(simulate('turns', 150_000).limited).toBeGreaterThan(0);
    expect(tight.limited).toBe(0);
  });
});

describe('what Settings says of it', () => {
  const at = () => '14:05';
  const key = (more: Partial<GatewayKeyInfo>): GatewayKeyInfo => ({ id: 'k', label: 'Key 1', authorized: true, enabled: true, state: 'ok', ...more });
  const load = (more: Partial<GatewayLoad> = {}): GatewayLoad => ({ chats: 0, busy: 0, ...more });

  it('names what stops a key, red only where the person has something to do', () => {
    expect(keyWords(key({ state: 'refused' }), T0, at)).toEqual({ text: 'Refused', level: 'error' });
    expect(keyWords(key({ load: load({ rest: { until: T0 + 1, why: 'spent' } }) }), T0, at)).toEqual({ text: 'No credit left', level: 'error' });
    expect(keyWords(key({ load: load({ rest: { until: T0 + 1, why: 'limit', model: 'm' } }) }), T0, at)).toEqual({ text: 'At its limit until 14:05' });
    expect(keyWords(key({ load: load({ rest: { until: T0 + 1, why: 'denied', model: 'big' } }) }), T0, at)).toEqual({ text: 'No access to big' });
    // Over by now: nothing about it.
    expect(keyWords(key({ load: load({ rest: { until: T0, why: 'limit' } }) }), T0, at).text).toBe('');
    expect(keyWords(key({ load: load({ chats: 2, room: 0.25 }), sameOrgAs: 'Key 2' }), T0, at).text).toBe('2 chats · 75% used · Shares limits with Key 2');
    expect(loadWords(load({ chats: 1 })).text).toBe('1 chat');
    expect(loadWords(undefined).text).toBe('');
    expect(nextRestEnd([load({ rest: { until: T0 + 9, why: 'limit' } }), load({ rest: { until: T0 + 5, why: 'down' } }), load({ rest: { until: T0 - 5, why: 'limit' } }), undefined], T0)).toBe(T0 + 5);
    expect(nextRestEnd([load()], T0)).toBeUndefined();
  });

  it('offers a group only where two gateways bill alike', () => {
    const gw = (id: string, billing: GatewayInfo['billing'], kind: 'external' | 'chatgpt' = 'external') => ({ id, billing, source: { kind } }) as GatewayInfo;
    expect(canGroup([gw('a', 'metered'), gw('b', 'local')])).toBe(false);
    expect(canGroup([gw('a', 'subscription'), gw('b', 'subscription')])).toBe(false);
    expect(canGroup([gw('a', 'metered'), gw('b', 'local'), gw('c', 'local')])).toBe(true);
    expect(moveUp(['a', 'b', 'c'], 'c')).toEqual(['a', 'c', 'b']);
    expect(moveUp(['a', 'b'], 'a')).toEqual(['a', 'b']);
  });
});
