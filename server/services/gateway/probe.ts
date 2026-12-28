import {
  GATEWAY_PROTOCOLS,
  PROTOCOL_PATHS,
  keyRefused,
  readModels,
  withCapabilities,
  type GatewayAuthStyle,
  type GatewayKind,
  type GatewayModel,
  type GatewayProbe,
  type GatewayProtocol,
  type ProtocolAnswer,
} from '../../../shared/gateway';

/**
 * What a gateway speaks and serves, found without spending anything: the models listing (`GET
 * /v1/models`), and an empty JSON object posted to each protocol's endpoint. An empty request names no
 * model and no message, so no model runs and nothing is billed: a server that has the endpoint refuses
 * it as invalid (400 or 422), one that does not says it has no such route (404, 405, or LM Studio's
 * "Unexpected endpoint"). Then, where the gateway says more about its models than the listing does,
 * that is read too: Ollama's `/api/show` per model, LM Studio's `/api/v0/models`, LiteLLM's
 * `/model/info` (OpenRouter's listing already carries it). Every request is bounded; nothing is guessed.
 */

export interface ProbeInput {
  root: string;
  kind: GatewayKind;
  authStyle: GatewayAuthStyle;
  key?: string;
  /** Tests: the fetch to use. */
  fetch?: typeof fetch;
  timeoutMs?: number;
}

const DETAIL_LIMIT = 40;

/** How an endpoint answered an empty request. */
export function classifyAnswer(status: number, text: string): ProtocolAnswer {
  if (status === 401 || status === 403) return 'auth';
  if (status === 404 || status === 405 || status === 501) return 'no';
  const says = (re: RegExp) => re.test(text.slice(0, 4000));
  if (status !== 400 && status !== 422 && says(/unexpected endpoint|no route|route not found|unknown (route|endpoint|url|path)|page not found|invalid url|not implemented/i)) return 'no';
  if (status >= 200 && status < 500) return 'yes';
  // A server error about the empty request still shows the route is there.
  if (says(/model|messages|input|required|invalid|missing|field/i)) return 'yes';
  return 'unknown';
}

const words = (err: unknown): string => {
  const e = err as { name?: string; cause?: { code?: string }; code?: string };
  const code = e?.cause?.code ?? e?.code;
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return 'did not answer in time';
  if (code === 'ECONNREFUSED') return 'nothing answers at that address';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'that name does not resolve';
  if (code && /CERT|SSL|TLS/i.test(code)) return 'its certificate is not trusted';
  return code ?? 'no answer';
};

export async function probeGateway(input: ProbeInput): Promise<GatewayProbe> {
  const started = Date.now();
  const f = input.fetch ?? fetch;
  const timeout = input.timeoutMs ?? 8000;
  const headers = (json: boolean): Record<string, string> => {
    const h: Record<string, string> = { accept: 'application/json' };
    if (json) h['content-type'] = 'application/json';
    if (input.key && input.authStyle === 'bearer') h.authorization = `Bearer ${input.key}`;
    if (input.key && input.authStyle === 'x-api-key') h['x-api-key'] = input.key;
    // Anthropic-style endpoints ask for a version; others ignore it.
    h['anthropic-version'] = '2023-06-01';
    return h;
  };
  const call = async (path: string, init: { method: string; body?: string }) => {
    const res = await f(`${input.root}${path}`, { method: init.method, headers: headers(!!init.body), body: init.body, signal: AbortSignal.timeout(timeout), redirect: 'error' });
    const text = (await res.text()).slice(0, 2_000_000);
    return { status: res.status, text };
  };
  let reached = false;
  let failure: string | undefined;
  const protocols: Partial<Record<GatewayProtocol, ProtocolAnswer>> = {};
  const listing = call('/v1/models', { method: 'GET' }).then(
    r => { reached = true; return r; },
    err => { failure ??= words(err); return undefined; },
  );
  await Promise.all(GATEWAY_PROTOCOLS.map(async p => {
    try {
      const r = await call(PROTOCOL_PATHS[p], { method: 'POST', body: '{}' });
      reached = true;
      protocols[p] = classifyAnswer(r.status, r.text);
    } catch (err) {
      failure ??= words(err);
      protocols[p] = 'unknown';
    }
  }));
  const list = await listing;
  let models: GatewayModel[] = [];
  let modelsAnswer: ProtocolAnswer = 'unknown';
  if (list) {
    if (list.status === 401 || list.status === 403) modelsAnswer = 'auth';
    else if (list.status >= 200 && list.status < 300) {
      try {
        models = readModels(JSON.parse(list.text));
        modelsAnswer = 'yes';
      } catch {
        modelsAnswer = 'unknown';
      }
    } else modelsAnswer = classifyAnswer(list.status, list.text) === 'no' ? 'no' : 'unknown';
  }
  if (reached && models.length) models = await detail(input, models, call).catch(() => models);
  const answers = Object.values(protocols);
  let problem: string | undefined;
  if (!reached) problem = `Devpilot could not reach the gateway: ${failure ?? 'no answer'}.`;
  else if (keyRefused({ protocols, modelsAnswer })) problem = input.key ? 'The gateway refused the key.' : 'The gateway asks for a key.';
  else if (!answers.includes('yes')) problem = 'The gateway answered, but speaks none of the protocols Devpilot uses (Anthropic Messages, OpenAI Responses, Chat Completions).';
  else if (!models.length) problem = 'The gateway lists no models.';
  return { at: Date.now(), reached, protocols, models, modelsAnswer, ...(problem ? { problem } : {}), ms: Date.now() - started };
}

type Call = (path: string, init: { method: string; body?: string }) => Promise<{ status: number; text: string }>;

/** What the gateway says about its models beyond the listing, by its kind. */
async function detail(input: ProbeInput, models: GatewayModel[], call: Call): Promise<GatewayModel[]> {
  const json = async (path: string, init: { method: string; body?: string }) => {
    const r = await call(path, init);
    return r.status >= 200 && r.status < 300 ? (JSON.parse(r.text) as unknown) : undefined;
  };
  if (input.kind === 'ollama') {
    const out = [...models];
    await Promise.all(out.slice(0, DETAIL_LIMIT).map(async (m, i) => {
      if (m.kind !== 'chat') return;
      const show = await json('/api/show', { method: 'POST', body: JSON.stringify({ model: m.id }) }).catch(() => undefined) as { capabilities?: unknown; model_info?: Record<string, unknown> } | undefined;
      if (!show) return;
      const caps = Array.isArray(show.capabilities) ? show.capabilities.map(c => String(c).toLowerCase()) : undefined;
      const ctxKey = show.model_info && Object.keys(show.model_info).find(k => k.endsWith('.context_length'));
      const context = ctxKey ? Number(show.model_info![ctxKey]) : undefined;
      out[i] = withCapabilities(m, {
        ...(caps ? { tools: caps.includes('tools'), vision: caps.includes('vision'), reasoning: caps.includes('thinking') || undefined } : {}),
        ...(caps && caps.includes('embedding') && !caps.includes('completion') ? { kind: 'embedding' as const } : {}),
        ...(context && Number.isFinite(context) && context > 0 ? { context } : {}),
      });
    }));
    return out;
  }
  if (input.kind === 'lmstudio') {
    const rich = readModels(await json('/api/v0/models', { method: 'GET' }).catch(() => undefined));
    const by = new Map(rich.map(m => [m.id, m]));
    return models.map(m => {
      const r = by.get(m.id);
      return r ? withCapabilities(m, { kind: r.kind, tools: r.tools, vision: r.vision, context: r.context }) : m;
    });
  }
  if (input.kind === 'litellm') {
    const info = await json('/model/info', { method: 'GET' }).catch(() => undefined) as { data?: { model_name?: string; model_info?: Record<string, unknown> }[] } | undefined;
    const by = new Map((info?.data ?? []).filter(d => d.model_name).map(d => [d.model_name!, d.model_info ?? {}]));
    return models.map(m => {
      const i = by.get(m.id);
      if (!i) return m;
      const bool = (v: unknown) => (typeof v === 'boolean' ? v : undefined);
      const n = (v: unknown) => (typeof v === 'number' && v > 0 ? v : undefined);
      const mode = typeof i.mode === 'string' ? i.mode : undefined;
      return withCapabilities(m, {
        tools: bool(i.supports_function_calling),
        vision: bool(i.supports_vision),
        reasoning: bool(i.supports_reasoning),
        context: n(i.max_input_tokens),
        ...(mode === 'embedding' ? { kind: 'embedding' as const } : mode === 'image_generation' ? { kind: 'image' as const } : mode && /audio|transcription|speech/.test(mode) ? { kind: 'audio' as const } : {}),
      });
    });
  }
  return models;
}

/** The protocols to use from a probe: those that answered yes. */
export function foundProtocols(probe: GatewayProbe): GatewayProtocol[] {
  return GATEWAY_PROTOCOLS.filter(p => probe.protocols[p] === 'yes');
}
