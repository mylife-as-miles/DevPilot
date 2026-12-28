import { AGENT_PROTOCOLS, CHATGPT_PLAN, GATEWAY_METHOD, PROTOCOL_NAMES, keyRefused, modelLabel, type GatewayInfo, type GatewayModel } from '../../shared/gateway';
import type { AuthState, ModelInfo, ProviderId } from '../../shared/protocol';
import type { GatewayLaunch } from './types';

/**
 * How each agent's own CLI is pointed at a gateway (through Devpilot's relay, `services/gateway/relay.ts`):
 * pure, so the tests read exactly what a process would be started with. The agent's harness (its tools,
 * MCP servers, sub-agents, permissions, checkpoints and history) is untouched: only where its model
 * requests go changes, and with what credential (a relay token of this run, never the gateway's key).
 */

/**
 * Environment that would send Claude Code anywhere else, or sign it in some other way: never taken from
 * Devpilot's own environment into a gateway account's process.
 */
const CLAUDE_ROUTE_VARS = [
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_CUSTOM_HEADERS', 'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY',
  'ANTHROPIC_BEDROCK_BASE_URL', 'ANTHROPIC_VERTEX_BASE_URL', 'ANTHROPIC_FOUNDRY_BASE_URL', 'ANTHROPIC_FOUNDRY_RESOURCE',
  'ANTHROPIC_MODEL', 'ANTHROPIC_SMALL_FAST_MODEL', 'ANTHROPIC_DEFAULT_OPUS_MODEL', 'ANTHROPIC_DEFAULT_SONNET_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL', 'CLAUDE_CODE_SUBAGENT_MODEL',
];

/**
 * Claude Code on a gateway: `ANTHROPIC_BASE_URL` is the relay (Claude Code adds `/v1/messages`), the
 * relay token goes as `ANTHROPIC_AUTH_TOKEN` (a bearer token, which Claude Code prefers to any stored
 * sign-in), its model aliases (Opus, Sonnet, Haiku: what its own small tasks and sub-agents ask for) name
 * the gateway's helper model, shown in Settings › Gateways, and nothing it would send to Anthropic beside
 * the model requests (updates, telemetry, error reports) is sent.
 */
export function claudeGatewayEnv(env: NodeJS.ProcessEnv, launch: GatewayLaunch): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...env };
  for (const k of CLAUDE_ROUTE_VARS) delete out[k];
  out.ANTHROPIC_BASE_URL = launch.base;
  out.ANTHROPIC_AUTH_TOKEN = launch.token;
  out.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = '1';
  if (launch.helper) {
    out.ANTHROPIC_DEFAULT_OPUS_MODEL = launch.helper;
    out.ANTHROPIC_DEFAULT_SONNET_MODEL = launch.helper;
    out.ANTHROPIC_DEFAULT_HAIKU_MODEL = launch.helper;
  }
  return out;
}

/**
 * A chat's own process: the Opus and Sonnet aliases (a sub-agent that asks for one) run on the model the
 * person picked for the chat, when it is one of the gateway's, so no request of the chat goes to a model
 * nobody picked; Haiku stays the helper model.
 */
export function claudeChatModelEnv(env: NodeJS.ProcessEnv, launch: GatewayLaunch, model: string | undefined): NodeJS.ProcessEnv {
  if (!model || !launch.models.some(m => m.id === model)) return env;
  return { ...env, ANTHROPIC_DEFAULT_OPUS_MODEL: model, ANTHROPIC_DEFAULT_SONNET_MODEL: model };
}

/** The environment variable that carries the relay token to Codex (its provider's `env_key`). */
export const CODEX_TOKEN_VAR = 'DEVPILOT_GATEWAY_TOKEN';
/** The id of the model provider Devpilot gives Codex for a gateway account (a config of its own process only). */
export const CODEX_PROVIDER_ID = 'devpilot_gateway';

const toml = (s: string) => JSON.stringify(s);

/**
 * Codex on a gateway: one model provider of its own process (`-c` overrides, nothing written to the
 * account's `config.toml`), speaking the Responses API to the relay, its key read from an environment
 * variable that holds the relay token. No OpenAI sign-in is asked for it.
 */
export function codexGatewayConfig(launch: GatewayLaunch): { config: string[]; env: Record<string, string> } {
  const p = `model_providers.${CODEX_PROVIDER_ID}`;
  return {
    config: [
      `model_provider=${toml(CODEX_PROVIDER_ID)}`,
      `${p}.name=${toml(launch.name)}`,
      `${p}.base_url=${toml(`${launch.base}/v1`)}`,
      `${p}.env_key=${toml(CODEX_TOKEN_VAR)}`,
      `${p}.wire_api=${toml('responses')}`,
      `${p}.requires_openai_auth=false`,
      // The relay speaks HTTP and server-sent events only (and OpenAI's ChatGPT plan asks for HTTP too).
      `${p}.supports_websockets=false`,
    ],
    env: { [CODEX_TOKEN_VAR]: launch.token },
  };
}

/**
 * The gateway's models as an agent's model menu lists them: the gateway's own names, in its order, the
 * first the default. Levels only where the gateway says the model reasons; nothing guessed.
 */
export function gatewayModels(models: readonly GatewayModel[], group?: string): ModelInfo[] {
  return models.map((m, i) => ({
    id: m.id,
    name: modelLabel(m),
    ...(m.reasoning ? { efforts: ['low', 'medium', 'high'] as ModelInfo['efforts'] } : { efforts: [] }),
    supportsFast: false,
    isDefault: i === 0,
    picker: true,
    ...(group ? { group } : {}),
  }));
}

/**
 * A gateway account's sign-in row: the gateway stands for the sign-in (Devpilot reads no plan of its),
 * read as an API so no plan limits are asked and no automatic move lands on it (`isApiKeyAuth`).
 */
export function gatewayAuth(gw: GatewayInfo | undefined, agent?: ProviderId): { auth: AuthState; problem?: string } {
  if (!gw) return { auth: { loggedIn: false, method: GATEWAY_METHOD }, problem: 'The gateway of this account was removed in Settings › Gateways.' };
  const auth: AuthState = { loggedIn: true, method: GATEWAY_METHOD, plan: gw.name };
  if (gw.source?.kind === 'chatgpt') {
    const c = gw.chatgpt;
    if (c?.state !== 'in') return { auth: { loggedIn: false, method: GATEWAY_METHOD, plan: gw.name }, problem: c?.problem ?? 'Sign in with ChatGPT in Settings › Gateways.' };
    if (c.noPlan) return { auth: { loggedIn: false, method: GATEWAY_METHOD, plan: gw.name }, problem: 'ChatGPT did not allow plan usage for Devpilot. Sign in with ChatGPT again and allow it.' };
    return { auth: { ...auth, usageAt: CHATGPT_PLAN.usage, ...(c.email ? { email: c.email } : {}) } };
  }
  const p = gw.probe;
  if (!p) return { auth, problem: 'Not checked yet: check it in Settings › Gateways.' };
  if (!p.reached) return { auth, problem: p.problem ?? 'The gateway could not be reached.' };
  const out: AuthState = { loggedIn: false, method: GATEWAY_METHOD, plan: gw.name };
  if (keyRefused(p)) return { auth: out, problem: p.problem ?? 'The gateway refused the key.' };
  // The key is good, but not for what this agent speaks.
  const needs = (agent && AGENT_PROTOCOLS[agent]) ?? [];
  if (needs.length && needs.every(x => p.protocols[x] === 'auth')) return { auth: out, problem: `${gw.name} refused the key for ${needs.map(x => PROTOCOL_NAMES[x]).join(', ')}.` };
  return { auth };
}

/** The id an OpenCode provider entry has for a gateway: a word OpenCode accepts as a key. */
export function opencodeProviderId(gatewayId: string) {
  return `devpilot-${gatewayId.replace(/[^a-z0-9]/gi, '').toLowerCase()}`;
}

/** The environment variable that carries a gateway's relay token to OpenCode (`{env:…}` in its config). */
export function opencodeTokenVar(gatewayId: string) {
  return `DEVPILOT_GATEWAY_${gatewayId.replace(/[^a-z0-9]/gi, '').toUpperCase()}`;
}

/** OpenCode's process environment for the gateways turned on for it, or undefined when there are none. */
export function opencodeGatewayEnv(launches: readonly GatewayLaunch[], own = process.env.OPENCODE_CONFIG_CONTENT): Record<string, string> | undefined {
  const cfg = opencodeGatewayConfig(launches, { provider: opencodeProviderId, tokenVar: opencodeTokenVar }, own);
  return cfg ? { ...cfg.env, OPENCODE_CONFIG_CONTENT: cfg.content } : undefined;
}

/**
 * OpenCode's config for the gateways turned on for it (`OPENCODE_CONFIG_CONTENT`, which OpenCode merges
 * over the person's own config): one provider per gateway, through the relay, its key an environment
 * variable that holds the relay token. The npm package is the AI SDK provider for the protocol the
 * gateway speaks, which OpenCode installs itself.
 */
export function opencodeGatewayConfig(launches: readonly GatewayLaunch[], ids: { provider(id: string): string; tokenVar(id: string): string }, base?: string): { content: string; env: Record<string, string> } | undefined {
  if (!launches.length) return undefined;
  let config: Record<string, unknown> = {};
  if (base) {
    try {
      const parsed = JSON.parse(base) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) config = parsed as Record<string, unknown>;
    } catch {
      // The person's own inline config cannot be read: Devpilot's alone.
    }
  }
  const providers: Record<string, unknown> = { ...((config.provider as Record<string, unknown> | undefined) ?? {}) };
  const env: Record<string, string> = {};
  for (const l of launches) {
    const npm = l.protocol === 'anthropic' ? '@ai-sdk/anthropic' : l.protocol === 'responses' ? '@ai-sdk/openai' : '@ai-sdk/openai-compatible';
    const variable = ids.tokenVar(l.id);
    env[variable] = l.token;
    providers[ids.provider(l.id)] = {
      npm,
      name: l.name,
      options: { baseURL: `${l.base}/v1`, apiKey: `{env:${variable}}` },
      models: Object.fromEntries(l.models.map(m => [m.id, {
        name: modelLabel(m),
        ...(m.tools !== undefined ? { tool_call: m.tools } : {}),
        ...(m.reasoning !== undefined ? { reasoning: m.reasoning } : {}),
        ...(m.vision !== undefined ? { attachment: m.vision } : {}),
        ...(m.context || m.output ? { limit: { context: m.context ?? 0, output: m.output ?? 0 } } : {}),
      }])),
    };
  }
  return { content: JSON.stringify({ ...config, provider: providers }), env };
}
