import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { App } from '../server/app';
import { phoneItem, phonePatch } from '../server/services/phone';
import { DemoProvider } from '../server/providers/demo';
import { agentWorkflow, workflowInstructions } from '../server/core/workflows';
import type { UserItem } from '../shared/protocol';
import { parseWorkflow, queuedWorkflowError, workflowDraft } from '../shared/workflows';

it.each([
  ['Fix the parser', 'rigorous'],
  ['Audit the migration', 'review'],
  ['Reduce latency', 'optimization'],
  ['Reduce material without losing stiffness', 'optimization'],
  ['Design a bracket minimizing mass', 'optimization'],
  ['Increase capacity while maximising stiffness', 'optimization'],
  ['Reduce weight', 'optimization'],
  ['Keep working until tests pass', 'autonomous'],
  ['standard benchmark this', 'standard'],
  ['rigorous audit this', 'rigorous'],
  ['review regressions', 'review'],
])('routes the selected task %s', (input, mode) => {
  for (const command of ['/poteto-mode', '/pstack:poteto-mode']) {
    expect(parseWorkflow(`${command} ${input}`)?.mode).toBe(mode);
  }
});

it('keeps multiline tasks intact when switching workflows and leaves unrelated commands alone', () => {
  const task = 'Find the hang\n  in checkout.ts ';
  const next = workflowDraft('autonomous', workflowDraft('rigorous', task));
  expect(parseWorkflow(next)?.task).toBe(task);
  expect(workflowDraft('standard', next)).toBe(task);
  expect(parseWorkflow('/poteto-mode-extra text')).toBeUndefined();
  expect(agentWorkflow('/model demo')).toBeUndefined();
  expect(agentWorkflow('explain /poteto-mode')).toBeUndefined();
  expect(() => agentWorkflow('/poteto-mode optimization /until pnpm test')).toThrow(/slash command/);
});

it('refuses review or incomplete drafts before a queue edit can reserve a recovery receipt', () => {
  expect(queuedWorkflowError(parseWorkflow('/poteto-mode rigorous')!)).toContain('<task>');
  expect(queuedWorkflowError(parseWorkflow('/poteto-mode review check this')!)).toContain('Independent Review');
  expect(queuedWorkflowError(parseWorkflow('/poteto-mode rigorous refactor the service')!)).toBeUndefined();
});

it('keeps workflow mode patches separate from the phone’s agent workflow run data', () => {
  const card = { type: 'user', id: 'work', text: 'Inspect the tests', ts: 1, state: 'sent', workflowMode: 'autonomous' } as const;
  expect(phoneItem(card)).toMatchObject(card);
  expect(phonePatch({ workflowMode: 'optimization' })).toEqual({ workflowMode: 'optimization' });
});

it('bounds experiments, preserves permissions and requires evidence before accepting an improvement', () => {
  expect(workflowInstructions('autonomous')).toMatch(/at most 3 iterations.*progress stalls/);
  expect(workflowInstructions('optimization')).toMatch(/baseline.*incomparable.*at most 3 candidates.*regression tests passing.*plateau/);
  for (const mode of ['rigorous', 'autonomous', 'optimization'] as const) {
    expect(workflowInstructions(mode)).toContain('approval before destructive actions, additional paid work or invoking another agent');
    expect(workflowInstructions(mode)).toContain('Never approve your own changes');
    expect(workflowInstructions(mode)).toContain('handover');
  }
});

it('keeps the task separate through dispatch, deduplication, queue return and the next standard turn', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'devpilot-workflow-'));
  const received: { text: string; offset?: number }[] = [];
  const app = new App({ home, quiet: true, providers: [ctx => {
    const provider = new DemoProvider(ctx, { speed: 0 });
    const open = provider.open.bind(provider);
    provider.open = async (rt, options) => {
      const handle = await open(rt, options);
      handle.send = async (item, send) => {
        send?.check?.();
        received.push({ text: item.text, offset: send?.personalOffset });
        if (received.length === 1) return;
        rt.taken(item.id);
      };
      return handle;
    };
    return provider;
  }] });
  try {
    const { session } = await app.call('session.create', { cwd: home, provider: 'demo', mode: 'plan' });
    const rt = app.runtime(session.id);
    const send = (text: string, submitId?: string) => app.call('session.send', { sessionId: rt.id, text, submitId });
    await expect(send('/poteto-mode')).rejects.toThrow(/<task>/);
    await expect(send('/poteto-mode review this change')).rejects.toThrow(/Independent Review/);
    expect(received).toHaveLength(0);
    const task = 'Fix the parser\n\nDo not change the API';
    const text = workflowDraft('rigorous', task);
    await send(text, 'submission-1');
    await send(text, 'submission-1');
    expect(received).toHaveLength(1);
    expect(received[0].text.slice(received[0].offset)).toBe(task);
    expect(received[0].text).toContain('Rigorous workflow');
    expect(received[0].text).not.toContain('poteto-mode');
    const card = rt.items.find((i): i is UserItem => i.type === 'user')!;
    expect(card).toMatchObject({ text: task, workflowMode: 'rigorous' });
    expect(rt.meta.mode).toBe('plan');
    expect(rt.returnUntaken({ ids: new Set([card.id]) })).toBe(1);
    expect(rt.queue[0].text).toBe(text);
    await expect(app.call('queue.update', { sessionId: rt.id, id: rt.queue[0].id, text: '/poteto-mode review inspect' })).rejects.toThrow(/Independent Review/);
    expect(rt.queue[0].text).toBe(text);
    await app.call('queue.sendNow', { sessionId: rt.id, id: rt.queue[0].id });
    await vi.waitFor(() => expect(received).toHaveLength(2));
    expect(received[1].text).toBe(received[0].text);
    await send('/poteto-mode standard plain');
    await send('normal');
    expect(received.slice(2).map(r => r.text)).toEqual(['plain', 'normal']);
    expect(rt.items.filter(i => i.type === 'user').slice(-2).every(i => !Object.hasOwn(i, 'workflowMode'))).toBe(true);
  } finally {
    await app.dispose();
    await rm(home, { recursive: true, force: true });
  }
});
