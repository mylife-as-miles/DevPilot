import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { GatewayAuthStyle } from '../../../shared/gateway';
import { Balancer, conversationOf, judge, judgeEvent, tokensOf, STAY_MS, type Ask, type Route, type Verdict } from './balancer';

/**
 * The gateway relay: an HTTP server on 127.0.0.1 that agents' CLIs talk to in place of a gateway.
 * Each request is passed on to the gateway as it is, streamed both ways, with three things changed:
 *
 *   - the agent's credential is a token of this run (one per gateway, 32 random bytes); the gateway's
 *     real key is added here and never reaches the agent, its environment or anything it runs;
 *   - the request goes out on the route the balancer picks (`balancer.ts`): one of the gateway's
 *     authorized keys, or of a group's gateways. What fails before the first word of an answer goes on
 *     with another route, the same request again; once a word has reached the agent nothing is sent
 *     twice, nor when the gateway took the request and only is slow (its model may be running). Every
 *     route of a target bills the same way, so going on never changes who pays;
 *   - only the model endpoints pass (`/v1/messages`, `count_tokens`, `/v1/responses`,
 *     `/v1/chat/completions`, `GET /v1/models`), and a request for a model the person did not enable for
 *     the gateway is refused here, in words the agent shows, rather than served by something else.
 *
 * A gateway that answers with another model than the one asked for is told once per pair
 * (`served`): the relay reads the model named at the head of the answer and never rewrites it.
 *
 * Only this computer reaches it (it listens on 127.0.0.1 and checks the peer and the Host header, so a
 * web page that renames itself to 127.0.0.1 cannot reach it), and a request that carries an Origin is
 * refused (browsers send one; CLIs do not). Bodies are bounded (32 MiB); nothing of a request or an
 * answer is logged.
 */

/** One way to a model: a server, and the key to use there. */
export interface RelayRoute extends Route {
  /** The server's root, every path under `<root>/v1/`. */
  root: string;
  authStyle: GatewayAuthStyle;
  /** The key's id and secret (absent: the server takes requests without one). */
  keyId?: string;
  secret?: string;
}

export interface RelayTarget {
  /** The name to say in an answer of the relay's own. */
  name?: string;
  /** The routes that can take a request for `model` at `path`, in the person's order; a signed-in source's token may need a refresh first. */
  routes(path: string, model: string | undefined): RelayRoute[] | Promise<RelayRoute[]>;
  /** The first free route of the order, not the least busy one. */
  ordered?: boolean;
  /** Why there is no route, in words. */
  none?(model: string | undefined): string;
  /** A signed-in source (a ChatGPT plan): its token was refused, so get a new one; true when there is one to try once more. */
  renew?(route: RelayRoute): Promise<boolean>;
  /** The request body as the target must have it (a ChatGPT plan: `store: false` on Responses), or undefined to send it as is. */
  body?(path: string, json: Record<string, unknown>): Record<string, unknown> | undefined;
  /** What the target answered, for a source that tells the person (a ChatGPT plan's usage limit). */
  status?(status: number): void;
  /** The model ids the person enabled; absent: no check. */
  models(): ReadonlySet<string> | undefined;
  /** `GET /v1/models` answered here (a group has several listings); absent: the gateway's own. */
  listing?(): unknown;
  /** How a route did. */
  used(route: RelayRoute, outcome: 'ok' | Verdict): void;
  /** A conversation, or this one request, went on from one route to another. */
  moved?(from: RelayRoute, to: RelayRoute): void;
  /** The gateway answered a request for `asked` with `served`. */
  served?(asked: string, served: string, route: RelayRoute): void;
  /** A server could not be reached. */
  unreachable?(reason: string, route: RelayRoute): void;
}

export interface RelayOptions {
  resolve(gatewayId: string): RelayTarget | undefined;
  /** The balancer of every target (one per app: its state is what Settings shows). */
  balancer?: Balancer;
  /** How long an answer may take to start (its headers), and how long a stream may stay silent. */
  headersTimeoutMs?: number;
  idleTimeoutMs?: number;
  /** How long a connection may take to open, and how long in all a request may be held for a route that is free in a moment. */
  connectTimeoutMs?: number;
  holdMs?: number;
  /** Tests: the upstream request function (defaults to node's own). */
  request?: typeof httpRequest;
}

const MAX_BODY = 32 * 1024 * 1024;
const PATHS = new Map<string, 'GET' | 'POST'>([
  ['/v1/messages', 'POST'],
  ['/v1/messages/count_tokens', 'POST'],
  ['/v1/responses', 'POST'],
  ['/v1/chat/completions', 'POST'],
  ['/v1/models', 'GET'],
]);

const DROP_IN = new Set(['host', 'connection', 'keep-alive', 'proxy-connection', 'proxy-authorization', 'transfer-encoding', 'upgrade', 'te', 'trailer',
  'content-length', 'authorization', 'x-api-key', 'origin', 'referer', 'cookie', 'accept-encoding']);
const DROP_OUT = new Set(['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade', 'trailer', 'set-cookie', 'content-length']);

const CONNECT_MS = 10_000;
const HOLD_MS = 8_000;
/** How long the first event of a stream is waited for before the headers go on without it. */
const PEEK_MS = 2_000;
const MAX_ERROR = 1024 * 1024;

/** An answer that is none, kept to give back when no other route does better. */
interface Refusal {
  verdict: Verdict;
  route: RelayRoute;
  status: number;
  headers: Record<string, string | string[]>;
  body: Buffer;
  /** The server was not reached (there is no answer of its). */
  reason?: string;
}

/** Of several refusals the one that tells the agent most truly what to do: wait before sign in again. */
const RANK: Record<Verdict['kind'], number> = { request: 6, limit: 5, server: 4, spent: 3, denied: 2, refused: 1 };

/** An error in the one shape both Anthropic's and OpenAI's clients read (`error.message`). */
export function relayError(res: ServerResponse, status: number, message: string, type = 'invalid_request_error') {
  if (res.headersSent) return res.destroy();
  const body = JSON.stringify({ type: 'error', error: { type, message } });
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) });
  res.end(body);
}

const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Whether `served` is `asked` under another spelling (a dated id, a provider prefix), so no change worth telling. */
export function sameModel(asked: string, served: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/^models\//, '');
  const a = norm(asked), b = norm(served);
  if (a === b) return true;
  const tail = (s: string) => s.slice(s.lastIndexOf('/') + 1);
  const ta = tail(a), tb = tail(b);
  if (ta === tb) return true;
  // "gpt-x" served as "gpt-x-2026-05-01", "claude-y-20260101" or "m-latest": a snapshot of what was asked.
  const dated = (base: string, full: string) => full.startsWith(`${base}-`) && /^(\d{4}-?\d{2}-?\d{2}|\d{3,}|latest)$/.test(full.slice(base.length + 1));
  return dated(ta, tb) || dated(tb, ta);
}

/** The model an answer names at its head (a JSON body or the first events of a stream), when it says one. */
export function servedModel(head: string): string | undefined {
  const m = /"model"\s*:\s*"([^"\\]{1,200})"/.exec(head);
  return m?.[1];
}

export class GatewayRelay {
  private server?: Server;
  private listening?: Promise<number>;
  private port = 0;
  private readonly tokens = new Map<string, string>();
  private readonly told = new Set<string>();
  private readonly open = new Set<ServerResponse>();
  readonly balancer: Balancer;

  constructor(private readonly opts: RelayOptions) {
    this.balancer = opts.balancer ?? new Balancer();
  }

  /** Starts listening (once); resolves with the port. */
  start(): Promise<number> {
    if (this.listening) return this.listening;
    const server = createServer((req, res) => void this.handle(req, res));
    server.headersTimeout = 30_000;
    server.requestTimeout = 0;
    this.server = server;
    this.listening = new Promise<number>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        this.port = (server.address() as AddressInfo).port;
        server.off('error', reject);
        resolve(this.port);
      });
    });
    return this.listening;
  }

  /** The port once listening; 0 before. */
  get boundPort() {
    return this.port;
  }

  /** The address an agent's CLI is given for a gateway (`<base>/v1/...` reaches it). Needs `start()` to have finished. */
  base(gatewayId: string): string {
    if (!this.port) throw new Error('The gateway relay is not running yet. Try again in a moment.');
    return `http://127.0.0.1:${this.port}/g/${encodeURIComponent(gatewayId)}`;
  }

  /** The token an agent's CLI is given for a gateway, the same for the whole run. */
  token(gatewayId: string): string {
    let t = this.tokens.get(gatewayId);
    if (!t) {
      t = `dpg_${randomBytes(32).toString('base64url')}`;
      this.tokens.set(gatewayId, t);
    }
    return t;
  }

  /** A gateway removed: its token stops working at once. */
  forget(gatewayId: string) {
    this.tokens.delete(gatewayId);
  }

  async close() {
    for (const res of this.open) res.destroy();
    this.open.clear();
    const server = this.server;
    this.server = undefined;
    this.listening = undefined;
    this.port = 0;
    if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    this.open.add(res);
    res.once('close', () => this.open.delete(res));
    try {
      const peer = req.socket.remoteAddress ?? '';
      if (peer !== '127.0.0.1' && peer !== '::ffff:127.0.0.1' && peer !== '::1') return relayError(res, 403, 'Not from this computer.', 'permission_error');
      const host = (req.headers.host ?? '').toLowerCase();
      if (host !== `127.0.0.1:${this.port}` && host !== `localhost:${this.port}`) return relayError(res, 403, 'Wrong host.', 'permission_error');
      if (req.headers.origin) return relayError(res, 403, 'Browsers cannot use the gateway relay.', 'permission_error');
      const url = new URL(req.url ?? '/', 'http://relay');
      const m = /^\/g\/([^/]+)(\/v1\/.*)$/.exec(url.pathname);
      const gatewayId = m ? decodeURIComponent(m[1]) : '';
      const rest = m?.[2] ?? '';
      const method = PATHS.get(rest);
      if (!m || !method) return relayError(res, 404, 'Devpilot relays only the model endpoints of a gateway.', 'not_found_error');
      if (req.method !== method) return relayError(res, 405, `Use ${method} for ${rest}.`);
      const expected = this.tokens.get(gatewayId);
      const auth = req.headers.authorization?.replace(/^Bearer\s+/i, '') ?? (Array.isArray(req.headers['x-api-key']) ? req.headers['x-api-key'][0] : req.headers['x-api-key']) ?? '';
      if (!expected || !auth || !same(auth, expected)) return relayError(res, 401, 'This Devpilot gateway token is not valid. Start the chat again from Devpilot.', 'authentication_error');
      const target = this.opts.resolve(gatewayId);
      if (!target) return relayError(res, 404, 'This gateway was removed in Devpilot.', 'not_found_error');
      const body = method === 'POST' ? await readBody(req) : Buffer.alloc(0);
      if (body === undefined) return relayError(res, 413, 'The request is too large for the gateway relay.');
      let asked: string | undefined;
      let conversation: string | undefined;
      let send = body;
      if (method === 'POST') {
        try {
          const json = JSON.parse(body.toString('utf8')) as Record<string, unknown>;
          if (typeof json?.model === 'string') asked = json.model;
          if (json && typeof json === 'object') conversation = conversationOf(req.headers, json);
          const rewritten = json && typeof json === 'object' ? target.body?.(rest, json) : undefined;
          if (rewritten) send = Buffer.from(JSON.stringify(rewritten));
        } catch {
          return relayError(res, 400, 'The request body is not JSON.');
        }
        const allowed = target.models();
        if (asked !== undefined && allowed && !allowed.has(asked)) {
          return relayError(res, 400, `The model ${asked} is not enabled for this gateway in Devpilot. Choose one of its models in the model menu, or enable it in Settings › Gateways.`);
        }
      }
      if (method === 'GET' && target.listing) {
        const list = JSON.stringify(target.listing());
        res.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(list) });
        return void res.end(list);
      }
      const ask: Ask = { target: gatewayId, conversation, model: asked, tokens: method === 'POST' && rest !== '/v1/messages/count_tokens' ? tokensOf(send) : 0, ordered: target.ordered };
      await this.forward(req, res, target, { path: rest, search: url.search, body: send, ask });
    } catch (err) {
      relayError(res, 500, `The gateway relay failed: ${(err as Error).message}`, 'api_error');
    }
  }

  private async forward(req: IncomingMessage, res: ServerResponse, target: RelayTarget, sent: { path: string; search: string; body: Buffer; ask: Ask }) {
    const { ask, body } = sent;
    const model = ask.model;
    let routes = await target.routes(sent.path, model);
    if (!routes.length) {
      return relayError(res, 401, target.none?.(model) ?? 'This gateway has no key Devpilot may use: add one in Settings › Gateways.', 'authentication_error');
    }
    const headers: Record<string, string | string[]> = {};
    for (const [k, v] of Object.entries(req.headers)) if (v !== undefined && !DROP_IN.has(k.toLowerCase())) headers[k] = v;
    headers['accept-encoding'] = 'identity';
    if (body.length) headers['content-length'] = String(body.length);
    let aborted = false;
    const gone = new Promise<void>(r => res.once('close', () => { if (!res.writableFinished) aborted = true; r(); }));
    const was = routes.find(r => r.id === this.balancer.homeOf(ask));
    const holdMs = this.opts.holdMs ?? HOLD_MS;
    const tried = new Set<string>();
    const limited = new Set<string>();
    let best: Refusal | undefined;
    let first: RelayRoute | undefined;
    let held = 0;
    let renewed = false;
    let again = false;
    let next: RelayRoute | undefined;
    const pass = (r: Refusal) => {
      // What fails with the server fails with every key there.
      for (const x of routes) if (x.id === r.route.id || (r.verdict.kind === 'server' && x.server === r.route.server)) tried.add(x.id);
      if (r.verdict.kind === 'limit') limited.add(r.route.id);
      first ??= r.route;
      if (!best || RANK[r.verdict.kind] > RANK[best.verdict.kind]) best = r;
    };
    while (!aborted) {
      let route = next;
      next = undefined;
      if (!route) {
        // One route has nothing to be balanced with: the gateway's own answer is the best there is.
        const pick = routes.length === 1 ? (tried.size ? undefined : { route: routes[0] }) : (this.balancer.pick(ask, routes, tried, held ? 0 : Math.min(STAY_MS, holdMs)) ?? this.resting(ask, routes.filter(r => limited.has(r.id)), best));
        if (!pick) return this.giveBack(res, best!);
        if (pick.route) route = pick.route;
        else {
          const ms = Math.max(50, pick.until - Date.now());
          if (held + ms <= holdMs) {
            held += ms;
            await Promise.race([new Promise(r => setTimeout(r, ms)), gone]);
            tried.delete(pick.soonest.id);
            continue;
          }
          if (pick.sure || tried.has(pick.soonest.id)) return this.full(res, target, best, ms);
          route = pick.soonest;
        }
      }
      const out = { ...headers };
      if (route.secret && route.authStyle === 'bearer') out.authorization = `Bearer ${route.secret}`;
      if (route.secret && route.authStyle === 'x-api-key') out['x-api-key'] = route.secret;
      const flight = this.balancer.begin(ask, route);
      let upstream: IncomingMessage;
      try {
        upstream = await this.send(`${route.root}${sent.path}${sent.search}`, req.method ?? 'POST', out, body, res);
      } catch (err) {
        const e = err as NodeJS.ErrnoException & { reused?: boolean; taken?: boolean };
        if (aborted) return flight.end('gone');
        // A kept connection the server had closed meanwhile: a new one, once.
        if (e.reused && e.code === 'ECONNRESET' && !again) {
          again = true;
          flight.end('gone');
          next = route;
          continue;
        }
        const reason = e.code ?? e.message;
        const verdict: Verdict = { kind: 'server', dead: !e.taken };
        flight.end(verdict);
        target.used(route, verdict);
        target.unreachable?.(reason, route);
        const refusal: Refusal = { verdict, route, status: 502, headers: {}, body: Buffer.alloc(0), reason };
        // It took the request and never answered: its model may be running, so nobody else is asked.
        if (e.taken && e.code === 'ETIMEDOUT') return this.giveBack(res, refusal);
        pass(refusal);
        continue;
      }
      const status = upstream.statusCode ?? 502;
      this.balancer.learn(route, model, upstream.headers);
      const back: Record<string, string | string[]> = {};
      for (const [k, v] of Object.entries(upstream.headers)) if (v !== undefined && !DROP_OUT.has(k.toLowerCase())) back[k] = v;
      if (status >= 400) {
        // A signed-in source's token was refused: one new token, the same request once more.
        if (status === 401 && target.renew && !renewed) {
          renewed = true;
          upstream.resume();
          flight.end('gone');
          if (await target.renew(route)) {
            routes = await target.routes(sent.path, model);
            if (routes.length) {
              next = routes[0];
              continue;
            }
          }
          return relayError(res, 401, 'The sign-in of this gateway was refused: sign in again in Settings › Gateways.', 'authentication_error');
        }
        const { bytes } = await take(upstream, MAX_ERROR, 10_000);
        upstream.destroy();
        const verdict = judge(status, upstream.headers, bytes.toString('utf8', 0, 8_000), Date.now());
        flight.end(verdict);
        target.status?.(status);
        target.used(route, verdict);
        const refusal: Refusal = { verdict, route, status, headers: back, body: bytes };
        if (verdict.kind === 'request') return this.giveBack(res, refusal);
        pass(refusal);
        continue;
      }
      // An overloaded provider answers 200 and then says so in the first event: nothing was said yet, so another route may.
      const stream = /text\/event-stream/i.test(String(upstream.headers['content-type'] ?? ''));
      const head = stream ? await take(upstream, 64 * 1024, PEEK_MS, true) : { bytes: Buffer.alloc(0), ended: false, broken: false };
      if (aborted) {
        upstream.destroy();
        return flight.end('gone');
      }
      const verdict: Verdict | undefined = !stream ? undefined : head.broken && !head.bytes.length ? { kind: 'server' } : judgeEvent(head.bytes.toString('utf8'));
      if (verdict && verdict.kind !== 'request') {
        flight.end(verdict);
        target.used(route, verdict);
        const refusal: Refusal = { verdict, route, status, headers: back, body: head.bytes };
        pass(refusal);
        if (head.broken && !head.bytes.length) refusal.reason = 'the stream broke off';
        if (refusal.reason || routes.some(r => !tried.has(r.id))) {
          upstream.destroy();
          continue;
        }
      } else {
        flight.answered();
        target.used(route, 'ok');
        const from = was && was.id !== route.id ? was : first && first.id !== route.id ? first : undefined;
        if (from) target.moved?.(from, route);
      }
      target.status?.(status);
      res.writeHead(status, back);
      let asked = model;
      let seen = '';
      const read = (chunk: Buffer) => {
        if (!asked || seen.length >= 16_384) return;
        seen += chunk.toString('utf8');
        const served = servedModel(seen);
        if (!served) return;
        if (!sameModel(asked, served)) this.tell(target, asked, served, route);
        asked = undefined;
      };
      if (head.bytes.length) {
        read(head.bytes);
        res.write(head.bytes);
      }
      if (head.broken) {
        flight.end({ kind: 'server' });
        return void res.destroy();
      }
      if (head.ended) {
        flight.end('ok');
        return void res.end();
      }
      upstream.on('data', read);
      upstream.once('end', () => flight.end('ok'));
      upstream.once('error', () => { flight.end({ kind: 'server' }); res.destroy(); });
      upstream.once('aborted', () => { flight.end({ kind: 'server' }); res.destroy(); });
      res.once('close', () => { flight.end('gone'); upstream.destroy(); });
      upstream.pipe(res);
      return;
    }
  }

  /** Every route was tried: of those told to wait, the one that is free first. */
  private resting(ask: Ask, routes: readonly RelayRoute[], best: Refusal | undefined) {
    if (best?.verdict.kind !== 'limit') return undefined;
    const pick = this.balancer.pick(ask, routes, undefined, 0);
    return pick?.route ? undefined : pick;
  }

  /** What the gateway said, as it said it. */
  private giveBack(res: ServerResponse, r: Refusal) {
    if (res.destroyed) return;
    if (r.reason) return relayError(res, 502, `Devpilot could not reach the gateway (${r.reason}). Is it running?`, 'api_error');
    res.writeHead(r.status, { ...r.headers, ...(r.body.length ? { 'content-length': String(r.body.length) } : {}) });
    res.end(r.body);
  }

  /** Every route waits for a limit: the agent is told when the first is free, and tries again by itself. */
  private full(res: ServerResponse, target: RelayTarget, best: Refusal | undefined, ms: number) {
    const seconds = Math.max(1, Math.ceil(ms / 1000));
    if (best?.verdict.kind === 'limit' && best.body.length) {
      const { 'retry-after-ms': _ms, ...headers } = best.headers;
      return this.giveBack(res, { ...best, headers: { ...headers, 'retry-after': String(seconds) } });
    }
    res.setHeader('retry-after', String(seconds));
    relayError(res, 429, `Every key of ${target.name ?? 'this gateway'} is at its rate limit. The first is free again in ${seconds < 120 ? `${seconds} s` : `${Math.round(seconds / 60)} min`}.`, 'rate_limit_error');
  }

  private tell(target: RelayTarget, asked: string, served: string, route: RelayRoute) {
    const key = `${route.root}\n${asked}\n${served}`;
    if (this.told.has(key)) return;
    this.told.add(key);
    target.served?.(asked, served, route);
  }

  private send(url: string, method: string, headers: Record<string, string | string[]>, body: Buffer, res: ServerResponse): Promise<IncomingMessage> {
    const u = new URL(url);
    const request = this.opts.request ?? (u.protocol === 'https:' ? httpsRequest : httpRequest);
    return new Promise((resolve, reject) => {
      const r = request(u, { method, headers, timeout: this.opts.idleTimeoutMs ?? 10 * 60_000 }, resolve);
      let taken = false;
      const slow = (message: string) => Object.assign(new Error(message), { code: 'ETIMEDOUT' });
      const headersTimer = setTimeout(() => r.destroy(slow('no answer')), this.opts.headersTimeoutMs ?? 10 * 60_000);
      headersTimer.unref?.();
      // A computer that is asleep answers nothing at all, for minutes: opening the connection has a time of its own.
      const connectTimer = setTimeout(() => r.destroy(slow('no connection')), this.opts.connectTimeoutMs ?? CONNECT_MS);
      connectTimer.unref?.();
      const open = () => { taken = true; clearTimeout(connectTimer); };
      r.once('socket', socket => {
        if (!socket.connecting && (r.reusedSocket || u.protocol === 'http:')) return open();
        socket.once(u.protocol === 'https:' ? 'secureConnect' : 'connect', open);
      });
      r.once('response', () => { open(); clearTimeout(headersTimer); });
      r.once('timeout', () => r.destroy(slow('silent too long')));
      r.once('error', err => {
        clearTimeout(headersTimer);
        clearTimeout(connectTimer);
        reject(Object.assign(err, { taken, reused: r.reusedSocket }));
      });
      res.once('close', () => { if (!res.writableFinished) r.destroy(); });
      r.end(body.length ? body : undefined);
    });
  }
}

/** The beginning of an answer: until it ends or breaks off, its first `event` is whole, `max` bytes came or `ms` passed. The rest can still be piped. */
function take(up: IncomingMessage, max: number, ms: number, event = false): Promise<{ bytes: Buffer; ended: boolean; broken: boolean }> {
  return new Promise(resolve => {
    const chunks: Buffer[] = [];
    let size = 0;
    const done = (ended: boolean, broken = false) => {
      clearTimeout(timer);
      up.pause();
      up.off('data', data);
      up.off('end', end);
      up.off('error', broke);
      up.off('aborted', broke);
      // An error after this is the reader's to hear; one that nobody hears must not end the app.
      up.on('error', () => {});
      resolve({ bytes: Buffer.concat(chunks), ended, broken });
    };
    const data = (c: Buffer) => {
      chunks.push(c);
      size += c.length;
      if (size >= max || (event && /\n\r?\n/.test(Buffer.concat(chunks).toString('latin1')))) done(false);
    };
    const end = () => done(true);
    const broke = () => done(true, true);
    const timer = setTimeout(() => done(false), ms);
    timer.unref?.();
    up.on('data', data);
    up.once('end', end);
    up.once('error', broke);
    up.once('aborted', broke);
  });
}

function readBody(req: IncomingMessage): Promise<Buffer | undefined> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let over = false;
    req.on('data', (c: Buffer) => {
      if (over) return;
      size += c.length;
      if (size > MAX_BODY) {
        over = true;
        chunks.length = 0;
        return;
      }
      chunks.push(c);
    });
    req.once('end', () => resolve(over ? undefined : Buffer.concat(chunks)));
    req.once('error', reject);
  });
}
