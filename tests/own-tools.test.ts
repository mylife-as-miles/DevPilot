import { describe, expect, it, vi } from 'vitest';
import type { TimelineItem, ToolItem, UserItem } from '../shared/protocol';
import { DEFAULT_SETTINGS } from '../shared/protocol';
import { cardShows, rootShape } from '../shared/turn-live-index';
import { hasWork, workLabel } from '../shared/work-label';
import { describeTool } from '../server/providers/claude-tools';
import { OWN_NAMESPACE, OWN_TOOLS, ownToolById, ownToolByName, ownToolId, ownToolOfCall, ownToolSchema, ownToolsFor } from '../server/providers/own-tools';
import { phoneItem, phonePatch } from '../server/services/phone';
import { deskItem } from '../server/services/web-desk';
import { shapeOf } from '../src/features/timeline/turns';

vi.mock('@desk/features/timeline/lead-in', () => import('../src/features/timeline/lead-in'));
const { shapeOf: phoneShapeOf } = await import('../mobile/src/lib/turns');

const step = (over: Partial<ToolItem>): ToolItem => ({ id: 's1', ts: 1, type: 'tool', name: 'show_proof', kind: 'proof', title: 'Proof', status: 'done', detail: {}, ...over }) as ToolItem;
const proposal: ToolItem['proposal'] = { state: 'waiting', root: '/home/someone/secret-project', trial: { ok: true }, check: { id: 'x', kind: 'command', say: 'Run the linter', run: 'pnpm lint' } };

describe("Devpilot's own tools: one registry for both agents", () => {
  it('is matched by its exact names only', () => {
    for (const t of OWN_TOOLS) {
      expect(ownToolByName(t.name)).toBe(t);
      expect(ownToolById(ownToolId(t))).toBe(t);
      expect(ownToolById(`mcp__other__${t.name}`)).toBeUndefined();
      expect(ownToolByName(`x_${t.name}`)).toBeUndefined();
    }
    expect(ownToolByName(undefined)).toBeUndefined();
  });

  it("is matched in a Codex call in Devpilot's namespace or outside any, never in another's", () => {
    for (const t of OWN_TOOLS) {
      expect(ownToolOfCall(t.name, OWN_NAMESPACE)).toBe(t);
      expect(ownToolOfCall(t.name, null)).toBe(t);
      expect(ownToolOfCall(t.name, 'other')).toBeUndefined();
    }
    expect(ownToolOfCall(5, null)).toBeUndefined();
  });

  it("goes to a chat's own agent, never to a sub-agent, a read-only check or the Customize chat", () => {
    const names = (meta?: Parameters<typeof ownToolsFor>[1], settings = DEFAULT_SETTINGS) => ownToolsFor(settings, meta).map((t) => t.name);
    expect(names({ id: 'chat' })).toEqual(['propose_check', 'show_proof', 'record_proof', 'propose_brief', 'recall_chats', 'propose_skill']);
    expect(names(undefined)).toEqual([]);
    expect(names({ id: 'sub-1' })).toEqual([]);
    expect(names({ id: 'chat', options: { readOnly: true } })).toEqual([]);
    expect(names({ id: 'chat', custom: true } as never)).toEqual([]);
    // With the checks off nobody is asked to propose one; proof stays.
    expect(names({ id: 'chat' }, { ...DEFAULT_SETTINGS, projectChecks: false })).toEqual(['show_proof', 'record_proof', 'propose_brief', 'recall_chats', 'propose_skill']);
  });

  it('has a closed JSON schema with every parameter described', () => {
    for (const t of OWN_TOOLS) {
      const schema = ownToolSchema(t) as { type: string; additionalProperties: unknown; properties: Record<string, unknown> };
      expect(schema.type).toBe('object');
      expect(schema.additionalProperties).toBe(false);
      expect(Object.keys(schema.properties)).toEqual(Object.keys(t.shape));
      expect(JSON.stringify(schema)).not.toContain('$schema');
    }
  });

  it('describes a call while it is still being written, whatever it holds', () => {
    for (const t of OWN_TOOLS) for (const input of [undefined, null, {}, [], 'x', 7, { say: 5, claims: 'no', action: {} }, { claims: [null, { say: 3 }] }]) {
      const d = describeTool(ownToolId(t), input as never);
      expect(typeof d.title).toBe('string');
      expect(d.title.length).toBeGreaterThan(0);
      expect(d.title.length).toBeLessThan(400);
    }
  });
});

describe('a proposed check and a proof in the conversation', () => {
  it('stands in its place as a card; a refused call folds with the steps', () => {
    for (const kind of ['proposal', 'proof'] as const) {
      expect(shapeOf(step({ kind }))).toBe('g');
      expect(shapeOf(step({ kind, status: 'running' }))).toBe('g');
      expect(rootShape(step({ kind }))).toBe('visible');
      for (const status of ['error', 'denied', 'cancelled'] as const) {
        expect(cardShows({ status })).toBe(false);
        expect(shapeOf(step({ kind, status }))).toBe('w');
        expect(rootShape(step({ kind, status }))).toBe('step');
      }
    }
  });

  it('reaches a phone by its title, as a widget it cannot draw: no path, no command, no picture ids', () => {
    for (const it of [step({ kind: 'proposal', name: 'propose_check', title: 'Check: Run the linter', proposal }), step({ proof: { at: 1, claims: [{ say: 'It works', evidence: [{ kind: 'picture', id: 'secret-id', at: 1, width: 1, height: 1 }] }] } })]) {
      const sent = phoneItem(it) as unknown as ToolItem;
      expect(sent.kind).toBe('widget');
      expect(sent.title).toBe(it.title);
      expect(JSON.stringify(sent)).not.toMatch(/secret|pnpm lint/);
      // The phone's own turn view keeps it in its place, as the desktop does.
      expect(phoneShapeOf(sent)).toBe(shapeOf(it));
      expect(phoneItem({ ...it, status: 'error' })).toMatchObject({ kind: 'other' });
      expect(phonePatch({ proposal: it.proposal, proof: it.proof, kind: it.kind } as Partial<TimelineItem>)).toBeNull();
    }
  });

  it("reaches a paired browser as a plain step: neither the project's folder nor what was recorded", () => {
    const sent = deskItem(step({ kind: 'proposal', proposal, title: 'Check: Run the linter' })) as ToolItem;
    expect(sent.title).toBe('Check: Run the linter');
    expect(sent.proposal).toBeUndefined();
    expect(JSON.stringify(sent)).not.toContain('secret-project');
  });
});

describe('what the checks found', () => {
  const message: UserItem = {
    id: 'u1', ts: 1, type: 'user', state: 'sent', text: 'The check `Project checks` failed (1 failing). …',
    until: { check: { command: 'Project checks', round: 1, rounds: 2, passed: false, exitCode: null, failing: 1, durationMs: 5, output: 'src/a.ts:3' }, project: { round: 1, rounds: 2, hits: [{ check: 'x', path: 'src/a.ts', line: 3, text: 'setTimeout(focus, 0)' }], says: { x: 'No' } } },
  };

  it("is Devpilot's message and no message of the person's", () => {
    expect(shapeOf(message)).toBe('M');
    expect(rootShape(message)).toBe('command');
  });

  it('reaches a phone as the check it knows, without the places', () => {
    const sent = phoneItem(message) as unknown as UserItem;
    expect(sent.until?.check).toMatchObject({ command: 'Project checks', failing: 1 });
    expect(JSON.stringify(sent)).not.toContain('"hits"');
  });

  it('keeps the chat at work while the checks run', () => {
    expect(hasWork({ checking: 1 })).toBe(true);
    expect(workLabel({ checking: 1 })).toBe('Running the checks');
    expect(workLabel({})).toBeNull();
  });
});
