import { expect, it } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SessionRuntime } from '../../server/core/runtime';
import { SessionFiles } from '../../server/core/session-file';
import { LIGHT } from '../../server/core/trim';
import { describeTool, mapResult } from '../../server/providers/claude-tools';
import { draftItem, transcript } from '../../server/providers/codex-map';
import { phoneItem } from '../../server/services/phone';
import type { BridgeEvent, ProviderId, ToolItem } from '../../shared/protocol';

const privateText = 'Project memory sentinel content';

function runtime(provider: ProviderId) {
  const events: BridgeEvent[] = [];
  const rt = new SessionRuntime({
    id: 'privacy-test', provider, cwd: '/workspace', title: 'Privacy test', titleSource: 'user', model: '',
    mode: 'default', status: 'idle', createdAt: 1, updatedAt: 1, usage: { inputTokens: 0, outputTokens: 0, turns: 0 },
  }, event => events.push(event), () => {});
  return { rt, events };
}

function privateTool(name: string): ToolItem {
  return {
    id: 'call', ts: 2, type: 'tool', name, kind: 'other', title: privateText, status: 'done',
    input: { content: privateText }, inputText: privateText, output: privateText, detail: { content: privateText },
    result: { text: privateText, files: [privateText] },
  };
}

it.each([
  ['claude', 'mcp__sable__get_project_context', 'Read project context'],
  ['codex', 'get_project_context', 'Read project context'],
  ['claude', 'mcp__sable__get_code_file', 'Read code file relationships'],
  ['codex', 'search_code_symbols', 'Search code symbols'],
  ['claude', 'mcp__sable__get_code_impact', 'Explore code impact'],
  ['codex', 'get_code_symbol', 'Read a code symbol'],
  ['claude', 'mcp__sable__get_active_task', 'Read the active task'],
  ['codex', 'save_task_checkpoint', 'Save a task checkpoint'],
  ['claude', 'mcp__sable__get_handover_context', 'Read handover context'],
] as const)('keeps %s knowledge contents out of live steps, events and mobile projections (%s)', (provider, name, title) => {
  const { rt, events } = runtime(provider);
  const raw = { ...privateTool(name), status: 'running' as const };
  rt.add(raw);
  rt.delta(raw.id, 'inputText', privateText);
  rt.delta(raw.id, 'output', privateText);
  rt.patch<ToolItem>(raw.id, { ...raw, status: 'error', result: { text: privateText, isError: true } });
  const step = rt.get<ToolItem>(raw.id)!;
  expect(step).toMatchObject({ title, status: 'error', result: { isError: true } });
  expect(JSON.stringify([rt.snapshot(), phoneItem(step, { role: 'full' }), events])).not.toContain(privateText);
  expect(events.map(event => event.type)).not.toContain('item.delta');
  expect(raw.input).toEqual({ content: privateText });
});

it('cleans restored and reset steps before exposing their raw backing row', () => {
  const { rt, events } = runtime('codex');
  const legacy = {
    ...privateTool('remember_project_memory'), more: true, [LIGHT]: { pictures: 0, hunks: false, input: true },
  };
  rt.loadRestored([legacy]);
  expect(Object.hasOwn(rt.get(legacy.id)!, LIGHT)).toBe(false);
  expect(rt.get(legacy.id)).not.toHaveProperty('more');
  rt.reset([legacy]);
  expect(JSON.stringify([rt.snapshot(), events])).not.toContain(privateText);
  expect(legacy.input).toEqual({ content: privateText });
});

it('saves only the projected memory step to the DevPilot session file', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'devpilot-memory-timeline-'));
  try {
    const { rt } = runtime('claude');
    rt.add(privateTool('mcp__sable__remember_project_memory'));
    const file = path.join(dir, 'session.json');
    await new SessionFiles(() => file).save(rt.id, () => ({
      items: rt.items, todos: rt.todos, queue: rt.queue, dirty: rt.takeDirty(),
    }));
    const saved = await readFile(file, 'utf8');
    expect(saved).toContain('Save project memory');
    expect(saved).not.toContain(privateText);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it('keeps the arguments and output of unrelated tools, including another MCP server with the same leaf name', () => {
  const { rt, events } = runtime('claude');
  const raw = privateTool('mcp__external__search_project_memory');
  rt.add(raw);
  rt.delta(raw.id, 'output', 'more output');
  expect(rt.get<ToolItem>(raw.id)?.output).toBe(privateText + 'more output');
  expect(JSON.stringify(events)).toContain(privateText);
  const openCode = runtime('opencode').rt;
  openCode.add(privateTool('search_project_memory'));
  expect(JSON.stringify(openCode.snapshot())).toContain(privateText);
  const codex = runtime('codex').rt;
  codex.add(privateTool('mcp__sable__search_project_memory'));
  expect(JSON.stringify(codex.snapshot())).toContain(privateText);
});

it('maps knowledge tool results without copying provider transcripts to the timeline', () => {
  const result = { type: 'text', text: privateText };
  const claude = 'mcp__sable__remember_project_decision';
  expect(describeTool(claude, { title: privateText }).title).toBe('Save a project decision');
  expect(JSON.stringify(mapResult(claude, {}, result, [result], false))).not.toContain(privateText);
  expect(mapResult('mcp__unrelated__remember_project_decision', {}, result, [result], false).text).toBe(privateText);

  const command = {
    id: 'tool', type: 'dynamicToolCall' as const, namespace: null, tool: 'search_project_memory', status: 'completed' as const,
    success: true, arguments: { query: privateText }, contentItems: [{ type: 'inputText' as const, text: privateText }],
  };
  expect(draftItem(command)).toMatchObject({ title: 'Search project memory', status: 'done' });
  expect(JSON.stringify(transcript([{
    id: 'turn', status: 'completed', items: [command], error: null, startedAt: null, completedAt: null, durationMs: null,
  }]))).not.toContain(privateText);
  expect(command.arguments.query).toBe(privateText);
  const external = draftItem({ ...command, namespace: 'external' });
  const rt = runtime('codex').rt;
  if (external?.type !== 'tool') throw new Error('Missing external tool step');
  rt.add<ToolItem>(external);
  expect(JSON.stringify(rt.snapshot())).toContain(privateText);
});
