/**
 * Sign in with ChatGPT, OpenAI's open-source flow for "open-source and locally hosted apps"
 * (developers.openai.com/siwc/token-sharing-open-source): a person's ChatGPT plan pays for what a
 * "ChatGPT plan" gateway serves. Devpilot is open source and runs on the person's own computer, the case
 * that flow is written for. Codex's own "Sign in with ChatGPT" is a different thing and stays as it is.
 *
 * - Registration: the first sign-in uses `client_id=dynamic_agent_client` with `agent_name_hint` and a
 *   stable, opaque `ext_agent_host_id` (a UUID URN, kept in `<home>/gateways/chatgpt.json` with the
 *   issued client ids: neither is a credential). The callback names the issued client id (`oaiapp_…`),
 *   which every later exchange, refresh, sign-in and revocation of that gateway uses.
 * - Authorization: PKCE (S256), a fresh `state` and OIDC `nonce`, a loopback redirect on 127.0.0.1
 *   (port 1455, another when it is taken: only the port may vary), scopes `openid profile email` and
 *   `offline_access resource.invoke chatgpt.tokens.use.direct`, `resource=https://api.openai.com/v1`.
 *   Plan usage is granted only when the token answer's `scope` holds `chatgpt.tokens.use.direct`.
 * - Tokens: the record (access, refresh and ID token) lives in the secret store (`secrets.ts`: the
 *   system's, or memory only), never in a file of its own, a log, a URL or an agent's environment: the
 *   relay puts the access token on each request. Refreshes are serialized per gateway (the refresh token
 *   rotates); an unusable refresh token signs the gateway out and keeps the issued client id; a
 *   temporary failure keeps everything. Sign-out revokes the refresh token.
 * - The ID token comes straight from the token endpoint over TLS, so its claims are checked (issuer,
 *   audience, expiry, nonce) and its signature is not (OpenID Connect Core 3.1.3.7, point 6).
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { writeDurableSync } from '../../util/durable';
import type { GatewaySecrets } from './secrets';

export const CHATGPT_AUTH = {
  issuer: 'https://auth.openai.com',
  authorize: 'https://auth.openai.com/api/accounts/authorize',
  token: 'https://auth.openai.com/api/accounts/oauth/token',
  config: 'https://auth.openai.com/.well-known/openid-configuration',
  resource: 'https://api.openai.com/v1',
  /** Where plan usage is served (Responses and the model catalog under `/v1/`). */
  api: 'https://api.openai.com',
  firstClient: 'dynamic_agent_client',
  scopes: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct',
  planScope: 'chatgpt.tokens.use.direct',
  /** The app's name at registration; Codex's `clientInfo.name` for these accounts matches it. */
  agentName: 'devpilot',
  port: 1455,
};
export type ChatGptEndpoints = typeof CHATGPT_AUTH;

/** What Settings shows of a ChatGPT sign-in. */
export interface ChatGptView {
  state: 'in' | 'out' | 'signing-in';
  email?: string;
  /** Plan usage was not granted (the sign-in holds without it). */
  noPlan?: boolean;
  problem?: string;
  /** The sign-in page to open while signing in. */
  url?: string;
}

interface TokenRecord {
  email?: string;
  subject?: string;
  client_id: string;
  id_token?: string;
  access_token: string;
  refresh_token?: string;
  expires_at: number;
  scopes: string[];
  saved_at: number;
}

interface Registry {
  hostId: string;
  clients: Record<string, string>;
}

interface Pending {
  server: Server;
  url: string;
  state: string;
  nonce: string;
  verifier: string;
  redirect: string;
  clientId: string;
  timer: NodeJS.Timeout;
  done: Promise<ChatGptView>;
}

const RECORD_MAX = 64 * 1024;
const SIGN_IN_MS = 10 * 60_000;
/** A token this close to its end is refreshed before use. */
const EARLY_MS = 2 * 60_000;
const UNUSABLE = new Set(['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused']);

const b64url = (b: Buffer) => b.toString('base64url');

/** The claims of a JWT, unverified (see the header: checked claim by claim where it matters). */
export function jwtClaims(token: string | undefined): Record<string, unknown> {
  const part = token?.split('.')[1];
  if (!part) return {};
  try {
    const json = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return json && typeof json === 'object' ? (json as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export class ChatGptSignIn {
  private readonly file: string;
  private readonly pending = new Map<string, Pending>();
  private readonly refreshing = new Map<string, Promise<string | undefined>>();
  private readonly problems = new Map<string, string>();
  private readonly endpoints: ChatGptEndpoints;

  constructor(
    dir: string,
    private readonly secrets: GatewaySecrets,
    private readonly opts: { fetch?: typeof fetch; endpoints?: Partial<ChatGptEndpoints>; changed(gatewayId: string): void; log(...args: unknown[]): void },
  ) {
    this.file = path.join(dir, 'gateways', 'chatgpt.json');
    this.endpoints = { ...CHATGPT_AUTH, ...opts.endpoints };
  }

  /** The API root the relay sends a ChatGPT plan's requests to. */
  get api() {
    return this.endpoints.api;
  }

  static recordId(gatewayId: string) {
    return `chatgpt:${gatewayId}`;
  }

  private get fetch() {
    return this.opts.fetch ?? fetch;
  }

  // ── what the window sees ──

  view(gatewayId: string): ChatGptView {
    const p = this.pending.get(gatewayId);
    return p ? { state: 'signing-in', url: p.url } : this.account(gatewayId);
  }

  /** The sign-in the account runs on: what is held, whatever sign-in is under way beside it. */
  account(gatewayId: string): ChatGptView {
    const rec = this.record(gatewayId);
    const problem = this.problems.get(gatewayId);
    if (!rec) return { state: 'out', ...(problem ? { problem } : {}) };
    return { state: 'in', ...(rec.email ? { email: rec.email } : {}), ...(rec.scopes.includes(this.endpoints.planScope) ? {} : { noPlan: true }), ...(problem ? { problem } : {}) };
  }

  /** Signed in with plan usage granted. */
  usable(gatewayId: string): boolean {
    const rec = this.record(gatewayId);
    return !!rec && rec.scopes.includes(this.endpoints.planScope);
  }

  // ── signing in ──

  /** Opens the loopback listener and answers the sign-in page's address; `done` settles with the outcome. */
  async begin(gatewayId: string): Promise<{ url: string; done: Promise<ChatGptView> }> {
    this.cancel(gatewayId);
    const reg = this.registry();
    const issued = reg.clients[gatewayId];
    const rec = this.record(gatewayId);
    const verifier = b64url(randomBytes(32));
    const challenge = b64url(createHash('sha256').update(verifier).digest());
    const state = b64url(randomBytes(24));
    const nonce = b64url(randomBytes(24));
    let finish!: (v: ChatGptView) => void;
    const done = new Promise<ChatGptView>(r => (finish = r));
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname !== '/auth/callback') return res.writeHead(404).end();
      void this.callback(gatewayId, url).then(outcome => {
        const ok = outcome.state === 'in' && !outcome.problem;
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end(page(ok ? 'Signed in to ChatGPT. You can close this tab and go back to Devpilot.' : `Devpilot was not signed in${outcome.problem ? `: ${outcome.problem}` : '.'}`));
        finish(outcome);
      });
    });
    const port = await listen(server, this.endpoints.port);
    const redirect = `http://127.0.0.1:${port}/auth/callback`;
    const params = new URLSearchParams({
      client_id: issued ?? this.endpoints.firstClient,
      ...(issued ? {} : { agent_name_hint: this.endpoints.agentName }),
      ext_agent_host_id: reg.hostId,
      ...(issued && rec?.email ? { login_hint: rec.email } : {}),
      response_type: 'code',
      redirect_uri: redirect,
      scope: this.endpoints.scopes,
      resource: this.endpoints.resource,
      state,
      nonce,
      code_challenge_method: 'S256',
      code_challenge: challenge,
    });
    const url = `${this.endpoints.authorize}?${params}`;
    const timer = setTimeout(() => {
      this.problems.set(gatewayId, 'The sign-in was not finished in ten minutes.');
      this.cancel(gatewayId);
      finish(this.view(gatewayId));
    }, SIGN_IN_MS);
    timer.unref?.();
    this.pending.set(gatewayId, { server, url, state, nonce, verifier, redirect, clientId: issued ?? '', timer, done });
    this.problems.delete(gatewayId);
    this.opts.changed(gatewayId);
    return { url, done };
  }

  cancel(gatewayId: string) {
    const p = this.pending.get(gatewayId);
    if (!p) return;
    this.pending.delete(gatewayId);
    clearTimeout(p.timer);
    p.server.close();
    p.server.closeAllConnections?.();
    this.opts.changed(gatewayId);
  }

  private async callback(gatewayId: string, url: URL): Promise<ChatGptView> {
    const p = this.pending.get(gatewayId);
    if (!p) return { state: 'out', problem: 'This sign-in was cancelled.' };
    const q = url.searchParams;
    if (q.get('state') !== p.state) return { state: 'out', problem: 'The answer did not belong to this sign-in.' };
    // Taken once: the listener closes after the browser has its page.
    this.pending.delete(gatewayId);
    clearTimeout(p.timer);
    setTimeout(() => p.server.close(), 50).unref?.();
    const error = q.get('error');
    if (error) {
      this.problems.set(gatewayId, error === 'access_denied' ? 'The sign-in was declined.' : `ChatGPT answered ${clean(error)}.`);
      this.opts.changed(gatewayId);
      return this.view(gatewayId);
    }
    const code = q.get('code');
    const clientId = p.clientId || q.get('client_id') || '';
    if (!code || !clientId) {
      this.problems.set(gatewayId, 'ChatGPT sent no code back.');
      this.opts.changed(gatewayId);
      return this.view(gatewayId);
    }
    try {
      const answer = await this.tokenRequest({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: p.verifier, redirect_uri: p.redirect, resource: this.endpoints.resource });
      if (!answer.ok) throw new Error(answer.code === 'invalid_grant' ? 'the code was refused; sign in again' : `the token request failed (${answer.code ?? answer.status})`);
      const t = answer.body;
      const claims = jwtClaims(t.id_token);
      const now = Date.now() / 1000;
      if (claims.iss !== this.endpoints.issuer) throw new Error('the sign-in came from another issuer');
      const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
      if (!aud.includes(clientId)) throw new Error('the sign-in was for another app');
      if (typeof claims.exp === 'number' && claims.exp < now) throw new Error('the sign-in had already expired');
      if (claims.nonce !== p.nonce) throw new Error('the sign-in did not match this request');
      const reg = this.registry();
      reg.clients[gatewayId] = clientId;
      this.saveRegistry(reg);
      this.store(gatewayId, {
        ...(typeof claims.email === 'string' ? { email: claims.email } : {}),
        ...(typeof claims.sub === 'string' ? { subject: claims.sub } : {}),
        client_id: clientId,
        ...(t.id_token ? { id_token: t.id_token } : {}),
        access_token: t.access_token,
        ...(t.refresh_token ? { refresh_token: t.refresh_token } : {}),
        expires_at: Date.now() + Math.max(60, Number(t.expires_in) || 3600) * 1000,
        scopes: String(t.scope ?? '').split(/\s+/).filter(Boolean),
        saved_at: Date.now(),
      });
      this.problems.delete(gatewayId);
    } catch (err) {
      this.problems.set(gatewayId, `Devpilot could not finish the sign-in: ${(err as Error).message}.`);
    }
    this.opts.changed(gatewayId);
    return this.view(gatewayId);
  }

  // ── tokens ──

  /** A current access token for the relay, refreshed first when it is near its end; nothing when signed out. */
  token(gatewayId: string, force = false): Promise<string | undefined> {
    const rec = this.record(gatewayId);
    if (!rec) return Promise.resolve(undefined);
    if (!force && rec.expires_at - EARLY_MS > Date.now()) return Promise.resolve(rec.access_token);
    const running = this.refreshing.get(gatewayId);
    if (running) return running;
    const run = this.refresh(gatewayId, rec).finally(() => this.refreshing.delete(gatewayId));
    this.refreshing.set(gatewayId, run);
    return run;
  }

  private async refresh(gatewayId: string, rec: TokenRecord): Promise<string | undefined> {
    const still = rec.expires_at > Date.now() ? rec.access_token : undefined;
    if (!rec.refresh_token) return still;
    let answer: Awaited<ReturnType<ChatGptSignIn['tokenRequest']>>;
    try {
      answer = await this.tokenRequest({ grant_type: 'refresh_token', client_id: rec.client_id, refresh_token: rec.refresh_token, resource: this.endpoints.resource });
    } catch (err) {
      this.opts.log('[gateway] ChatGPT refresh did not reach OpenAI:', (err as Error).message);
      return still;
    }
    if (answer.ok) {
      const t = answer.body;
      this.store(gatewayId, {
        ...rec,
        access_token: t.access_token,
        ...(t.refresh_token ? { refresh_token: t.refresh_token } : {}),
        ...(t.id_token ? { id_token: t.id_token } : {}),
        expires_at: Date.now() + Math.max(60, Number(t.expires_in) || 3600) * 1000,
        ...(t.scope ? { scopes: String(t.scope).split(/\s+/).filter(Boolean) } : {}),
        saved_at: Date.now(),
      });
      if (this.problems.delete(gatewayId)) this.opts.changed(gatewayId);
      return t.access_token;
    }
    if (answer.code && UNUSABLE.has(answer.code)) {
      // The sign-in is over (disconnected in ChatGPT, expired, or used elsewhere): the issued client id stays.
      this.secrets.remove(ChatGptSignIn.recordId(gatewayId));
      this.problems.set(gatewayId, 'ChatGPT ended this sign-in. Sign in with ChatGPT again.');
      this.opts.changed(gatewayId);
      return undefined;
    }
    if (answer.code === 'invalid_client') {
      this.problems.set(gatewayId, 'OpenAI no longer knows this registration. Sign out and sign in with ChatGPT again.');
      this.opts.changed(gatewayId);
    }
    return still;
  }

  /** Signs out: revokes the refresh token at OpenAI (best effort, a couple of tries) and forgets the tokens. */
  async signOut(gatewayId: string): Promise<void> {
    this.cancel(gatewayId);
    const rec = this.record(gatewayId);
    this.secrets.remove(ChatGptSignIn.recordId(gatewayId));
    this.problems.delete(gatewayId);
    this.opts.changed(gatewayId);
    if (!rec?.refresh_token) return;
    try {
      const config = (await (await this.fetch(this.endpoints.config, { signal: AbortSignal.timeout(10_000) })).json()) as { revocation_endpoint?: unknown };
      // The refresh token goes only over https, or to the configuration's own origin (a test's server).
      const rev = typeof config.revocation_endpoint === 'string' ? config.revocation_endpoint : '';
      const endpoint = rev && (rev.startsWith('https://') || new URL(rev).origin === new URL(this.endpoints.config).origin) ? rev : '';
      if (!endpoint) return;
      for (let i = 0; i < 3; i++) {
        const res = await this.fetch(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token: rec.refresh_token, token_type_hint: 'refresh_token', client_id: rec.client_id }),
          signal: AbortSignal.timeout(10_000),
        }).catch(() => undefined);
        if (res && res.status < 500) return;
        await new Promise(r => setTimeout(r, 500 * 2 ** i));
      }
    } catch (err) {
      this.opts.log('[gateway] ChatGPT sign-out could not reach OpenAI:', (err as Error).message);
    }
  }

  /** A gateway removed: its sign-in, registration and listener go with it. */
  async forget(gatewayId: string) {
    await this.signOut(gatewayId);
    const reg = this.registry();
    if (reg.clients[gatewayId]) {
      delete reg.clients[gatewayId];
      this.saveRegistry(reg);
    }
  }

  dispose() {
    for (const id of [...this.pending.keys()]) this.cancel(id);
  }

  // ── storage ──

  private record(gatewayId: string): TokenRecord | undefined {
    const raw = this.secrets.get(ChatGptSignIn.recordId(gatewayId));
    if (!raw) return undefined;
    try {
      const rec = JSON.parse(raw) as TokenRecord;
      return rec && typeof rec.access_token === 'string' && typeof rec.client_id === 'string' ? { ...rec, scopes: Array.isArray(rec.scopes) ? rec.scopes : [] } : undefined;
    } catch {
      return undefined;
    }
  }

  private store(gatewayId: string, rec: TokenRecord) {
    this.secrets.put(ChatGptSignIn.recordId(gatewayId), JSON.stringify(rec), RECORD_MAX);
  }

  private registry(): Registry {
    try {
      if (existsSync(this.file)) {
        const json = JSON.parse(readFileSync(this.file, 'utf8')) as Registry;
        if (typeof json?.hostId === 'string' && json.hostId.startsWith('urn:uuid:')) return { hostId: json.hostId, clients: json.clients && typeof json.clients === 'object' ? json.clients : {} };
      }
    } catch {
      // A new host id: OpenAI sees a new host, nothing breaks.
    }
    const reg = { hostId: `urn:uuid:${randomUUID()}`, clients: {} };
    this.saveRegistry(reg);
    return reg;
  }

  private saveRegistry(reg: Registry) {
    mkdirSync(path.dirname(this.file), { recursive: true });
    writeDurableSync(this.file, JSON.stringify(reg, null, 1), { mode: 0o600 });
  }

  private async tokenRequest(form: Record<string, string>): Promise<{ ok: true; body: { access_token: string; refresh_token?: string; id_token?: string; expires_in?: number; scope?: string } } | { ok: false; status: number; code?: string }> {
    const res = await this.fetch(this.endpoints.token, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams(form),
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text().catch(() => '');
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // Not JSON: the status speaks.
    }
    if (res.status === 200 && typeof json.access_token === 'string') return { ok: true, body: json as { access_token: string } };
    const err = json.error;
    const code = typeof err === 'string' ? err : err && typeof err === 'object' && typeof (err as { code?: unknown }).code === 'string' ? String((err as { code: string }).code) : undefined;
    return { ok: false, status: res.status, ...(code ? { code: clean(code) } : {}) };
  }
}

const clean = (s: string) => s.replace(/[^\w.-]/g, '').slice(0, 64);

function listen(server: Server, port: number): Promise<number> {
  const at = (p: number) =>
    new Promise<number>((resolve, reject) => {
      server.once('error', reject);
      server.listen(p, '127.0.0.1', () => {
        server.off('error', reject);
        resolve((server.address() as AddressInfo).port);
      });
    });
  return at(port).catch(() => at(0));
}

function page(text: string) {
  const safe = text.replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!);
  return `<!doctype html><meta charset="utf-8"><title>Devpilot</title><body style="font:15px system-ui;background:#111;color:#eee;display:grid;place-items:center;height:100vh;margin:0"><p>${safe}</p></body>`;
}
