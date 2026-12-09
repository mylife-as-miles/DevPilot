/**
 * The story's timings in one place (open, title, app, montage, end): the scenes read them, and
 * `syncPoints()` turns them into design/sync-story.json for the sound agent
 * (`npx tsx` on scratch/scenes-story/sync.ts writes it). Global seconds on the 120 BPM grid: a bar
 * is 2 s, a beat 0.5 s. No DOM here.
 */

export type SyncKind = 'cut' | 'caption' | 'node' | 'hairline' | 'build' | 'impact' | 'whoosh' | 'tick' | 'drop';
export interface SyncPoint {
  t: number;
  kind: SyncKind;
  about: string;
}

/** A caption on screen: words resolve from `in` (staggered), dissolve from `out`. */
export interface CapPlan {
  id: string;
  in: number;
  out: number;
}

// ── open (0–14): paper and ink ──

export const OPEN = {
  caps: [
    { id: 'open.1', in: 0.5, out: 2.9 },
    { id: 'open.2', in: 3.0, out: 5.3 },
    { id: 'open.3a', in: 5.5, out: 9.5 },
    { id: 'open.3b', in: 6.5, out: 9.55 },
    { id: 'open.3c', in: 7.5, out: 9.6 },
    { id: 'open.4', in: 10.0, out: 10.9 },
    { id: 'open.5', in: 11.0, out: 13.4 },
  ] as CapPlan[],
  /** scattered things an agent learned; `at` is when the node builds, `side` where its label stands */
  nodes: [
    { id: 'decision', kind: 'Decision', name: 'Keep total and currency', x: 560, y: 238, side: 'below', agent: 'claude', at: 5.5 },
    { id: 'file', kind: 'File', name: 'checkout.ts', x: 1556, y: 392, side: 'left', at: 6.5 },
    { id: 'test', kind: 'Test', name: 'checkout.test.ts failed', x: 1196, y: 842, side: 'above', at: 7.5 },
    { id: 'task', kind: 'Task', name: 'Add discounts', x: 336, y: 700, side: 'right', at: 8.5 },
    { id: 'commit', kind: 'Commit', name: 'Round discounts', x: 1190, y: 214, side: 'below', at: 8.75 },
    { id: 'account', kind: 'Account', name: 'Work', x: 1604, y: 704, side: 'left', at: 9.0 },
    { id: 'rule', kind: 'Rule', name: 'Round before applying', x: 648, y: 852, side: 'above', agent: 'codex', at: 9.25 },
    { id: 'handover', kind: 'Handover', name: 'To Codex', x: 344, y: 392, side: 'right', at: 9.5 },
  ] as { id: string; kind: string; name: string; x: number; y: number; side: 'above' | 'below' | 'left' | 'right'; agent?: 'claude' | 'codex'; at: number }[],
  /** on "Scattered." the nodes drift apart (labels stand inside the ring, the hairlines bow outside it) */
  scatter: [10.0, 10.9] as [number, number],
  /** the hairlines that join them: [from, to, start, bend (px, + bows away from the centre)] */
  edges: [
    ['decision', 'commit', 11.4, 40],
    ['decision', 'handover', 11.4, 50],
    ['commit', 'file', 11.65, 40],
    ['handover', 'task', 11.65, 40],
    ['file', 'account', 11.9, 40],
    ['task', 'rule', 11.9, 40],
    ['account', 'test', 12.15, 40],
    ['rule', 'test', 12.15, 30],
    ['decision', 'file', 12.4, 300],
    ['task', 'test', 12.4, 360],
  ] as [string, string, number, number][],
  edgeDur: 0.45,
  /** the labels go, then the graph folds into one cell: the title's first */
  labelsOut: 13.15,
  collapse: [13.4, 13.96] as [number, number],
  /** paper turns to ink from the cell outward */
  veil: [13.72, 14.0] as [number, number],
};

// ── title (14–22): the mark builds on ink ──

export const TITLE = {
  cell: 36,
  /** where the mark builds (its centre); the open folds into its first cell */
  centre: [960, 540] as [number, number],
  build: 14.0,
  step: 0.0625,
  glint: 15.5,
  lift: [16.0, 16.7] as [number, number],
  markTo: [960, 356] as [number, number],
  name: { at: 16.25, y: 446 },
  line: { at: 18.0, second: 18.5, y: 640 },
  out: [21.45, 21.95] as [number, number],
  field: [14.0, 16.0] as [number, number],
};

/** where the open's cell lands: the first cell of the title's mark (MARK_CELLS[0] is the top-left cell) */
export const FIRST_CELL: [number, number] = [TITLE.centre[0] - TITLE.cell * 1.5, TITLE.centre[1] - TITLE.cell * 1.5];

// ── app (22–40): the real app, floating ──

export const APP = {
  enter: [22.0, 23.6] as [number, number],
  /** captures in order; a sequence plays from `from` at `rate` while it is on screen */
  shots: [
    { name: 'app-home', at: 22.0, cut: 'in' },
    { name: 'app-type', at: 24.0, cut: 'match' },
    { name: 'app-send', at: 26.0, cut: 'match' },
    { name: 'app-turn', at: 28.0, cut: 'match' },
    { name: 'app-done', at: 32.0, cut: 'match' },
    { name: 'app-models', at: 35.5, cut: 'veil' },
  ],
  caps: [
    { id: 'app.2', in: 28.5, out: 31.6 },
    { id: 'app.3', in: 32.5, out: 35.0 },
    { id: 'app.1', in: 36.0, out: 39.4 },
  ] as CapPlan[],
  exit: [39.5, 40.0] as [number, number],
};

// ── montage (90–108): everything else on the beat ──

/** order and length in beats: three for the first (the ring opens), two each through the run, three for the last (it lands, then the ring folds) */
export const MONTAGE_ORDER: [string, number][] = [
  ['phone', 3],
  ['triage', 2],
  ['race', 2],
  ['widget', 2],
  ['check', 2],
  ['subagents', 2],
  ['accounts', 2],
  ['usage', 2],
  ['until', 2],
  ['review', 2],
  ['compare', 2],
  ['lanes', 2],
  ['pulls', 2],
  ['browser', 2],
  ['terminal', 2],
  ['navigator', 2],
  ['customize', 3],
];

export const MONTAGE = {
  t0: 90,
  t1: 108,
  /** the ring folds into the end card's mark */
  fold: [107.6, 108.0] as [number, number],
  slots: (() => {
    let t = 90;
    return MONTAGE_ORDER.map(([id, beats]) => {
      const s = { id, at: t, end: t + beats * 0.5, beats };
      t += beats * 0.5;
      return s;
    });
  })(),
};

// ── end (108–116) ──

export const END = {
  cell: 30,
  centre: [960, 540] as [number, number],
  build: 108.0,
  step: 0.05,
  lift: [108.85, 109.45] as [number, number],
  markTo: [960, 298] as [number, number],
  name: { at: 109.0, y: 372 },
  built: { at: 109.75, y: 556 },
  url: { at: 110.25, y: 634 },
  notice: { at: 110.75, y: 846 },
  dim: [115.4, 116] as [number, number],
};

export function syncPoints(): SyncPoint[] {
  const p: SyncPoint[] = [];
  const add = (t: number, kind: SyncKind, about: string) => p.push({ t: Math.round(t * 1000) / 1000, kind, about });

  add(0, 'cut', 'open: paper and grain');
  for (const c of OPEN.caps) add(c.in, 'caption', `${c.id} in`);
  for (const n of OPEN.nodes) add(n.at, 'node', `node ${n.kind.toLowerCase()} builds (${n.name})`);
  add(OPEN.scatter[0], 'whoosh', 'the nodes drift apart on "Scattered."');
  for (const [a, b, t] of OPEN.edges) add(t, 'hairline', `hairline ${a} to ${b}`);
  add(OPEN.collapse[0], 'whoosh', 'the graph folds into one cell');
  add(OPEN.veil[0], 'tick', 'paper turns to ink from the cell');

  add(TITLE.build, 'drop', 'first drop: ink, the first cell of the mark ignites');
  for (let i = 0; i < 14; i++) add(TITLE.build + i * TITLE.step, 'build', `mark cell ${i + 1} of 14`);
  add(TITLE.glint, 'tick', "the mark's missing corner glints");
  add(TITLE.lift[0], 'whoosh', 'the mark lifts; Devpilot rises');
  add(TITLE.name.at, 'caption', 'title.1 Devpilot');
  add(TITLE.line.at, 'caption', 'title.2 Context, connected.');
  add(TITLE.line.second, 'caption', 'title.2 On Relate by Neo4j.');
  add(TITLE.out[0], 'whoosh', 'title dissolves; the app window comes forward');

  add(APP.enter[0], 'impact', 'the app window lands on the field');
  for (const s of APP.shots.slice(1)) add(s.at, 'cut', `${s.name}${s.cut === 'veil' ? ' (dither cut)' : ''}`);
  add(26.25, 'impact', 'the send: signal leaves the key (moment set by the capture; check against app-send)');
  for (const c of APP.caps) add(c.in, 'caption', `${c.id} in`);
  add(APP.exit[0], 'whoosh', 'the window recedes into ink');

  add(MONTAGE.t0, 'drop', 'montage: the ring of pixel icons opens');
  for (const s of MONTAGE.slots) {
    add(s.at, 'cut', `montage ${s.id} (${s.beats} beat${s.beats > 1 ? 's' : ''})`);
    add(s.at, 'tick', `ring steps to ${s.id}`);
  }
  add(MONTAGE.fold[0], 'whoosh', 'the ring folds into the mark');

  add(END.build, 'impact', 'end card: the mark builds');
  for (let i = 0; i < 14; i++) add(END.build + i * END.step, 'build', `end mark cell ${i + 1} of 14`);
  add(END.name.at, 'caption', 'end.1 Devpilot');
  add(END.built.at, 'caption', 'end.2 Built on Relate by Neo4j.');
  add(END.url.at, 'caption', 'end.3 the address');
  add(END.notice.at, 'caption', 'end.notice (held to the end)');
  add(115, 'tick', 'music resolved; card holds');
  return p.sort((a, b) => a.t - b.t);
}
