/**
 * Gateways: an OpenAI-, Anthropic- or Chat Completions-compatible endpoint the person runs or uses
 * (CLIProxyAPI, LiteLLM, OpenRouter, Ollama, LM Studio, any compatible server), that an agent's own
 * CLI is pointed at in place of its provider. A gateway account is an ordinary account of Claude Code or
 * Codex whose process talks to the gateway: the agent's whole harness (tools, MCP, sub-agents,
 * permissions, checkpoints, history) is the same; only where its model requests go changes. OpenCode
 * has no accounts and gets a gateway's models as models of its own instead.
 *
 * Devpilot never signs in to a model provider for a gateway: a gateway holds its own upstream sign-ins
 * or keys, and Devpilot holds at most a key for the gateway itself (in the system's secure store, never
 * in a file it writes in plain text, never in an agent's environment: the agent gets a token for a relay
 * on 127.0.0.1 that only works while Devpilot runs, `server/services/gateway/relay.ts`).
 *
 * Pure: one set of rules for the bridge, the window and the tests.
 */
import type { ProviderId } from './protocol';

export type GatewayProtocol = 'anthropic' | 'responses' | 'chat';
export const GATEWAY_PROTOCOLS: readonly GatewayProtocol[] = ['anthropic', 'responses', 'chat'];

export const PROTOCOL_NAMES: Record<GatewayProtocol, string> = {
  anthropic: 'Anthropic Messages',
  responses: 'OpenAI Responses',
  chat: 'Chat Completions',
};

/** Each protocol's endpoint under the gateway's root (`<root>/v1/...`). */
export const PROTOCOL_PATHS: Record<GatewayProtocol, string> = {
  anthropic: '/v1/messages',
  responses: '/v1/responses',
  chat: '/v1/chat/completions',
};

/**
 * Who pays for what the gateway serves, as the person states it (Devpilot cannot see behind a gateway):
 * `subscription` a plan the person holds whose provider allows this use, `metered` billed per use
 * (API keys, credits), `local` a model running on the person's own hardware, `unknown` not stated.
 */
export type GatewayBilling = 'subscription' | 'metered' | 'local' | 'unknown';
export const GATEWAY_BILLING: readonly GatewayBilling[] = ['metered', 'subscription', 'local', 'unknown'];

export const BILLING_NAMES: Record<GatewayBilling, string> = {
  subscription: 'A subscription',
  metered: 'Billed per use',
  local: 'On my own hardware',
  unknown: 'Not sure',
};

export type GatewayKind = 'cliproxyapi' | 'litellm' | 'openrouter' | 'ollama' | 'lmstudio' | 'custom' | 'chatgpt' | 'group';
/** The kinds added by their address (a ChatGPT plan is added by signing in: `CHATGPT_PLAN`; a group is made of gateways that are there). */
export const GATEWAY_KINDS: readonly GatewayKind[] = ['cliproxyapi', 'litellm', 'openrouter', 'ollama', 'lmstudio', 'custom'];

/** How the gateway reads its key: `Authorization: Bearer`, Anthropic's `x-api-key`, or none at all. */
export type GatewayAuthStyle = 'bearer' | 'x-api-key' | 'none';

export interface GatewayPreset {
  kind: GatewayKind;
  name: string;
  /** The address it listens on out of the box (empty for custom). */
  url: string;
  authStyle: GatewayAuthStyle;
  /** What it usually bills as; the person states it all the same. */
  billing: GatewayBilling;
  /** It refuses requests without a key of its own. */
  needsKey: boolean;
}

export const GATEWAY_PRESETS: Record<GatewayKind, GatewayPreset> = {
  cliproxyapi: { kind: 'cliproxyapi', name: 'CLIProxyAPI', url: 'http://127.0.0.1:8317', authStyle: 'bearer', billing: 'unknown', needsKey: true },
  litellm: { kind: 'litellm', name: 'LiteLLM', url: 'http://127.0.0.1:4000', authStyle: 'bearer', billing: 'metered', needsKey: true },
  openrouter: { kind: 'openrouter', name: 'OpenRouter', url: 'https://openrouter.ai/api', authStyle: 'bearer', billing: 'metered', needsKey: true },
  ollama: { kind: 'ollama', name: 'Ollama', url: 'http://127.0.0.1:11434', authStyle: 'none', billing: 'local', needsKey: false },
  lmstudio: { kind: 'lmstudio', name: 'LM Studio', url: 'http://127.0.0.1:1234', authStyle: 'none', billing: 'local', needsKey: false },
  custom: { kind: 'custom', name: 'Custom gateway', url: '', authStyle: 'bearer', billing: 'unknown', needsKey: false },
  chatgpt: { kind: 'chatgpt', name: 'ChatGPT plan', url: 'https://api.openai.com', authStyle: 'bearer', billing: 'subscription', needsKey: false },
  group: { kind: 'group', name: 'Group', url: '', authStyle: 'none', billing: 'metered', needsKey: false },
};

/**
 * A ChatGPT plan: OpenAI's "Sign in with ChatGPT" for open-source, locally run apps
 * (`server/services/gateway/chatgpt.ts`). The person's plan pays; OpenAI's Responses API at
 * api.openai.com serves; only Codex runs on it. `usage` is where the person sets the app's weekly cap.
 */
export const CHATGPT_PLAN = {
  root: 'https://api.openai.com',
  usage: 'https://chatgpt.com/settings/usage',
} as const;

/** What the window is shown of a ChatGPT plan's sign-in (never a token). */
export interface GatewayChatGpt {
  state: 'in' | 'out' | 'signing-in';
  email?: string;
  /** Signed in, but plan usage was not granted. */
  noPlan?: boolean;
  problem?: string;
  /** The sign-in page, while signing in. */
  url?: string;
  /** "You're using your ChatGPT plan" was acknowledged. */
  welcomed?: boolean;
}

/**
 * Where the gateway comes from. `external`: one the person runs or uses. `chatgpt`: the ChatGPT plan
 * the person signed in to. `group`: several external gateways behind one account (`groupOf`), a request
 * going to one that offers its model, balanced and failed over by `server/services/gateway/balancer.ts`.
 * The second kind, `managed` (Devpilot starts and stops a CLIProxyAPI binary the person installed, on
 * 127.0.0.1), plugs in beside it: see `server/services/gateway/sources.ts`.
 */
export type GatewaySource = { kind: 'external' } | { kind: 'chatgpt' } | { kind: 'group'; members: string[] };

/**
 * How new conversations are placed on a gateway's keys, or a group's gateways. `spread` (when absent):
 * where there is most room, and there they stay, so the provider's prompt cache is kept. `order`: on
 * the first of the list that is free, the others only while it is not.
 */
export type GatewayBalance = 'spread' | 'order';

/** What the balancer knows of a key or a group's gateway right now (never stored). */
export interface GatewayLoad {
  /** Conversations that ran on it in the last five minutes, and requests under way. */
  chats: number;
  busy: number;
  /** The share left of the tightest limit the provider's answers tell of, 0 to 1. */
  room?: number;
  /** Not used until then: `limit` told to wait, `spent` no credit left, `denied` not for `model`, `down` its server does not answer. */
  rest?: { until: number; why: 'limit' | 'spent' | 'denied' | 'down'; model?: string };
  /** Time to an answer's first word, smoothed. */
  ms?: number;
}

/** Where the gateway's host lies, which decides what plain http may carry. */
export type GatewayScope = 'loopback' | 'tailnet' | 'lan' | 'public';

export interface GatewayKeyInfo {
  id: string;
  label: string;
  /** The person confirmed they may use this key (their own, or one they were given for this). Unconfirmed keys are never used. */
  authorized: boolean;
  enabled: boolean;
  /** `refused`: the gateway said 401 with it (used again only once edited). */
  state: 'ok' | 'refused' | 'unread';
  /** What the balancer knows of it (only in what the window is shown). */
  load?: GatewayLoad;
  /** Another key of the same organization, whose limits it shares, as the provider's answers name it. */
  sameOrgAs?: string;
  lastUsedAt?: number;
  /** The key's last four characters, to tell keys apart. Never more. */
  hint?: string;
}

export type ModelKind = 'chat' | 'embedding' | 'image' | 'audio' | 'other';

/** A model as the gateway lists it, with what could be read about it. Unknown capabilities are absent, never guessed. */
export interface GatewayModel {
  id: string;
  name?: string;
  kind: ModelKind;
  tools?: boolean;
  vision?: boolean;
  reasoning?: boolean;
  /** Context window in tokens. */
  context?: number;
  /** Longest output in tokens. */
  output?: number;
}

export type ProtocolAnswer = 'yes' | 'no' | 'auth' | 'unknown';

export interface GatewayProbe {
  at: number;
  /** The gateway answered at all. */
  reached: boolean;
  protocols: Partial<Record<GatewayProtocol, ProtocolAnswer>>;
  /** `auth`: the models list was refused for the key. */
  models: GatewayModel[];
  modelsAnswer: ProtocolAnswer;
  problem?: string;
  ms?: number;
}

export interface GatewayInfo {
  id: string;
  name: string;
  kind: GatewayKind;
  /** The root every protocol's path is under (`https://openrouter.ai/api`, `http://127.0.0.1:8317`). */
  url: string;
  source: GatewaySource;
  billing: GatewayBilling;
  authStyle: GatewayAuthStyle;
  /** The protocols Devpilot uses with it: what the last probe found, unless the person chose (`protocolsChosen`). */
  protocols: GatewayProtocol[];
  protocolsChosen?: boolean;
  /** The models offered to agents; absent: every usable model the gateway lists. */
  enabledModels?: string[];
  /** The model Claude Code's own small tasks and its model aliases use on this gateway (`helperModel()`: the first offered until the person picks). */
  helperModel?: string;
  keys: GatewayKeyInfo[];
  /** How conversations are placed on its keys or members. */
  balance?: GatewayBalance;
  /** A group's gateways as the balancer sees them, by id (only in what the window is shown). */
  loads?: Record<string, GatewayLoad>;
  /** OpenCode lists this gateway's models among its own. */
  opencode?: boolean;
  /** The person accepted plain http to an address on their own network. */
  plainOk?: boolean;
  scope: GatewayScope;
  probe?: GatewayProbe;
  /** A ChatGPT plan's sign-in (source `chatgpt`). */
  chatgpt?: GatewayChatGpt;
  createdAt: number;
}

export interface GatewayState {
  gateways: GatewayInfo[];
  /** Where keys are kept: the system's secure store, or memory only (a build without one: kept until Devpilot closes). */
  secrets: 'os' | 'memory';
  subscriptionOnly: boolean;
}

/** The agents that can run through a gateway, and the protocols each speaks, in the order it prefers them. */
export const AGENT_PROTOCOLS: Partial<Record<ProviderId, readonly GatewayProtocol[]>> = {
  claude: ['anthropic'],
  codex: ['responses'],
  opencode: ['chat', 'responses', 'anthropic'],
};

/** Agents whose gateway use is an account of their own (OpenCode's is models in its own list). */
export const GATEWAY_ACCOUNT_AGENTS: readonly ProviderId[] = ['claude', 'codex'];

/** The protocol `agent` uses with `gw`, or none: the agent cannot use this gateway. */
export function protocolFor(gw: Pick<GatewayInfo, 'protocols'> & { source?: GatewaySource }, agent: ProviderId): GatewayProtocol | undefined {
  // A ChatGPT plan serves Codex only (OpenCode signs in to ChatGPT by itself).
  if (gw.source?.kind === 'chatgpt' && agent !== 'codex') return undefined;
  return AGENT_PROTOCOLS[agent]?.find(p => gw.protocols.includes(p));
}

// ── addresses ──

export type AddressResult =
  | { ok: true; root: string; scope: GatewayScope; plain: boolean }
  | { ok: false; error: string };

const ipv4 = (host: string): number[] | undefined => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return;
  const parts = m.slice(1).map(Number);
  return parts.every(n => n <= 255) ? parts : undefined;
};

/** The first 16 bits of each group of an IPv6 address, or undefined when it is not one. */
const ipv6 = (host: string): number[] | undefined => {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (!h.includes(':') || !/^[0-9a-f:.]+$/.test(h)) return;
  const [head, tail] = h.split('::');
  if (h.split('::').length > 2) return;
  const groups = (s: string) => (s ? s.split(':') : []);
  const a = groups(head), b = tail === undefined ? [] : groups(tail);
  if ([...a, ...b].some(g => !/^[0-9a-f]{1,4}$/.test(g))) return;
  const fill = tail === undefined ? 0 : 8 - a.length - b.length;
  if (fill < 0 || (tail === undefined && a.length !== 8)) return;
  return [...a, ...Array(fill).fill('0'), ...b].map(g => parseInt(g, 16));
};

/** Where a host lies: this computer, the person's tailnet, their own network, or the internet. */
export function hostScope(hostname: string): GatewayScope {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (host === 'localhost' || host.endsWith('.localhost')) return 'loopback';
  const v4 = ipv4(host);
  if (v4) {
    const [a, b] = v4;
    if (a === 127) return 'loopback';
    if (a === 100 && b >= 64 && b <= 127) return 'tailnet'; // 100.64.0.0/10, Tailscale's addresses
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)) return 'lan';
    return 'public';
  }
  const v6 = ipv6(host);
  if (v6) {
    if (v6.slice(0, 7).every(g => g === 0) && v6[7] === 1) return 'loopback';
    if (v6[0] === 0xfd7a && v6[1] === 0x115c && v6[2] === 0xa1e0) return 'tailnet'; // fd7a:115c:a1e0::/48
    if ((v6[0] & 0xfe00) === 0xfc00 || (v6[0] & 0xffc0) === 0xfe80) return 'lan';
    return 'public';
  }
  if (host.endsWith('.ts.net')) return 'tailnet';
  if (!host.includes('.') || /\.(local|lan|home\.arpa|internal|localdomain)$/.test(host)) return 'lan';
  return 'public';
}

/**
 * The gateway's root from what the person typed: a scheme added when missing (http for this computer,
 * the tailnet and the home network, https elsewhere), a trailing `/v1` or slash taken off, no sign-in,
 * query or fragment. Plain http is refused for the internet (a key would travel in the open); on the
 * person's own network it is allowed once they accept it (`plain`), on this computer and the tailnet
 * (WireGuard encrypts it) it is as good as https.
 */
export function gatewayAddress(input: string): AddressResult {
  let text = input.trim();
  if (!text) return { ok: false, error: 'Enter the gateway’s address.' };
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    const host = text.replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
    text = `${hostScope(host) === 'public' ? 'https' : 'http'}://${text}`;
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, error: 'That is not an address.' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, error: 'Use an http or https address.' };
  if (url.username || url.password) return { ok: false, error: 'Put the key in the key field, not in the address.' };
  if (url.search || url.hash) return { ok: false, error: 'Leave out the part after ? or #.' };
  if (!url.hostname) return { ok: false, error: 'That is not an address.' };
  const scope = hostScope(url.hostname);
  const plain = url.protocol === 'http:';
  if (plain && scope === 'public') return { ok: false, error: 'Use https for a gateway on the internet: plain http would send your key in the open.' };
  const path = url.pathname.replace(/\/+$/, '').replace(/\/v1$/i, '');
  return { ok: true, root: `${url.protocol}//${url.host}${path}`, scope, plain: plain && scope === 'lan' };
}

export const SCOPE_WORDS: Record<GatewayScope, string> = {
  loopback: 'On this computer',
  tailnet: 'On your tailnet',
  lan: 'On your network',
  public: 'On the internet',
};

// ── models ──

const NOT_CHAT: [RegExp, ModelKind][] = [
  [/(^|[-_/.])(text-)?embed(ding)?s?([-_/.]|$)|embedding/i, 'embedding'],
  [/(^|[-_/.])(whisper|tts|transcribe|speech|audio)([-_/.]|$)/i, 'audio'],
  [/(^|[-_/.])(dall-e|gpt-image|imagen|flux|stable-diffusion|sdxl|sora|veo|kling|seedance|video|image-gen|imagine)([-_/.\d]|$)/i, 'image'],
  [/(^|[-_/.])(moderation|rerank(er)?|guard)([-_/.]|$)/i, 'other'],
];

/** What a model id says it is when nothing else says. */
export function kindFromId(id: string): ModelKind {
  for (const [re, kind] of NOT_CHAT) if (re.test(id)) return kind;
  return 'chat';
}

/**
 * Whether a probe says the key itself is no good: the models list was refused for it, or a protocol was
 * and none took it. A key that one protocol takes and another refuses is good for the first.
 */
export function keyRefused(probe: Pick<GatewayProbe, 'protocols' | 'modelsAnswer'>): boolean {
  const answers = Object.values(probe.protocols);
  return probe.modelsAnswer === 'auth' || (answers.includes('auth') && !answers.includes('yes'));
}

/** Why an agent cannot work with a model, or nothing when it can (or nothing says it cannot). */
export function modelBlocked(m: GatewayModel): string | undefined {
  if (m.kind === 'embedding') return 'An embedding model';
  if (m.kind === 'image') return 'An image or video model';
  if (m.kind === 'audio') return 'An audio model';
  if (m.kind === 'other') return 'Not a chat model';
  if (m.tools === false) return 'Cannot use tools';
  return undefined;
}

/**
 * The models agents are offered: chat models that can use tools as far as is known, and only those the
 * person left on. A model the person typed that the listing does not name (a gateway that lists only
 * some of what it serves) is offered as typed, with nothing known about it.
 */
export function usableModels(gw: Pick<GatewayInfo, 'probe' | 'enabledModels'>): GatewayModel[] {
  const listed = gw.probe?.models ?? [];
  const all = listed.filter(m => !modelBlocked(m));
  if (!gw.enabledModels) return all;
  const on = new Set(gw.enabledModels);
  const known = new Set(listed.map(m => m.id));
  const typed = gw.enabledModels.filter(id => !known.has(id)).map((id): GatewayModel => ({ id, kind: 'chat' }));
  return [...all.filter(m => on.has(m.id)), ...typed];
}

/**
 * The models a request may name, or undefined for any: a gateway that lists nothing, where the person
 * chose nothing, says itself what it serves. A choice holds as made, so all turned off allows none.
 */
export function allowedModels(gw: Pick<GatewayInfo, 'probe' | 'enabledModels'>): ReadonlySet<string> | undefined {
  const offered = usableModels(gw);
  return offered.length || gw.enabledModels ? new Set(offered.map(m => m.id)) : undefined;
}

/**
 * The model Claude Code's own small tasks, and its Opus, Sonnet and Haiku aliases, run on through this
 * gateway: the one the person chose, else the first model offered (shown in Settings either way, so it
 * is never a choice made out of sight). None when nothing is offered.
 */
export function helperModel(gw: Pick<GatewayInfo, 'probe' | 'enabledModels' | 'helperModel'>): string | undefined {
  const offered = usableModels(gw);
  if (gw.helperModel && offered.some(m => m.id === gw.helperModel)) return gw.helperModel;
  return offered[0]?.id;
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : undefined);

/**
 * A models listing into models: OpenAI's and Anthropic's `{ data: [...] }` (with OpenRouter's and LM
 * Studio's fields where present), or Ollama's `{ models: [...] }`. Bounded: 2,000 models, ids of 200
 * characters at most; one of a kind.
 */
export function readModels(json: unknown): GatewayModel[] {
  const root = json && typeof json === 'object' ? (json as Record<string, unknown>) : {};
  const rows = Array.isArray(root.data) ? root.data : Array.isArray(root.models) ? root.models : Array.isArray(json) ? json : [];
  const out = new Map<string, GatewayModel>();
  for (const raw of rows.slice(0, 2000)) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    // A ChatGPT plan's catalog lists models by `slug`; only those it shows (`visibility: list`) are offered.
    if (typeof r.visibility === 'string' && r.visibility !== 'list') continue;
    const id = str(r.id) ?? str(r.slug) ?? str(r.model) ?? str(r.name);
    if (!id || out.has(id)) continue;
    const m: GatewayModel = { id, kind: kindFromId(id) };
    const name = str(r.display_name) ?? (r.id !== undefined ? str(r.name) : undefined);
    if (name && name !== id) m.name = name;
    const type = str(r.type)?.toLowerCase();
    if (type === 'embeddings' || type === 'embedding') m.kind = 'embedding';
    const arch = r.architecture && typeof r.architecture === 'object' ? (r.architecture as Record<string, unknown>) : undefined;
    const inputs = Array.isArray(arch?.input_modalities) ? (arch!.input_modalities as unknown[]) : undefined;
    const outputs = Array.isArray(arch?.output_modalities) ? (arch!.output_modalities as unknown[]) : undefined;
    if (outputs && !outputs.includes('text')) m.kind = outputs.includes('image') ? 'image' : outputs.includes('audio') ? 'audio' : 'other';
    if (inputs) m.vision = inputs.includes('image');
    if (type === 'vlm') m.vision = true;
    const params = Array.isArray(r.supported_parameters) ? (r.supported_parameters as unknown[]) : undefined;
    if (params) {
      m.tools = params.includes('tools');
      if (params.includes('reasoning') || params.includes('include_reasoning')) m.reasoning = true;
    }
    const caps = Array.isArray(r.capabilities) ? (r.capabilities as unknown[]).map(c => String(c).toLowerCase()) : undefined;
    if (caps) {
      if (caps.includes('tools') || caps.includes('tool_use')) m.tools = true;
      if (caps.includes('vision')) m.vision = true;
      if (caps.includes('thinking') || caps.includes('reasoning')) m.reasoning = true;
      if (caps.includes('embedding')) m.kind = 'embedding';
    }
    if (Array.isArray(r.supported_reasoning_levels) && r.supported_reasoning_levels.length) m.reasoning = true;
    const top = r.top_provider && typeof r.top_provider === 'object' ? (r.top_provider as Record<string, unknown>) : undefined;
    const context = num(r.context_length) ?? num(r.max_context_length) ?? num(r.context_window) ?? num(top?.context_length);
    if (context) m.context = context;
    const output = num(top?.max_completion_tokens) ?? num(r.max_output_tokens);
    if (output) m.output = output;
    out.set(id, m);
  }
  return [...out.values()];
}

/** What a capability probe of one model adds (Ollama's `/api/show`, LiteLLM's `/model/info`): only what it says. */
export function withCapabilities(m: GatewayModel, more: Partial<Pick<GatewayModel, 'tools' | 'vision' | 'reasoning' | 'context' | 'kind'>>): GatewayModel {
  const next = { ...m };
  for (const k of ['tools', 'vision', 'reasoning', 'context', 'kind'] as const) if (more[k] !== undefined) (next as Record<string, unknown>)[k] = more[k];
  return next;
}

export function modelLabel(m: Pick<GatewayModel, 'id' | 'name'>): string {
  return m.name ?? m.id;
}

// ── keys ──

/**
 * The keys a request may use: confirmed, switched on and not refused, in the person's order. Which of
 * them takes it is the balancer's to say. Every key of a gateway bills the same way (billing is the
 * gateway's), so going on with another never changes who pays.
 */
export function mayUse(keys: readonly GatewayKeyInfo[]): GatewayKeyInfo[] {
  return keys.filter(k => k.authorized && k.enabled && k.state !== 'refused');
}

/** The key's last four characters for telling keys apart; nothing for a short key. */
export function keyHint(secret: string): string | undefined {
  const s = secret.trim();
  return s.length >= 12 ? s.slice(-4) : undefined;
}

// ── groups ──

/**
 * Why a gateway cannot be in a group billed as `billing` (or in any, without one), or nothing when it
 * can. A group never crosses a line between payers, and a plan is one person's sign-in, not capacity
 * to be spread: only gateways billed per use, or models on the person's own hardware, each with its like.
 */
export function groupBlocked(gw: Pick<GatewayInfo, 'source' | 'billing'>, billing?: GatewayBilling): string | undefined {
  if (gw.source.kind === 'group') return 'Is a group itself';
  if (gw.source.kind === 'chatgpt' || gw.billing === 'subscription') return 'Runs on a subscription';
  if (gw.billing === 'unknown') return 'Say who pays for it first';
  if (billing && gw.billing !== billing) return gw.billing === 'local' ? 'Runs on your hardware' : 'Billed per use';
  return undefined;
}

/**
 * A group as one gateway: the protocols all of its gateways speak, the models any of them offers (the
 * same id is the same model, nothing is ever matched by likeness), each with what holds wherever it runs.
 */
export function groupOf(gw: GatewayInfo, members: readonly GatewayInfo[]): GatewayInfo {
  const known = members.filter(m => m.protocols.length);
  const models = new Map<string, GatewayModel>();
  for (const member of members) {
    for (const m of usableModels(member)) {
      const has = models.get(m.id);
      models.set(m.id, has ? commonModel(has, m) : m);
    }
  }
  const probes = members.map(m => m.probe).filter((p): p is GatewayProbe => !!p);
  const reached = probes.some(p => p.reached);
  const problem = !members.length ? 'This group has no gateways.' : probes.length && !reached ? 'None of its gateways could be reached.' : reached && !models.size ? 'Its gateways offer no models.' : undefined;
  return {
    ...gw,
    billing: members[0]?.billing ?? gw.billing,
    protocols: known.length ? GATEWAY_PROTOCOLS.filter(p => known.every(m => m.protocols.includes(p))) : [],
    ...(probes.length
      ? { probe: { at: Math.min(...probes.map(p => p.at)), reached, protocols: {}, models: [...models.values()], modelsAnswer: models.size ? ('yes' as const) : ('unknown' as const), ...(problem ? { problem } : {}) } }
      : { probe: undefined }),
  };
}

/** What holds of a model wherever it runs: a capability all have, the smaller context and output. */
function commonModel(a: GatewayModel, b: GatewayModel): GatewayModel {
  const both = (x?: boolean, y?: boolean) => (x === false || y === false ? false : x && y ? true : undefined);
  const less = (x?: number, y?: number) => (x && y ? Math.min(x, y) : (x ?? y));
  const out: GatewayModel = { id: a.id, kind: a.kind };
  if (a.name ?? b.name) out.name = a.name ?? b.name;
  for (const k of ['tools', 'vision', 'reasoning'] as const) {
    const v = both(a[k], b[k]);
    if (v !== undefined) out[k] = v;
  }
  for (const k of ['context', 'output'] as const) {
    const v = less(a[k], b[k]);
    if (v) out[k] = v;
  }
  return out;
}

// ── billing ──

/** In Subscription Only mode, an automatic choice (a move at a limit, a sub-agent's account) may land only on these. */
export function subscriptionOnlyAllows(billing: GatewayBilling): boolean {
  return billing === 'subscription' || billing === 'local';
}

/** A gateway account's plan word, where an agent's plan stands. */
export function gatewayPlan(gw: Pick<GatewayInfo, 'name'>): string {
  return gw.name;
}

/** The sign-in method a gateway account reports: read as an API (`isApiKeyAuth`), so no plan limits are read and no automatic move lands on it. */
export const GATEWAY_METHOD = 'api-gateway';
