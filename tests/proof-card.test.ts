import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { TimelineItem, ToolItem } from '@shared/protocol';
import { proven, type ProofClaim, type ProofEvidence } from '@shared/proof';
import { clock, holds, place, shape } from '@/features/proof/play';
import { ProofCard, proofHeight } from '@/features/proof/ProofCard';
import { changedAfter, staleWords } from '@/features/proof/stale';

const state = vi.hoisted(() => ({ data: {} as Record<string, unknown> }));
vi.mock('@/state/store', () => ({ useStore: Object.assign((select: (s: typeof state) => unknown) => select(state), { getState: () => state, subscribe: () => () => {} }) }));
vi.mock('@/lib/remote', async (whole) => ({ ...(await whole<object>()), useMayCall: () => true }));
vi.mock('@/lib/bridge', () => ({ bridge: { call: vi.fn(() => new Promise(() => {})), on: () => () => {}, onStatus: () => () => {}, subscribe: () => () => {} } }));

type Items = Record<string, TimelineItem>;
const edit = (id: string, at: number, path: string, over: Partial<ToolItem> = {}) => ({ id, type: 'tool', kind: 'edit', name: 'Edit', title: '', status: 'done', ts: at - 5, endedAt: at, detail: { path }, ...over }) as ToolItem;

/** A chat's items as the store keeps them: the same object, a new revision, the ids that changed. */
function chat(first: ToolItem[]) {
  const items: Items = Object.create(null);
  for (const i of first) items[i.id] = i;
  let d: { items: Items; rev: number; changed?: { since: number; ids: string[] } } = { items, rev: 1 };
  return {
    get d() {
      return d;
    },
    write(...changed: (ToolItem | string)[]) {
      for (const c of changed) if (typeof c === 'string') delete items[c];
      else items[c.id] = c;
      d = { items, rev: d.rev + 1, changed: { since: d.rev, ids: changed.map((c) => (typeof c === 'string' ? c : c.id)) } };
    },
  };
}

describe('files changed since a proof', () => {
  it('counts each file once, from any step that ended after it', () => {
    const c = chat([edit('a', 50, '/x/a.ts'), edit('b', 150, '/x/b.ts')]);
    const n = () => staleWords(changedAfter(c.d, 100));
    expect(n()).toBe('Files changed since: 1');
    expect(staleWords(changedAfter(c.d, 200))).toBeUndefined();
    c.write(edit('c', 160, '/x/b.ts'));
    expect(n()).toBe('Files changed since: 1');
    // Under way: nothing has changed yet. Then it ends; then it turns out to have been refused.
    c.write(edit('d', 0, '/x/d.ts', { status: 'running', endedAt: undefined }));
    expect(n()).toBe('Files changed since: 1');
    c.write(edit('d', 170, '/x/d.ts'));
    expect(n()).toBe('Files changed since: 2');
    c.write(edit('d', 170, '/x/d.ts', { status: 'denied' }));
    expect(n()).toBe('Files changed since: 1');
    // A rewind takes the steps along.
    c.write('b', 'c');
    expect(n()).toBeUndefined();
  });

  it('says a shell command that changed files without a number it does not have', () => {
    const c = chat([{ ...edit('s', 150, ''), kind: 'bash', detail: { command: 'git checkout src' } } as ToolItem]);
    expect(staleWords(changedAfter(c.d, 100))).toBe('Files changed since');
  });

  it('reads every step again only when it cannot know what changed', () => {
    const c = chat([edit('a', 150, '/x/a.ts')]);
    expect(changedAfter(c.d, 100)).toHaveLength(1);
    // Two writes between two looks.
    c.write(edit('b', 150, '/x/b.ts'));
    c.write('a');
    c.write(edit('c', 150, '/x/c.ts'));
    expect([...changedAfter(c.d, 100)].sort()).toEqual(['/x/b.ts', '/x/c.ts']);
  });

  it('costs a chat of 20,000 steps nothing per event', () => {
    const many = Array.from({ length: 20_000 }, (_, i) => (i % 5 ? ({ ...edit(`i${i}`, i, `/x/${i}`), kind: 'bash', detail: { command: `pnpm test src/file-${i}.test.ts 2>&1 | tail -${i % 40} ${'x'.repeat(200)}` } } as ToolItem) : edit(`i${i}`, i, `/x/${i % 500}.ts`)));
    const c = chat(many);
    const t0 = performance.now();
    const first = changedAfter(c.d, 19_000);
    const whole = performance.now() - t0;
    const t1 = performance.now();
    for (let i = 0; i < 2000; i++) {
      c.write({ ...edit('live', 1, ''), kind: 'bash', status: 'running', endedAt: undefined, detail: { command: 'pnpm test' }, output: `${i}` } as ToolItem);
      // Same answer, same array: a card that asked does not render again.
      expect(changedAfter(c.d, 19_000)).toBe(first);
    }
    const each = (performance.now() - t1) / 2000;
    if (process.env.PROOF_TIMES) process.stderr.write(`first look ${whole.toFixed(1)} ms, each write ${(each * 1000).toFixed(1)} µs\n`);
    expect(each).toBeLessThan(0.2);
  });
});

describe('the card', () => {
  const card = (claims: ProofClaim[], items: ToolItem[] = [], at = 100) => {
    state.data = { s1: chat(items).d };
    return renderToStaticMarkup(createElement(ProofCard, { sessionId: 's1', item: { id: 'p', ts: 1, type: 'tool', kind: 'proof', name: 'show_proof', title: 'Proof', status: 'done', detail: {}, proof: { claims, at } } as ToolItem }));
  };
  const command = (over: object = {}): ProofEvidence => ({ kind: 'command', command: 'npm test', stepId: 'x', exitCode: 0, at: 1, ...over });

  it('says No proof for a claim with nothing, and for one with only a drawing', () => {
    expect(card([{ say: 'It works offline', evidence: [] }])).toContain('No proof');
    const drawn: ProofClaim = { say: 'How it goes', evidence: [{ kind: 'diagram', mermaid: 'graph TD; A-->B', at: 1 }] };
    expect(proven(drawn)).toBe(false);
    const html = card([drawn]);
    expect(html).toContain('No proof');
    expect(html).toContain('Drawn by the agent.');
    expect(card([{ say: 'Tests pass', evidence: [command()] }])).not.toContain('No proof');
  });

  it('shows a failed command as failed, however its code reads', () => {
    expect(card([{ say: 'x', evidence: [command({ exitCode: 1, failed: true })] }])).toMatch(/data-status="error".*exit 1/);
    expect(card([{ say: 'x', evidence: [command({ exitCode: 0, failing: 2, passing: 3 })] }])).toMatch(/data-status="error".*2 failing.*3 passed/);
    expect(card([{ say: 'x', evidence: [command({ exitCode: null, failed: true })] }])).toMatch(/data-status="error".*Failed/);
    const unknown = card([{ say: 'x', evidence: [command({ exitCode: null })] }]);
    expect(unknown).toContain('No exit code');
    expect(unknown).not.toContain('t-add');
  });

  it('says that files changed since, in one line', () => {
    expect(card([{ say: 'x', evidence: [command()] }], [edit('a', 150, '/x/a.ts'), edit('b', 160, '/x/b.ts')])).toContain('Files changed since: 2');
    expect(card([{ say: 'x', evidence: [command()] }], [edit('a', 50, '/x/a.ts')])).not.toContain('Files changed');
  });

  it('shows what an agent wrote as text, never as markup', () => {
    const html = card([{ say: '<img src=x onerror=alert(1)>', evidence: [command({ command: '<b>npm</b>', output: '<script>1</script>', caption: '<i>c</i>' })] }]);
    expect(html).not.toMatch(/<img src=x|<b>|<script>|<i>c/);
  });

  it('asks for no picture until it is near the view', async () => {
    const { bridge } = await import('@/lib/bridge');
    card([{ say: 'x', evidence: [{ kind: 'picture', id: 'i', width: 1280, height: 800, at: 1 }, { kind: 'recording', id: 'r', width: 960, height: 600, ms: 4000, frames: 8, at: 1 }] }]);
    expect(bridge.call).not.toHaveBeenCalled();
  });

  it('estimates a height that grows with what it holds', () => {
    const one = proofHeight({ at: 1, claims: [{ say: 'x', evidence: [command()] }] });
    const two = proofHeight({ at: 1, claims: [{ say: 'x', evidence: [command(), { kind: 'picture', id: 'i', width: 1280, height: 800, at: 1 }] }, { say: 'y', evidence: [] }] });
    expect(one).toBeGreaterThan(80);
    expect(two).toBeGreaterThan(one + 200);
  });
});

describe('a recording plays in its own time', () => {
  it('goes through what stood still quickly, and tells the real time', () => {
    expect([holds(0, 450), holds(450, 9000), holds(5, 5)]).toEqual([450, 1000, 0]);
    expect([clock(0), clock(7400), clock(60_000)]).toEqual(['0:00', '0:07', '1:00']);
  });
  it('keeps a frame of another shape whole and in the middle', () => {
    expect(place(960, 600, 960, 600)).toEqual({ x: 0, y: 0, width: 960, height: 600 });
    expect(place(300, 600, 960, 600)).toEqual({ x: 330, y: 0, width: 300, height: 600 });
    expect(shape(390, 5000)).toBeGreaterThan(0.3);
    expect(shape(1600, 420)).toBe(1600 / 420);
    expect(shape(5000, 100)).toBeLessThan(6);
  });
});
