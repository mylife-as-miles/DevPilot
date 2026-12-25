import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { GatewayAuthStyle } from '../../../shared/gateway';

/**
 * The gateway relay: an HTTP server on 127.0.0.1 that agents' CLIs talk to in place of a gateway.
 * Each request is passed on to the gateway as it is, streamed both ways, with three things changed:
 *
 *   - the agent's credential is a token of this run (one per gateway, 32 random bytes); the gateway's
 *     real key is added here and never reaches the agent, its environment or anything it runs;
 *   - the request goes out with the next of the gateway's authorized keys (`keyOrder`), and a key the
 *     gateway refuses (401, 403) or slows (429) before answering is set aside and the next one tried, the
 *     same request again: every key of a gateway bills the same way, so no retry changes who pays;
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

export interface RelayKey {
  id: string;
  secret: string;
}

export interface RelayTarget {
  /** The gateway's root, every path under `<root>/v1/`. */
  root: string;
  authStyle: GatewayAuthStyle;
  /** The keys in the order to try them (empty: the gateway takes requests without a key); a signed-in source's token may need a refresh first. */
  keys(): RelayKey[] | Promise<RelayKey[]>;
  /** A signed-in source (a ChatGPT plan): its token was refused, so get a new one; true when there is one to try once more. */
  renew?(keyId: string): Promise<boolean>;
  /** The request body as the target must have it (a ChatGPT plan: `store: false` on Responses), or undefined to send it as is. */
  body?(path: string, json: Record<string, unknown>): Record<string, unknown> | undefined;
  /** What the target answered, for a source that tells the person (a ChatGPT plan's usage limit). */
  status?(status: number): void;
  /** The model ids the person enabled; absent: no check. */
  models(): ReadonlySet<string> | undefined;
  /** What happened with a key: `ok` used, `refused` 401 or 403, `cooling` 429 (for `retryAfterMs`). */
  used(keyId: string, outcome: 'ok' | 'refused' | 'cooling', retryAfterMs?: number): void;
  /** The gateway answered a request for `asked` with `served`. */
  served?(asked: string, served: string): void;
  /** The gateway could not be reached. */
  unreachable?(reason: string): void;
}

export interface RelayOptions {
  resolve(gatewayId: string): RelayTarget | undefined;
  /** How long an answer may take to start (its headers), and how long a stream may stay silent. */
  headersTimeoutMs?: number;
  idleTimeoutMs?: number;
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

  constructor(private readonly opts: RelayOptions) {}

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
      let send = body;
      if (method === 'POST') {
        try {
          const json = JSON.parse(body.toString('utf8')) as Record<string, unknown>;
          if (typeof json?.model === 'string') asked = json.model;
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
      await this.forward(req, res, target, rest + url.search, send, asked);
    } catch (err) {
      relayError(res, 500, `The gateway relay failed: ${(err as Error).message}`, 'api_error');
    }
  }

  private async forward(req: IncomingMessage, res: ServerResponse, target: RelayTarget, rest: string, body: Buffer, asked: string | undefined) {
    const keys = target.authStyle === 'none' ? [] : await target.keys();
    if (target.authStyle !== 'none' && !keys.length) {
      return relayError(res, 401, target.renew ? 'This gateway is signed out: sign in again in Settings › Gateways.' : 'This gateway has no key Devpilot may use right now: add one in Settings › Gateways, or wait for a key that was rate limited.', 'authentication_error');
    }
    const attempts: (RelayKey | undefined)[] = keys.length ? keys : [undefined];
    let renewed = false;
    const headers: Record<string, string | string[]> = {};
    for (const [k, v] of Object.entries(req.headers)) if (v !== undefined && !DROP_IN.has(k.toLowerCase())) headers[k] = v;
    headers['accept-encoding'] = 'identity';
    if (body.length) headers['content-length'] = String(body.length);
    let aborted = false;
    res.once('close', () => { if (!res.writableFinished) aborted = true; });
    for (let i = 0; i < attempts.length; i++) {
      if (aborted) return;
      const key = attempts[i];
      const last = i === attempts.length - 1;
      const out = { ...headers };
      if (key && target.authStyle === 'bearer') out.authorization = `Bearer ${key.secret}`;
      if (key && target.authStyle === 'x-api-key') out['x-api-key'] = key.secret;
      let upstream: IncomingMessage;
      try {
        upstream = await this.send(`${target.root}${rest}`, req.method ?? 'POST', out, body, res);
      } catch (err) {
        if (aborted) return;
        const reason = (err as NodeJS.ErrnoException).code ?? (err as Error).message;
        target.unreachable?.(reason);
        return relayError(res, 502, `Devpilot could not reach the gateway (${reason}). Is it running?`, 'api_error');
      }
      const status = upstream.statusCode ?? 502;
      // A signed-in source's token was refused: one new token, the same request once more.
      if (key && status === 401 && target.renew && !renewed) {
        renewed = true;
        upstream.resume();
        if (await target.renew(key.id)) {
          const fresh = (await target.keys())[0];
          if (fresh && !aborted) {
            attempts.splice(i, attempts.length - i, fresh);
            i--;
            continue;
          }
        }
        return relayError(res, 401, 'The sign-in of this gateway was refused: sign in again in Settings › Gateways.', 'authentication_error');
      }
      target.status?.(status);
      if (key && (status === 401 || status === 403 || status === 429) && !last) {
        const retry = Number(upstream.headers['retry-after']);
        target.used(key.id, status === 429 ? 'cooling' : 'refused', status === 429 && Number.isFinite(retry) ? retry * 1000 : undefined);
        upstream.resume();
        continue;
      }
      if (key) target.used(key.id, status === 429 ? 'cooling' : status === 401 || status === 403 ? 'refused' : 'ok');
      const back: Record<string, string | string[]> = {};
      for (const [k, v] of Object.entries(upstream.headers)) if (v !== undefined && !DROP_OUT.has(k.toLowerCase())) back[k] = v;
      res.writeHead(status, back);
      let head = '';
      upstream.on('data', (chunk: Buffer) => {
        if (asked && head.length < 16_384) {
          head += chunk.toString('utf8');
          const served = servedModel(head);
          if (served) {
            if (!sameModel(asked, served)) this.tell(target, asked, served);
            asked = undefined;
          }
        }
      });
      upstream.once('error', () => res.destroy());
      upstream.once('aborted', () => res.destroy());
      upstream.pipe(res);
      res.once('close', () => upstream.destroy());
      return;
    }
  }

  private tell(target: RelayTarget, asked: string, served: string) {
    const key = `${target.root}\n${asked}\n${served}`;
    if (this.told.has(key)) return;
    this.told.add(key);
    target.served?.(asked, served);
  }

  private send(url: string, method: string, headers: Record<string, string | string[]>, body: Buffer, res: ServerResponse): Promise<IncomingMessage> {
    const u = new URL(url);
    const request = this.opts.request ?? (u.protocol === 'https:' ? httpsRequest : httpRequest);
    return new Promise((resolve, reject) => {
      const r = request(u, { method, headers, timeout: this.opts.idleTimeoutMs ?? 10 * 60_000 }, resolve);
      const headersTimer = setTimeout(() => r.destroy(Object.assign(new Error('no answer'), { code: 'ETIMEDOUT' })), this.opts.headersTimeoutMs ?? 10 * 60_000);
      headersTimer.unref?.();
      r.once('response', () => clearTimeout(headersTimer));
      r.once('timeout', () => r.destroy(Object.assign(new Error('silent too long'), { code: 'ETIMEDOUT' })));
      r.once('error', err => { clearTimeout(headersTimer); reject(err); });
      res.once('close', () => { if (!res.writableFinished) r.destroy(); });
      r.end(body.length ? body : undefined);
    });
  }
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
