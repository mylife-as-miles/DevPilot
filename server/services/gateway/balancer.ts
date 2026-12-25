import { createHash } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';

/**
 * The gateway balancer: which key, on which server, takes the next request. Pure (the clock and the
 * jitter are handed in), used by the relay (`relay.ts`), read by Settings through `look()`.
 *
 * An agent is not a crowd of small strangers, so the usual answer (take turns) is the wrong one. A turn
 * sends the whole conversation again, and the provider reads it from its prompt cache at a fraction of
 * the price and time, but only for the organization that wrote the cache (Anthropic, OpenAI). So:
 *
 *   1. A conversation has a home: the key it first ran on, for as long as a cache could still be there
 *      (`HOME_MS`). It leaves only when it must: the key is refused, spent or told to wait longer than a
 *      few seconds, or its server is down. It then has a new home and does not go back.
 *   2. A conversation without a home goes where it waits least: the least work of the last minute in
 *      tokens for what the key may take (its limit, as the provider's own headers say it), with room
 *      left for this request, on the server that answers soonest. Everything is known here (there is
 *      one balancer), so the best is taken, not the better of two drawn at random.
 *   3. Limits are read before they are hit: the provider's rate limit headers say what is left and when it
 *      comes back. They hold per key and per model, so a key that is full for one model still serves another.
 *   4. A server that fails is left alone, for longer each time (`BREAK_MS`, doubled), then one request
 *      tries it; the others go on elsewhere until that one succeeds.
 *
 * It never picks a model, and never a route the person did not put there.
 */

/** One way to send a request: a key (or none) at a server. */
export interface Route {
  /** Unique among a target's routes: the server and the key. */
  id: string;
  /** What fails together: one address. */
  server: string;
}

/** Why a route is not used now. `limit` it was told to wait, `spent` no credit left, `denied` this model is not for this key. */
export type RestWhy = 'limit' | 'spent' | 'denied';

/** What an answer that is no answer says about its route. `request`: the request's own fault, nobody else would do better. */
export type Verdict =
  | { kind: 'limit'; ms?: number }
  | { kind: 'spent' }
  | { kind: 'refused' }
  | { kind: 'denied' }
  /** `dead`: it could not be reached at all. */
  | { kind: 'server'; dead?: boolean }
  | { kind: 'request' };

export interface LimitWindow {
  of: 'requests' | 'tokens';
  limit: number;
  left: number;
  resetAt: number;
}

export type Pick<R extends Route> =
  | { route: R; kept: boolean }
  /** Every route waits: the first is free at `until`; `sure` when the provider said so. */
  | { route?: undefined; soonest: R; until: number; sure: boolean };

/** How long a conversation keeps its home without a request: the longest a cache is kept for an hour's price. */
export const HOME_MS = 60 * 60_000;
/** In a fixed order, a conversation on a later route goes back to an earlier one after this pause (a five-minute cache is gone). */
export const ORDER_HOME_MS = 5 * 60_000;
/** A home that is free again within this is waited for: cheaper than reading the whole conversation again elsewhere. */
export const STAY_MS = 5_000;
/** Conversations smaller than this do not wait: reading them again costs next to nothing. */
export const STAY_TOKENS = 8_000;
const LIMIT_MS = 5_000;
const LIMIT_MAX_MS = 60 * 60_000;
const SPENT_MS = 15 * 60_000;
const DENIED_MS = 60 * 60_000;
export const BREAK_MS = 1_000;
export const BREAK_MAX_MS = 60_000;
/** Server errors in a row before it is left alone (a connection that fails counts at once). */
const BREAK_AFTER = 3;
/** The load of a key falls to a third in this time: a minute, as the providers count. */
const LOAD_MS = 60_000;
const ACTIVE_MS = 5 * 60_000;
const MAX_HOMES = 4_000;

interface Rest {
  until: number;
  why: RestWhy;
  sure: boolean;
  /** When it was learned: an answer that began before it says nothing against it. */
  at: number;
  /** Limits in a row, each guess longer than the last. */
  strikes: number;
}

interface RouteState {
  busy: number;
  load: number;
  loadAt: number;
  lastUsedAt?: number;
  /** Rests and limits per model ('' holds for the whole key). */
  rests: Map<string, Rest>;
  limits: Map<string, LimitWindow[]>;
  /** The organization its answers name: keys of one share its limits. */
  org?: string;
}

interface ServerState {
  fails: number;
  until: number;
  trying: boolean;
  /** Time to the first word, smoothed. */
  ms?: number;
}

export interface RouteLook {
  busy: number;
  chats: number;
  lastUsedAt?: number;
  /** It rests: for one model, or (no `model`) altogether. */
  rest?: { until: number; why: RestWhy; model?: string };
  /** The share left of its tightest limit, 0 to 1, when the provider says. */
  room?: number;
  org?: string;
}

export interface ServerLook {
  /** Left alone until then. */
  downUntil?: number;
  ms?: number;
}

/** A request under way on a route: `end` exactly once (later calls do nothing). */
export interface Flight {
  /** The first word arrived. */
  answered(): void;
  end(how: 'ok' | 'gone' | Verdict): void;
}

export interface Ask {
  /** The person's gateway: conversations of one never mix with another's. */
  target: string;
  conversation?: string;
  model?: string;
  /** About how many tokens it sends. */
  tokens: number;
  /** The routes in the person's order: take the first that is free, not the least busy. */
  ordered?: boolean;
}

export class Balancer {
  private readonly routes = new Map<string, RouteState>();
  private readonly servers = new Map<string, ServerState>();
  /** Where each conversation lives, oldest use first (a Map keeps the order of insertion). */
  private readonly homes = new Map<string, { route: string; at: number }>();

  constructor(private readonly now: () => number = Date.now, private readonly random: () => number = Math.random) {}

  /** The route for a request, among those not tried yet for it; a home that rests is waited for up to `stayMs`. */
  pick<R extends Route>(ask: Ask, routes: readonly R[], tried: ReadonlySet<string> = new Set(), stayMs = STAY_MS): Pick<R> | undefined {
    const now = this.now();
    const model = ask.model ?? '';
    const home = this.home(ask, now);
    // Its own key is free in a moment: wait for the cache that is there.
    const away = home && stayMs > 0 && ask.tokens >= STAY_TOKENS ? routes.find(r => r.id === home) : undefined;
    const pause = away && !this.down(away, now) ? this.rest(away, model, now) : undefined;
    if (away && pause?.why === 'limit' && pause.sure && pause.until - now <= stayMs) return { soonest: away, until: pause.until, sure: true };
    const left = routes.filter(r => !tried.has(r.id));
    if (!left.length) return undefined;
    const free = left.filter(r => !this.rest(r, model, now) && !this.down(r, now));
    const stay = home && free.find(r => r.id === home);
    if (stay) return { route: stay, kept: true };
    if (free.length) return { route: ask.ordered ? free[0] : this.best(free, ask, now), kept: false };
    // Nothing is free. What is only thought to be bad (a server that failed, no credit, no access) is worth
    // asking again, since refusing helps nobody; what was told to wait is waited for.
    const waits = left.map(r => ({ r, rest: this.rest(r, model, now) }));
    const again = waits.filter(w => w.rest?.why !== 'limit' && !this.servers.get(w.r.server)?.trying);
    if (again.length) return { route: again.sort((a, b) => this.freeAt(a.r, model, now) - this.freeAt(b.r, model, now))[0].r, kept: false };
    const limited = waits.filter(w => w.rest?.why === 'limit');
    if (!limited.length) return { route: left[0], kept: false };
    const first = limited.sort((a, b) => a.rest!.until - b.rest!.until)[0];
    return { soonest: first.r, until: first.rest!.until, sure: first.rest!.sure };
  }

  /** A request goes out on a route; the conversation lives there once it is answered. */
  begin(ask: Ask, route: Route): Flight {
    const started = this.now();
    const s = this.state(route.id);
    s.busy++;
    s.load = this.loadOf(s, started) + ask.tokens;
    s.loadAt = started;
    s.lastUsedAt = started;
    const server = this.server(route.server);
    if (server.fails && server.until <= started) server.trying = true;
    const tried = server.trying;
    let first = false;
    let done = false;
    return {
      answered: () => {
        if (first || done) return;
        first = true;
        const ms = this.now() - started;
        // A count or a listing says nothing about how long an answer takes.
        if (ask.tokens > 0) server.ms = server.ms === undefined ? ms : server.ms * 0.8 + ms * 0.2;
        this.up(server);
        if (ask.conversation) {
          const key = homeKey(ask);
          this.homes.delete(key);
          this.homes.set(key, { route: route.id, at: started });
          if (this.homes.size > MAX_HOMES) this.homes.delete(this.homes.keys().next().value!);
        }
        // Whatever was wrong with this key before this request began is over.
        for (const m of [ask.model ?? '', '']) if ((s.rests.get(m)?.at ?? Infinity) <= started) s.rests.delete(m);
      },
      end: how => {
        if (done) return;
        done = true;
        s.busy--;
        const now = this.now();
        if (tried) server.trying = false;
        const model = ask.model ?? '';
        if (how === 'gone' || how === 'ok') return;
        if (how.kind === 'server') this.fail(server, now, !!how.dead);
        else this.up(server);
        if (how.kind === 'limit') this.wait(s, model, now, how.ms);
        else if (how.kind === 'spent') s.rests.set('', { until: now + SPENT_MS, why: 'spent', sure: false, at: now, strikes: 0 });
        else if (how.kind === 'denied') s.rests.set(model, { until: now + DENIED_MS, why: 'denied', sure: false, at: now, strikes: 0 });
        // A refusal was no work.
        s.load = Math.max(0, this.loadOf(s, now) - ask.tokens);
        s.loadAt = now;
      },
    };
  }

  /** The route a conversation lives on now, if any. */
  homeOf(ask: Ask): string | undefined {
    return this.home(ask, this.now());
  }

  /** What an answer's headers say is left on this key for this model. */
  learn(route: Route, model: string | undefined, headers: IncomingHttpHeaders) {
    const windows = readLimits(headers, this.now());
    const s = this.state(route.id);
    if (windows.length) s.limits.set(model ?? '', windows);
    const org = header(headers, 'anthropic-organization-id') ?? header(headers, 'openai-organization');
    if (org) s.org = org;
  }

  look(routeId: string): RouteLook {
    const now = this.now();
    const s = this.routes.get(routeId);
    let chats = 0;
    for (const h of this.homes.values()) if (h.route === routeId && now - h.at < ACTIVE_MS) chats++;
    if (!s) return { busy: 0, chats };
    const rests = [...s.rests].filter(([, r]) => r.until > now).sort((a, b) => Number(!!a[0]) - Number(!!b[0]) || b[1].until - a[1].until);
    const rooms = [...s.limits.values()].flat().filter(w => w.resetAt > now && w.limit > 0).map(w => w.left / w.limit);
    return {
      busy: s.busy,
      chats,
      ...(s.lastUsedAt ? { lastUsedAt: s.lastUsedAt } : {}),
      ...(rests.length ? { rest: { until: rests[0][1].until, why: rests[0][1].why, ...(rests[0][0] ? { model: rests[0][0] } : {}) } } : {}),
      ...(rooms.length ? { room: Math.max(0, Math.min(1, ...rooms)) } : {}),
      ...(s.org ? { org: s.org } : {}),
    };
  }

  lookServer(server: string): ServerLook {
    const s = this.servers.get(server);
    if (!s) return {};
    return { ...(s.until > this.now() ? { downUntil: s.until } : {}), ...(s.ms !== undefined ? { ms: Math.round(s.ms) } : {}) };
  }

  /** A key was edited or removed: nothing that was known of it holds. */
  forget(routeId: string) {
    this.routes.delete(routeId);
    for (const [k, h] of this.homes) if (h.route === routeId) this.homes.delete(k);
  }

  forgetServer(server: string) {
    this.servers.delete(server);
  }

  // ── inside ──

  private state(id: string): RouteState {
    let s = this.routes.get(id);
    if (!s) this.routes.set(id, (s = { busy: 0, load: 0, loadAt: 0, rests: new Map(), limits: new Map() }));
    return s;
  }

  private server(id: string): ServerState {
    let s = this.servers.get(id);
    if (!s) this.servers.set(id, (s = { fails: 0, until: 0, trying: false }));
    return s;
  }

  private home(ask: Ask, now: number): string | undefined {
    if (!ask.conversation) return undefined;
    const key = homeKey(ask);
    const h = this.homes.get(key);
    if (!h) return undefined;
    if (now - h.at <= (ask.ordered ? ORDER_HOME_MS : HOME_MS)) return h.route;
    this.homes.delete(key);
    return undefined;
  }

  private rest(route: Route, model: string, now: number): Rest | undefined {
    const s = this.routes.get(route.id);
    if (!s) return undefined;
    const rests = [s.rests.get(''), s.rests.get(model)].filter((r): r is Rest => !!r && r.until > now);
    if (rests.length) return rests.sort((a, b) => b.until - a.until)[0];
    // No request left until the window opens again: asking now would only be refused.
    const out = s.limits.get(model)?.find(w => w.of === 'requests' && w.left <= 0 && w.resetAt > now);
    return out ? { until: out.resetAt, why: 'limit', sure: true, at: 0, strikes: 0 } : undefined;
  }

  private down(route: Route, now: number): boolean {
    const s = this.servers.get(route.server);
    return !!s && (s.until > now || s.trying);
  }

  private freeAt(route: Route, model: string, now: number): number {
    return Math.max(this.rest(route, model, now)?.until ?? 0, this.servers.get(route.server)?.until ?? 0);
  }

  private loadOf(s: RouteState, now: number): number {
    return s.load * Math.exp(-(now - s.loadAt) / LOAD_MS);
  }

  private best<R extends Route>(free: readonly R[], ask: Ask, now: number): R {
    const model = ask.model ?? '';
    // An organization that just said it is at this model's limit says so for all of its keys.
    const full = new Set([...this.routes.values()].filter(s => s.org && s.rests.get(model)?.why === 'limit' && s.rests.get(model)!.until > now).map(s => s.org));
    const seen = free.map(r => {
      const s = this.routes.get(r.id);
      const windows = (s?.limits.get(model) ?? []).filter(w => w.limit > 0);
      const open = windows.filter(w => w.resetAt > now);
      const tokens = windows.filter(w => w.of === 'tokens');
      return {
        r,
        load: s ? this.loadOf(s, now) : 0,
        used: s?.lastUsedAt ?? 0,
        takes: tokens.length ? Math.min(...tokens.map(w => w.limit)) : undefined,
        room: open.length ? Math.max(0, Math.min(...open.map(w => w.left / w.limit))) : 1,
        fits: !(s?.org && full.has(s.org)) && open.every(w => (w.of === 'tokens' ? w.left >= Math.min(ask.tokens, w.limit) : w.left > 0)),
        ms: this.servers.get(r.server)?.ms,
      };
    });
    const fitting = seen.filter(x => x.fits);
    const among = fitting.length ? fitting : seen;
    // A key whose limit is not known is taken for an average one; a server never timed for the quickest.
    const known = among.map(x => x.takes).filter((t): t is number => t !== undefined);
    const average = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 1;
    const quickest = Math.max(1, Math.min(...among.map(x => x.ms ?? Infinity)));
    const cost = (x: (typeof among)[number]) => {
      const share = (x.load + Math.max(1, ask.tokens)) / ((x.takes ?? average) / average);
      const slow = x.ms === undefined ? 1 : Math.min(8, Math.max(1, x.ms / quickest));
      return (share * slow) / Math.max(0.05, x.room);
    };
    return among.map((x, i) => ({ x, i, c: cost(x) })).sort((a, b) => a.c - b.c || a.x.used - b.x.used || a.i - b.i)[0].x.r;
  }

  private wait(s: RouteState, model: string, now: number, ms: number | undefined) {
    const strikes = (s.rests.get(model)?.strikes ?? 0) + 1;
    const sure = ms !== undefined;
    const pause = sure ? Math.min(Math.max(ms, 250), LIMIT_MAX_MS) : this.spread(Math.min(LIMIT_MS * 2 ** (strikes - 1), 5 * 60_000));
    s.rests.set(model, { until: now + pause, why: 'limit', sure, at: now, strikes });
  }

  private fail(server: ServerState, now: number, dead: boolean) {
    server.trying = false;
    server.fails++;
    const over = dead ? server.fails : server.fails - BREAK_AFTER + 1;
    if (over > 0) server.until = now + this.spread(Math.min(BREAK_MS * 2 ** (over - 1), BREAK_MAX_MS));
  }

  /** It answers: whatever was wrong is over, for everyone who waited on this one try. */
  private up(server: ServerState) {
    server.fails = 0;
    server.until = 0;
    server.trying = false;
  }

  /** Between half and all of a pause, so what stopped together does not start together. */
  private spread(ms: number) {
    return Math.round(ms * (0.5 + this.random() / 2));
  }
}

const homeKey = (ask: Ask) => `${ask.target}\n${ask.model ?? ''}\n${ask.conversation}`;

// ── reading a request ──

const header = (headers: IncomingHttpHeaders, name: string): string | undefined => {
  const v = headers[name];
  const s = Array.isArray(v) ? v[0] : v;
  return s?.trim() ? s.trim().slice(0, 200) : undefined;
};

/** The headers an agent names its conversation in. */
const SESSION_HEADERS = ['x-claude-code-session-id', 'session-id', 'session_id', 'thread-id', 'conversation_id', 'x-session-id', 'x-session-affinity'];

/**
 * Which conversation a request belongs to: what the agent says (Claude Code's and Codex's session headers,
 * the cache key or the user id in the body), else how the conversation begins, which every later turn
 * repeats. A sub-agent is a conversation of its own (its context is), so a busy chat's helpers spread out.
 */
export function conversationOf(headers: IncomingHttpHeaders, json: Record<string, unknown>): string | undefined {
  const said = SESSION_HEADERS.map(h => header(headers, h)).find(Boolean);
  const helper = header(headers, 'x-claude-code-agent-id');
  if (said) return helper ? `${said}/${helper}` : said;
  if (typeof json.prompt_cache_key === 'string' && json.prompt_cache_key) return json.prompt_cache_key.slice(0, 200);
  const user = json.metadata && typeof json.metadata === 'object' ? (json.metadata as Record<string, unknown>).user_id : undefined;
  if (typeof user === 'string' && /session/i.test(user)) return digest(user);
  const rows = Array.isArray(json.messages) ? json.messages : Array.isArray(json.input) ? json.input : undefined;
  const first = rows?.find(r => {
    const role = (r as { role?: unknown } | null)?.role;
    return role === 'user' || role === undefined;
  });
  if (first === undefined && typeof json.input !== 'string') return undefined;
  // Not the system prompt: some clients write the time or a counter in it.
  return digest(JSON.stringify(first ?? json.input).slice(0, 20_000));
}

const digest = (s: string) => createHash('sha256').update(s).digest('base64url').slice(0, 24);

/**
 * About how many tokens a body sends: a token is about four bytes of text, and a picture or a file in
 * base64 costs a little whatever its size.
 */
export function tokensOf(body: Buffer): number {
  let bytes = body.length;
  let blobs = 0;
  for (const mark of ['"data":"', ';base64,']) {
    let at = 0;
    while (blobs < 200 && (at = body.indexOf(mark, at)) !== -1) {
      const from = at + mark.length;
      const to = body.indexOf('"', from);
      if (to === -1) break;
      if (to - from > 2_000) {
        bytes -= to - from;
        blobs++;
      }
      at = to;
    }
  }
  return Math.ceil(bytes / 4) + blobs * 1_500;
}

// ── reading an answer ──

/** A reset as the providers write it: a date, "6m0s", "120ms", seconds from now, or a time since 1970. */
export function readReset(value: string | undefined, now: number): number | undefined {
  if (!value) return undefined;
  const v = value.trim();
  if (/^\d+(\.\d+)?$/.test(v)) {
    const n = Number(v);
    return n > 1e11 ? n : n > 1e9 ? n * 1000 : now + n * 1000;
  }
  if (/^(\d+(\.\d+)?(ms|s|m|h|d))+$/.test(v)) {
    const unit: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
    let sum = 0;
    for (const m of v.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h|d)/g)) sum += Number(m[1]) * unit[m[2]];
    return now + sum;
  }
  const date = Date.parse(v);
  return Number.isNaN(date) ? undefined : date;
}

const WINDOWS: { of: LimitWindow['of']; name: (part: 'limit' | 'remaining' | 'reset') => string }[] = [
  ...(['requests', 'tokens', 'input-tokens', 'output-tokens'] as const).map(w => ({
    of: w === 'requests' ? ('requests' as const) : ('tokens' as const),
    name: (part: string) => `anthropic-ratelimit-${w}-${part}`,
  })),
  ...(['requests', 'tokens'] as const).map(w => ({ of: w, name: (part: string) => `x-ratelimit-${part}-${w}` })),
  { of: 'requests', name: part => `x-ratelimit-${part}` },
];

/** The rate limit windows an answer's headers tell of, Anthropic's and OpenAI's spelling and the plain one. */
export function readLimits(headers: IncomingHttpHeaders, now: number): LimitWindow[] {
  const out: LimitWindow[] = [];
  for (const w of WINDOWS) {
    const limit = Number(header(headers, w.name('limit')));
    const leftText = header(headers, w.name('remaining'));
    const resetAt = readReset(header(headers, w.name('reset')), now);
    if (!(limit > 0) || leftText === undefined || resetAt === undefined) continue;
    const left = Number(leftText);
    if (Number.isFinite(left)) out.push({ of: w.of, limit, left: Math.max(0, left), resetAt });
  }
  return out;
}

/** How long a refused request is to wait, when the answer says. */
export function readWait(headers: IncomingHttpHeaders, now: number): number | undefined {
  const ms = Number(header(headers, 'retry-after-ms'));
  if (ms > 0) return ms;
  const after = header(headers, 'retry-after');
  if (after !== undefined) {
    const at = readReset(after, now);
    if (at !== undefined && at >= now) return at - now;
  }
  // The window that is empty says when it opens again.
  const empty = readLimits(headers, now).filter(w => w.left <= 0 && w.resetAt > now);
  return empty.length ? Math.max(...empty.map(w => w.resetAt)) - now : undefined;
}

/** No money or a spending cap, in the providers' codes and words: waiting a minute does not help. */
const SPENT = /insufficient[_ ](quota|credit|funds|balance)|credit[_ ]balance[_ ](exhausted|is too low)|(spend|usage)_limit_(exceeded|reached)|specified API usage limits|exceeded your current quota|billing_(error|hard_limit|not_active)|payment required|out of credits/i;
const NO_MODEL = /model[_ ]not[_ ]found|not[_ ]found[^"]{0,40}model|model[^"]{0,80}(does not exist|not found|not available|no access|not have access)|do(es)? not have (access|permission)[^"]{0,80}model/i;

/** What a refusal says about its route: whether another key or server would do better, and how long this one rests. */
export function judge(status: number, headers: IncomingHttpHeaders, body: string, now: number): Verdict {
  const text = body.slice(0, 8_000);
  if (status === 402 || ((status === 429 || status === 400 || status === 403) && SPENT.test(text))) return { kind: 'spent' };
  if (status === 429) return { kind: 'limit', ms: readWait(headers, now) };
  if (status === 401) return { kind: 'refused' };
  if (status === 403) return { kind: 'denied' };
  if ((status === 404 || status === 400) && NO_MODEL.test(text)) return { kind: 'denied' };
  if (status === 408 || status >= 500) return { kind: 'server' };
  return { kind: 'request' };
}

/** A stream that opened with an error in place of an answer (an overloaded provider answers 200 first). */
export function judgeEvent(block: string): Verdict | undefined {
  const data = /^data:\s*(\{.*)$/m.exec(block)?.[1];
  if (!data) return undefined;
  if (!/^event:\s*error\s*$/m.test(block) && !/^\{\s*("type"\s*:\s*"error"|"error"\s*:\s*[{"])/.test(data)) return undefined;
  if (SPENT.test(data)) return { kind: 'spent' };
  if (/rate_limit/i.test(data)) return { kind: 'limit' };
  if (/overloaded|api_error|server_error|timeout|unavailable/i.test(data)) return { kind: 'server' };
  return { kind: 'request' };
}
