import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '../../server/app';
import { SessionRuntime } from '../../server/core/runtime';
import { runSubAgent } from '../../server/core/sub-agent';
import { ClaudeProvider } from '../../server/providers/claude';
import { CodexProvider } from '../../server/providers/codex';
import type { CodexRpc } from '../../server/providers/codex-rpc';
import { callKnowledge, knowledgeToolId } from '../../server/providers/knowledge-tool';
import { OpenCodeProvider } from '../../server/providers/opencode';
import type { AcpClient } from '../../server/providers/opencode-acp';
import { registerIntelligence } from '../../server/services/intelligence';
import { Intelligence } from '../../server/intelligence/service';
import { graphScope } from '../../server/intelligence/graph';
import { projectScope } from '../../server/intelligence/scope';
import type { Provider, ProviderContext, ProviderSession } from '../../server/providers/types';
import type { UserItem } from '../../shared/protocol';
import { nativePersonalWords } from '../../shared/synthetic';

vi.setConfig({ testTimeout: 15_000 });
const close: (() => Promise<void>)[] = [];
afterEach(async () => { while (close.length) await close.pop()!(); });

async function fixture() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'devpilot-knowledge-provider-'));
  close.push(() => rm(dir, { recursive: true, force: true }));
  const cwd = path.join(dir, 'repo');
  const home = path.join(dir, 'profile');
  await mkdir(cwd);
  await mkdir(home);
  await writeFile(path.join(cwd, 'checkout.ts'), 'export const checkout = () => ({ total: 1, currency: "USD" });');
  await writeFile(path.join(home, 'state.json'), JSON.stringify({ projects: [], settings: { prewarm: false }, sessions: [], accounts: [] }));
  return { cwd, home };
}

const memory = { kind: 'technical_constraint', title: 'Preserve checkout fields', content: 'Older clients depend on the total and currency fields.', relatedFiles: ['checkout.ts'], scope: 'project' } as const;

function runtime(cwd: string) {
  return new SessionRuntime({
    id: 'claude-context', provider: 'claude', cwd, title: 'Checkout', titleSource: 'user', model: '', mode: 'default',
    createdAt: 1, updatedAt: 1, status: 'idle', usage: { inputTokens: 0, outputTokens: 0, turns: 0 },
  }, () => {}, () => {});
}

it('registers and executes the actual Claude MCP tools against RelateDB', async () => {
  const { cwd, home } = await fixture();
  const service = new Intelligence(home);
  close.push(() => service.dispose());
  const rt = runtime(cwd);
  await service.configure(rt, { enabled: true });
  const ctx: ProviderContext = { emit: () => {}, log: () => {}, knowledge: (session, name, args, id) => callKnowledge(service, session, name, args, id) };
  const provider = new ClaudeProvider(ctx);
  close.push(() => provider.dispose());
  const owner = { session: { runtime: () => rt } } as unknown as Parameters<ClaudeProvider['agentOptions']>[1];
  const options = provider.agentOptions(rt.meta, owner);
  expect(options.allowedTools).toContain(knowledgeToolId('remember_project_memory'));
  expect(options.allowedTools).toContain(knowledgeToolId('search_code_symbols'));
  expect(options.allowedTools).toContain(knowledgeToolId('get_active_task'));
  expect(options.allowedTools).toContain(knowledgeToolId('save_task_checkpoint'));
  expect(options.allowedTools).toContain(knowledgeToolId('get_handover_context'));
  type Handler = { handler(args: unknown, extra: unknown): Promise<{ content: { text: string }[]; isError: boolean }> };
  const server = options.mcpServers?.sable as unknown as { instance: { _registeredTools: Record<string, Handler> } };
  const tools = server.instance._registeredTools;
  const saved = await tools.remember_project_memory.handler(memory, { _meta: { 'claudecode/toolUseId': 'claude-memory-1' } });
  expect(saved.isError, saved.content[0].text).toBe(false);
  const id = JSON.parse(saved.content[0].text).id;
  const evidence = await tools.get_memory_evidence.handler({ memoryId: id }, {});
  expect(JSON.parse(evidence.content[0].text).evidence[0]).toMatchObject({ provider: 'claude', sessionId: rt.id, itemId: 'claude-memory-1' });
  const readOnly = provider.agentOptions({ ...rt.meta, options: { readOnly: true } }, owner);
  expect(readOnly.allowedTools).not.toContain(knowledgeToolId('remember_project_memory'));
  expect(readOnly.allowedTools).not.toContain(knowledgeToolId('get_code_file'));
  expect(readOnly.allowedTools).not.toContain(knowledgeToolId('get_active_task'));
  const plan = provider.agentOptions({ ...rt.meta, mode: 'plan' }, owner);
  expect(plan.allowedTools).toContain(knowledgeToolId('get_code_file'));
  expect(plan.allowedTools).not.toContain(knowledgeToolId('remember_project_memory'));
  expect(plan.allowedTools).not.toContain(knowledgeToolId('save_task_checkpoint'));
});

it.each(['', '/poteto-mode optimization '])('registers deterministic Codex tools through the App and augments a second prompt (%s)', async prefix => {
  const { cwd, home } = await fixture();
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  const threads = new Map<string, string>();
  let provider!: CodexProvider;
  let count = 0;
  const transport = {
    async request(method: string, params: Record<string, unknown>) {
      calls.push({ method, params });
      if (method === 'thread/start') {
        const id = 'thread-' + ++count;
        return { thread: { id, model: 'fixture' }, model: 'fixture' };
      }
      if (method === 'thread/resume') return { thread: { id: params.threadId } };
      if (method === 'turn/start') {
        const id = 'turn-' + count;
        threads.set(String(params.threadId), id);
        return { turn: { id } };
      }
      if (method === 'account/read') return { account: { type: 'apiKey' } };
      return {};
    },
  };
  const app = new App({
    home, quiet: true,
    providers: [ctx => {
      const p = new CodexProvider(ctx);
      vi.spyOn(p, 'client').mockResolvedValue(transport as unknown as CodexRpc);
      vi.spyOn(p, 'info').mockResolvedValue({ id: 'codex', name: 'Codex', installed: true, version: 'fixture', auth: { loggedIn: true } });
      vi.spyOn(p, 'caps').mockResolvedValue({
        models: [], modes: [], commands: [], skills: [], agents: [], mcpServers: [], tools: [], skillTrigger: '$',
        features: { images: false, thinking: false, rewind: false, steer: false, compact: false, fast: false },
      });
      provider = p;
      return p;
    }],
  });
  close.push(() => app.dispose());
  registerIntelligence(app);
  const first = (await app.call('session.create', { provider: 'codex', cwd, mode: 'default', title: 'First task', model: 'fixture' })).session;
  await app.call('intelligence.policy', { sessionId: first.id, policy: { enabled: true } });
  await app.call('session.send', { sessionId: first.id, text: 'Learn the current checkout contract' });
  await vi.waitFor(() => expect(threads.has('thread-1')).toBe(true));
  const start = calls.find(call => call.method === 'thread/start')!;
  expect(start.params.dynamicTools).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'remember_project_memory', type: 'function' })]));
  expect(start.params.dynamicTools).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'search_code_symbols', type: 'function' })]));
  const names = (start.params.dynamicTools as { name: string }[]).map(tool => tool.name);
  expect(names.slice(names.indexOf('get_active_task'), names.indexOf('get_active_task') + 3))
    .toEqual(['get_active_task', 'save_task_checkpoint', 'get_handover_context']);
  const session = provider.sessions.get('thread-1')!;
  const saved = await session.onRequest('item/tool/call', { tool: 'remember_project_memory', arguments: memory, turnId: 'turn-1', callId: 'call-1' }, 1);
  expect(saved).toMatchObject({ success: true });
  const invalid = await session.onRequest('item/tool/call', {
    tool: 'save_task_checkpoint', arguments: { completed: ['Changed the API'], verification: 'verified', to: 'claude' }, turnId: 'turn-1', callId: 'call-2',
  }, 3);
  expect(invalid).toMatchObject({ success: false, contentItems: [{ text: 'Invalid project knowledge arguments.' }] });
  expect((await app.call('intelligence.search', { sessionId: first.id, search: { query: 'checkout.ts' } }))[0].provider).toBe('codex');

  const second = (await app.call('session.create', { provider: 'codex', cwd, mode: 'default', title: 'Independent task', model: 'fixture' })).session;
  const words = 'Add discounts to checkout.ts';
  await app.call('session.send', { sessionId: second.id, text: prefix + words });
  await vi.waitFor(() => expect(threads.has('thread-2')).toBe(true));
  const input = calls.find(call => call.method === 'turn/start' && call.params.threadId === 'thread-2')!;
  expect(JSON.stringify(input.params.input)).toContain(memory.content);
  const cards = app.runtime(second.id).items.filter(item => item.type === 'user');
  expect(cards).toHaveLength(1);
  expect(cards[0].text).toBe(words);
  expect(cards[0].workflowMode).toBe(prefix ? 'optimization' : undefined);
  expect(JSON.stringify(input.params.input).includes('reproducible baseline')).toBe(!!prefix);
  expect((await app.call('intelligence.status', { sessionId: second.id })).delivery?.ids).toHaveLength(1);
  const found = await provider.sessions.get('thread-2')!.onRequest('item/tool/call', { tool: 'search_project_memory', arguments: { query: 'checkout.ts' } }, 2);
  expect(found).toMatchObject({ success: true });
  expect(JSON.stringify(found)).toContain(memory.title);
});

it('dispatches bounded handover tools through the registered Claude MCP endpoint', async () => {
  const { cwd } = await fixture();
  const rt = runtime(cwd);
  const checkpointId = 'b'.repeat(64);
  const handoverId = 'c'.repeat(64);
  const handover = {
    overview: vi.fn(async () => ({ task: { id: 'fixture-task', objective: { text: 'Preserve <legacy> fields.' } } })),
    saveReport: vi.fn(async () => ({ id: checkpointId, taskId: 'fixture-task', createdAt: 142, progress: ['Private fixture text'] })),
    inspect: vi.fn(async () => null),
  };
  const service = { handover } as unknown as Intelligence;
  const provider = new ClaudeProvider({ emit: () => {}, log: () => {}, knowledge: (...args) => callKnowledge(service, ...args) });
  close.push(() => provider.dispose());
  const owner = { session: { runtime: () => rt } } as unknown as Parameters<ClaudeProvider['agentOptions']>[1];
  const options = provider.agentOptions(rt.meta, owner);
  type Handler = { handler(args: unknown, extra: unknown): Promise<{ content: { text: string }[]; isError: boolean }> };
  const server = options.mcpServers?.sable as unknown as { instance: { _registeredTools: Record<string, Handler> } };
  const tools = server.instance._registeredTools;
  const task = await tools.get_active_task.handler({}, {});
  expect(task.isError).toBe(false);
  expect(task.content[0].text).toContain('\\u003clegacy\\u003e');
  expect(handover.overview).toHaveBeenCalledWith(rt, true);
  const report = { completed: ['Added the endpoint'], blockers: ['Integration test still failing'], files: ['checkout.ts'] };
  const saved = await tools.save_task_checkpoint.handler(report, { _meta: { 'claudecode/toolUseId': 'reported-checkpoint' } });
  expect(saved.isError).toBe(false);
  expect(JSON.parse(saved.content[0].text)).toEqual({ checkpointId, taskId: 'fixture-task', capturedAt: 142 });
  expect(handover.saveReport).toHaveBeenCalledWith(rt, report, 'reported-checkpoint');
  expect((await tools.get_handover_context.handler({ handoverId }, {})).content[0].text).toBe('null');
  expect(handover.inspect).toHaveBeenCalledWith(rt, handoverId, true);
  rt.update({ mode: 'plan' });
  expect((await tools.save_task_checkpoint.handler(report, {})).isError).toBe(true);
  expect(handover.saveReport).toHaveBeenCalledTimes(1);
});

it('reports an invalid on-disk store and lets prompt preparation continue', async () => {
  const { cwd, home } = await fixture();
  const service = new Intelligence(home);
  close.push(() => service.dispose());
  const rt = runtime(cwd);
  const scope = graphScope((await projectScope(rt.meta))!);
  const store = path.join(home, 'intelligence', 'projects', scope.projectId, 'knowledge');
  await mkdir(path.dirname(store), { recursive: true });
  await writeFile(store, 'invalid store marker');
  expect((await service.configure(rt, { enabled: true })).status).toBe('unavailable');
  const original = 'Change the checkout response';
  const card = rt.add<UserItem>({ type: 'user', text: original, state: 'queued' });
  const context = await service.beforePrompt(rt, card);
  expect(context).toMatchObject({ text: '', delivery: { unavailable: true, ids: [] } });
  expect(card.text).toBe(original);
  expect(await import('node:fs/promises').then(fs => fs.readFile(store, 'utf8'))).toBe('invalid store marker');
});

it('gives a delegate project-scoped context and records its own session and parent', async () => {
  const { cwd, home } = await fixture();
  const service = new Intelligence(home);
  close.push(() => service.dispose());
  const parent = runtime(cwd);
  await service.configure(parent, { enabled: true });
  await service.remember(parent, memory);
  const neighboring = path.join(path.dirname(cwd), 'neighboring');
  await mkdir(neighboring);
  const other = runtime(neighboring);
  await service.configure(other, { enabled: true });
  const external = 'A different checkout keeps a secret fee field.';
  await service.remember(other, { ...memory, content: external, relatedFiles: [] });

  const delegateFact = { ...memory, content: 'Round the discount only after calculating its total.' };
  let offered = '';
  let cardText = '';
  let childId = '';
  let savedId = '';
  const provider = {
    open: async (child: SessionRuntime) => {
      childId = child.id;
      return {
        async send(item: UserItem) {
          offered = item.text;
          cardText = child.get<UserItem>(item.id)!.text;
          child.beginTurn();
          savedId = (await service.remember(child, delegateFact)).id;
          child.add({ type: 'text', text: 'Constraint saved.', streaming: false });
          child.endTurn();
        },
        async close() {},
      } as unknown as ProviderSession;
    },
  } as unknown as Provider;
  const task = 'Check the checkout.ts discount rules.';
  const result = await runSubAgent({
    provider: () => provider, accountFor: () => undefined, defaultModel: () => 'fixture', modeFor: () => 'default',
    log: () => {}, intelligence: service,
  }, parent, { agent: 'codex', prompt: task, description: 'Check discount rules' }, 'delegate');
  expect(result).toMatchObject({ ok: true, text: expect.stringContaining('Constraint saved.') });
  expect(cardText).toBe(task);
  expect(offered).toContain(memory.content);
  expect(offered).not.toContain(external);
  expect((await service.detail(parent, savedId))?.evidence).toMatchObject([
    { provider: 'codex', sessionId: childId, parentSessionId: parent.id },
  ]);
});

it('passes project memory through the OpenCode ACP prompt and preserves the authored words', async () => {
  const { cwd, home } = await fixture();
  const prompts: { type: string; text?: string }[][] = [];
  const offeredTools: unknown[] = [];
  const acp = {
    alive: true,
    init: { agentCapabilities: {} },
    async request(method: string, params: { mcpServers?: unknown[]; prompt?: { type: string; text?: string }[] }) {
      if (method === 'session/new') {
        offeredTools.push(...params.mcpServers ?? []);
        return { sessionId: 'fixture-acp-session', configOptions: [] };
      }
      if (method === 'session/prompt') {
        prompts.push(params.prompt ?? []);
        return { stopReason: 'end_turn' };
      }
      return {};
    },
    notify() {},
    async close() {},
  };
  const app = new App({
    home, quiet: true,
    providers: [ctx => {
      const provider = new OpenCodeProvider(ctx);
      vi.spyOn(provider, 'client').mockResolvedValue(acp as unknown as AcpClient);
      vi.spyOn(provider, 'info').mockResolvedValue({ id: 'opencode', name: 'OpenCode', installed: true, auth: { loggedIn: true } });
      vi.spyOn(provider, 'servers').mockResolvedValue([]);
      vi.spyOn(provider, 'limits').mockResolvedValue([]);
      vi.spyOn(provider, 'caps').mockImplementation(async () => provider.capsOf({ models: [], commands: [], at: Date.now() }));
      return provider;
    }],
  });
  close.push(() => app.dispose());
  registerIntelligence(app);
  const writer = runtime(cwd);
  await app.intelligence.configure(writer, { enabled: true });
  const saved = await app.intelligence.remember(writer, memory);
  const { session } = await app.call('session.create', { provider: 'opencode', cwd, title: 'ACP checkout' });
  const words = 'Update checkout.ts to calculate the discount.';
  expect((await app.call('session.send', { sessionId: session.id, text: words })).ok).toBe(true);
  await vi.waitFor(() => expect(prompts).toHaveLength(1));
  const delivered = prompts[0].filter(part => part.type === 'text').map(part => part.text ?? '').join('');
  expect(delivered).toContain(memory.content);
  expect(nativePersonalWords(delivered)).toBe(words);
  expect(offeredTools).toEqual([]);
  expect((await app.call('intelligence.status', { sessionId: session.id })).delivery?.ids).toEqual([saved.id]);
});
