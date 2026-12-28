/**
 * The pure rules of gateways (`shared/gateway.ts`): where an address lies and what plain http may carry
 * there, the root every protocol's path hangs off, which protocol each agent speaks, how a models
 * listing reads (OpenAI, Anthropic, OpenRouter, LM Studio, Ollama), which models an agent may be offered,
 * which keys may be used, what a group of gateways offers and refuses, and what Subscription Only lets an automatic choice land on.
 */
import { describe, expect, it } from 'vitest';
import {
  allowedModels,
  gatewayAddress,
  hostScope,
  keyHint,
  keyRefused,
  groupBlocked,
  groupOf,
  mayUse,
  kindFromId,
  modelBlocked,
  protocolFor,
  readModels,
  subscriptionOnlyAllows,
  usableModels,
  withCapabilities,
  GATEWAY_PRESETS,
  type GatewayInfo,
  type GatewayKeyInfo,
  type GatewayModel,
} from '@shared/gateway';
import { isApiKeyAuth } from '../server/core/limit-refresh';
import { GATEWAY_METHOD } from '@shared/gateway';

describe('where an address lies', () => {
  it('knows this computer, the tailnet, the home network and the internet', () => {
    expect(hostScope('localhost')).toBe('loopback');
    expect(hostScope('127.0.0.1')).toBe('loopback');
    expect(hostScope('[::1]')).toBe('loopback');
    expect(hostScope('100.101.102.103')).toBe('tailnet');
    expect(hostScope('100.64.0.1')).toBe('tailnet');
    expect(hostScope('100.128.0.1')).toBe('public');
    expect(hostScope('fd7a:115c:a1e0::1')).toBe('tailnet');
    expect(hostScope('desk.tail1234.ts.net')).toBe('tailnet');
    expect(hostScope('192.168.1.20')).toBe('lan');
    expect(hostScope('10.0.0.5')).toBe('lan');
    expect(hostScope('172.20.1.1')).toBe('lan');
    expect(hostScope('172.32.1.1')).toBe('public');
    expect(hostScope('fe80::1')).toBe('lan');
    expect(hostScope('nas.local')).toBe('lan');
    expect(hostScope('desk')).toBe('lan');
    expect(hostScope('openrouter.ai')).toBe('public');
    expect(hostScope('8.8.8.8')).toBe('public');
  });

  it('takes a root and refuses what would leak a key', () => {
    expect(gatewayAddress('http://127.0.0.1:8317/v1/')).toEqual({ ok: true, root: 'http://127.0.0.1:8317', scope: 'loopback', plain: false });
    expect(gatewayAddress('localhost:4000')).toEqual({ ok: true, root: 'http://localhost:4000', scope: 'loopback', plain: false });
    expect(gatewayAddress('https://openrouter.ai/api/v1')).toEqual({ ok: true, root: 'https://openrouter.ai/api', scope: 'public', plain: false });
    expect(gatewayAddress('openrouter.ai/api')).toMatchObject({ ok: true, root: 'https://openrouter.ai/api' });
    // The tailnet is encrypted by Tailscale: plain http is no risk there.
    expect(gatewayAddress('http://desk.tail1234.ts.net:8317')).toEqual({ ok: true, root: 'http://desk.tail1234.ts.net:8317', scope: 'tailnet', plain: false });
    expect(gatewayAddress('100.90.1.2:8317')).toMatchObject({ ok: true, scope: 'tailnet', plain: false });
    // The home network: allowed once the person accepts it.
    expect(gatewayAddress('http://192.168.1.20:8317')).toMatchObject({ ok: true, scope: 'lan', plain: true });
    expect(gatewayAddress('https://192.168.1.20:8317')).toMatchObject({ ok: true, scope: 'lan', plain: false });
    // Never plain http on the internet, never a key in the address.
    expect(gatewayAddress('http://example.com')).toMatchObject({ ok: false });
    expect(gatewayAddress('https://me:secret@example.com')).toMatchObject({ ok: false });
    expect(gatewayAddress('https://example.com/v1?key=x')).toMatchObject({ ok: false });
    expect(gatewayAddress('ftp://example.com')).toMatchObject({ ok: false });
    expect(gatewayAddress('')).toMatchObject({ ok: false });
  });

  it('gives every preset an address it accepts', () => {
    for (const p of Object.values(GATEWAY_PRESETS)) if (p.url) expect(gatewayAddress(p.url)).toMatchObject({ ok: true });
  });
});

describe('protocols', () => {
  it('pairs each agent with a protocol it speaks', () => {
    expect(protocolFor({ protocols: ['anthropic', 'responses', 'chat'] }, 'claude')).toBe('anthropic');
    expect(protocolFor({ protocols: ['responses'] }, 'codex')).toBe('responses');
    expect(protocolFor({ protocols: ['chat'] }, 'codex')).toBeUndefined();
    expect(protocolFor({ protocols: ['chat'] }, 'claude')).toBeUndefined();
    expect(protocolFor({ protocols: ['anthropic', 'chat'] }, 'opencode')).toBe('chat');
    expect(protocolFor({ protocols: ['anthropic', 'chat'] }, 'demo')).toBeUndefined();
  });
});

describe('models', () => {
  it('reads OpenAI, Anthropic, OpenRouter, LM Studio and Ollama listings', () => {
    const openai = readModels({ object: 'list', data: [{ id: 'gpt-6-astra', object: 'model' }, { id: 'text-embedding-3-large' }, { id: 'gpt-6-astra' }] });
    expect(openai).toEqual([{ id: 'gpt-6-astra', kind: 'chat' }, { id: 'text-embedding-3-large', kind: 'embedding' }]);
    const anthropic = readModels({ data: [{ id: 'claude-x', display_name: 'Claude X', type: 'model' }] });
    expect(anthropic).toEqual([{ id: 'claude-x', name: 'Claude X', kind: 'chat' }]);
    const openrouter = readModels({ data: [
      { id: 'vendor/coder', name: 'Coder', context_length: 262144, supported_parameters: ['tools', 'reasoning'], architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] }, top_provider: { max_completion_tokens: 32000 } },
      { id: 'vendor/plain', supported_parameters: ['temperature'], architecture: { input_modalities: ['text'], output_modalities: ['text'] } },
      { id: 'vendor/painter', architecture: { input_modalities: ['text'], output_modalities: ['image'] } },
    ] });
    expect(openrouter[0]).toEqual({ id: 'vendor/coder', name: 'Coder', kind: 'chat', tools: true, reasoning: true, vision: true, context: 262144, output: 32000 });
    expect(openrouter[1]).toMatchObject({ tools: false, vision: false });
    expect(openrouter[2].kind).toBe('image');
    const lmstudio = readModels({ data: [{ id: 'qwen-coder', type: 'llm', max_context_length: 32768, capabilities: ['tool_use'] }, { id: 'nomic-embed', type: 'embeddings' }, { id: 'llava', type: 'vlm' }] });
    expect(lmstudio).toEqual([
      { id: 'qwen-coder', kind: 'chat', tools: true, context: 32768 },
      { id: 'nomic-embed', kind: 'embedding' },
      { id: 'llava', kind: 'chat', vision: true },
    ]);
    const ollama = readModels({ models: [{ name: 'qwen3:8b', model: 'qwen3:8b' }] });
    expect(ollama).toEqual([{ id: 'qwen3:8b', kind: 'chat' }]);
    expect(readModels(null)).toEqual([]);
    expect(readModels({ data: [null, 3, { id: '' }] })).toEqual([]);
  });

  it('never guesses a capability, and adds only what a probe says', () => {
    const m = { id: 'x', kind: 'chat' as const };
    expect(withCapabilities(m, { tools: true, vision: undefined })).toEqual({ id: 'x', kind: 'chat', tools: true });
    expect(kindFromId('whisper-1')).toBe('audio');
    expect(kindFromId('gpt-image-2')).toBe('image');
    expect(kindFromId('bge-reranker')).toBe('other');
    expect(kindFromId('gemini-4-argon')).toBe('chat');
    expect(kindFromId('claude-opus-5-5')).toBe('chat');
  });

  it('offers only chat models that can use tools, and only those left on', () => {
    const probe = { at: 0, reached: true, protocols: {}, modelsAnswer: 'yes' as const, models: [
      { id: 'a', kind: 'chat' as const, tools: true },
      { id: 'b', kind: 'chat' as const },
      { id: 'c', kind: 'chat' as const, tools: false },
      { id: 'e', kind: 'embedding' as const },
    ] };
    expect(usableModels({ probe }).map(m => m.id)).toEqual(['a', 'b']);
    expect(usableModels({ probe, enabledModels: ['b', 'c'] }).map(m => m.id)).toEqual(['b']);
    expect(modelBlocked(probe.models[2])).toBe('Cannot use tools');
    // What a request may name: nothing listed and nothing chosen leaves it to the gateway; all turned off allows none.
    expect([...allowedModels({ probe })!]).toEqual(['a', 'b']);
    expect(allowedModels({ probe: { ...probe, models: [] } })).toBeUndefined();
    expect(allowedModels({ probe, enabledModels: [] })!.size).toBe(0);
    expect(modelBlocked(probe.models[3])).toBe('An embedding model');
  });
});

describe('keys', () => {
  const key = (id: string, more: Partial<GatewayKeyInfo> = {}): GatewayKeyInfo => ({ id, label: id, authorized: true, enabled: true, state: 'ok', ...more });

  it('calls a key refused only when the models list was, or no protocol took it', () => {
    expect(keyRefused({ modelsAnswer: 'yes', protocols: { anthropic: 'yes', responses: 'auth', chat: 'auth' } })).toBe(false);
    expect(keyRefused({ modelsAnswer: 'yes', protocols: { anthropic: 'no', responses: 'auth' } })).toBe(true);
    expect(keyRefused({ modelsAnswer: 'auth', protocols: { anthropic: 'yes' } })).toBe(true);
    expect(keyRefused({ modelsAnswer: 'no', protocols: { anthropic: 'no' } })).toBe(false);
  });

  it('uses only what may be used, in the person\'s order', () => {
    const keys = [key('a', { lastUsedAt: 30 }), key('b', { lastUsedAt: 10 }), key('c', { authorized: false }), key('d', { enabled: false }), key('e', { state: 'refused' }), key('f', { state: 'unread' })];
    expect(mayUse(keys).map(k => k.id)).toEqual(['a', 'b', 'f']);
  });

  it('shows at most the last four characters of a long key', () => {
    expect(keyHint('sk-1234567890abcd')).toBe('abcd');
    expect(keyHint('short')).toBeUndefined();
  });
});

describe('billing', () => {
  it('lets an automatic choice land only on a subscription or local hardware in Subscription Only', () => {
    expect(subscriptionOnlyAllows('subscription')).toBe(true);
    expect(subscriptionOnlyAllows('local')).toBe(true);
    expect(subscriptionOnlyAllows('metered')).toBe(false);
    expect(subscriptionOnlyAllows('unknown')).toBe(false);
  });

  it('reads a gateway account as an API, so no limits are read and no automatic move lands on it', () => {
    expect(isApiKeyAuth({ loggedIn: true, method: GATEWAY_METHOD, plan: 'CLIProxyAPI' })).toBe(true);
  });
});

describe('groups', () => {
  const member = (id: string, more: Partial<GatewayInfo> = {}): GatewayInfo => ({
    id, name: id, kind: 'litellm', url: `http://127.0.0.1/${id}`, source: { kind: 'external' }, billing: 'metered', authStyle: 'bearer', protocols: ['anthropic', 'responses'], keys: [], scope: 'loopback', createdAt: 1, ...more,
  });
  const probe = (models: GatewayModel[], reached = true) => ({ at: 1, reached, protocols: {}, modelsAnswer: 'yes' as const, models });
  const group = member('g', { kind: 'group', url: '', source: { kind: 'group', members: ['a', 'b'] }, protocols: [] });

  it('never crosses payers, and never spreads a plan', () => {
    expect(groupBlocked(member('a'))).toBeUndefined();
    expect(groupBlocked(member('a'), 'metered')).toBeUndefined();
    expect(groupBlocked(member('a', { billing: 'local' }), 'metered')).toBe('Runs on your hardware');
    expect(groupBlocked(member('a', { billing: 'subscription' }))).toBe('Runs on a subscription');
    expect(groupBlocked(member('a', { source: { kind: 'chatgpt' } }))).toBe('Runs on a subscription');
    expect(groupBlocked(member('a', { billing: 'unknown' }))).toMatch(/who pays/);
    expect(groupBlocked(group)).toBe('Is a group itself');
  });

  it('offers what any of its gateways offers, with what holds wherever it runs', () => {
    const whole = groupOf(group, [
      member('a', { probe: probe([{ id: 'm1', kind: 'chat', tools: true, vision: true, context: 200_000 }, { id: 'only-a', kind: 'chat' }]) }),
      member('b', { protocols: ['responses', 'chat'], probe: probe([{ id: 'm1', kind: 'chat', tools: true, vision: false, context: 128_000 }, { id: 'vendor/m1', kind: 'chat' }]) }),
      // Never read yet: says nothing about what the group speaks.
      member('c', { protocols: [] }),
    ]);
    expect(whole.protocols).toEqual(['responses']);
    expect(usableModels(whole).map(m => m.id)).toEqual(['m1', 'only-a', 'vendor/m1']);
    expect(whole.probe!.models[0]).toEqual({ id: 'm1', kind: 'chat', tools: true, vision: false, context: 128_000 });
    expect(groupOf(group, [member('a', { probe: probe([], false) })]).probe).toMatchObject({ reached: false, problem: 'None of its gateways could be reached.' });
  });
});
