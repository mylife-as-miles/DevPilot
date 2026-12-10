/**
 * The story's timings in one place (open, title, app, montage, end): the scenes read them, and
 * `syncPoints()` turns them into design/sync-story.json for the sound agent
 * (`npx tsx` on scratch/scenes-story/sync.ts writes it). Global seconds on the 120 BPM grid: a bar
 * is 2 s, a beat 0.5 s. No DOM here.
 */

export type SyncKind = 'cut' | 'caption' | 'node' | 'hairline' | 'build' | 'impact' | 'whoosh' | 'tick' | 'drop' | 'word';
export interface SyncPoint {
  /** a caption's end, where the line leaves */
  t1?: number;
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

/** where each word of the open and the title lands, on the grid's eighth notes (stomp typography, 10 Dec): the open
 * follows its words. (Until 10 Dec it followed the narration, design/voice-words.json; the author removed the voice.) */
import beatWords from '../../design/beat-words.json';
const VW = beatWords as unknown as Record<string, { start: number; end: number; words: number[] }>;
const said = (id: string) => VW[id];
/** a line as it lands: its start, end and each word's time */
export const spoken = said;
/** the three close-ups land as their lines start; the pull back comes in the last line's last word */
const LAND = [said('open-3a').start, said('open-3b').start, said('open-3c').start];
const BACK: [number, number] = [said('open-3c').end - 0.64, said('open-3c').end - 0.34];
const WHIP = 0.28;

export const OPEN = {
  caps: [
    { id: 'open.1', in: said('open-1').words[0], out: 2.78 },
    { id: 'open.2', in: said('open-2').words[0], out: said('open-2').end - 0.2 },
    { id: 'open.3a', in: said('open-3a').words[0], out: LAND[1] - WHIP - 0.04 },
    { id: 'open.3b', in: said('open-3b').words[0], out: LAND[2] - WHIP - 0.04 },
    { id: 'open.3c', in: said('open-3c').words[0], out: BACK[0] + 0.2 },
    { id: 'open.4', in: said('open-4').words[0], out: 10.82 },
    { id: 'open.5', in: said('open-5').words[0], out: 13.3 },
  ] as CapPlan[],
  /** scattered things an agent learned; `at` is when the node builds, `side` where its label stands */
  nodes: [
    { id: 'decision', kind: 'Decision', name: 'Keep total and currency', x: 560, y: 238, side: 'below', agent: 'claude', at: LAND[0] },
    { id: 'file', kind: 'File', name: 'checkout.ts', x: 1556, y: 392, side: 'left', at: LAND[1] },
    { id: 'test', kind: 'Test', name: 'checkout.test.ts failed', x: 1196, y: 842, side: 'above', at: LAND[2] },
    { id: 'task', kind: 'Task', name: 'Add discounts', x: 336, y: 700, side: 'right', at: BACK[1] - 0.06 },
    { id: 'commit', kind: 'Commit', name: 'Round discounts', x: 1190, y: 214, side: 'below', at: BACK[1] + 0.04 },
    { id: 'account', kind: 'Account', name: 'Work', x: 1604, y: 704, side: 'left', at: BACK[1] + 0.14 },
    { id: 'rule', kind: 'Rule', name: 'Round before applying', x: 648, y: 852, side: 'above', agent: 'codex', at: BACK[1] + 0.24 },
    { id: 'handover', kind: 'Handover', name: 'To Codex', x: 344, y: 392, side: 'right', at: BACK[1] + 0.34 },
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
    ['account', 'test', 12.15, 200],
    ['rule', 'test', 12.15, 30],
    ['decision', 'file', 12.4, 300],
    ['task', 'test', 12.4, 360],
  ] as [string, string, number, number][],
  edgeDur: 0.45,
  /** kinetic (10 Dec): each word of a slammed caption lands as it is said */
  words: {
    'open.1': said('open-1').words,
    'open.2': said('open-2').words,
    'open.3a': said('open-3a').words,
    'open.3b': said('open-3b').words,
    'open.3c': said('open-3c').words,
    'open.4': said('open-4').words,
    'open.5': said('open-5').words,
  } as Record<string, number[]>,
  /** open.2 is wiped away word by word as its line ends */
  wipe: said('open-2').end - 0.2,
  /** the camera's whips between framings, [start, end]: to open.2, into the decision, the file, the test, back out */
  whips: [[2.82, 3.08], [LAND[0] - WHIP, LAND[0]], [LAND[1] - WHIP, LAND[1]], [LAND[2] - WHIP, LAND[2]], BACK] as [number, number][],
  /** the labels go, then the graph folds into one cell: the title's first */
  labelsOut: 13.15,
  collapse: [13.4, 13.96] as [number, number],
  /** paper turns to ink from the cell outward */
  veil: [13.72, 14.0] as [number, number],
};

// ── title (14–22): the mark builds on ink ──

export const TITLE = {
  /** the robot: cells across, px a cell (28 x 6 = 168 px) */
  cells: 28,
  cell: 6,
  /** where the mark builds (its centre); the open folds into its first cell */
  centre: [960, 540] as [number, number],
  build: 14.0,
  /** the wake of cells takes this long; then the cells give way to the crisp mark */
  dur: 0.9,
  lift: [16.0, 16.7] as [number, number],
  markTo: [960, 344] as [number, number],
  name: { at: 16.0, y: 446 },
  line: { at: 18.0, second: 19.0, y: 640 },
  out: [21.45, 21.95] as [number, number],
  field: [14.0, 16.0] as [number, number],
};

/** where the open's cell lands: the robot's first cell (its left antenna's ball) at the title's size */
export const FIRST_CELL: [number, number] = (() => {
  const size = TITLE.cells * TITLE.cell;
  const at = (f: number, c: number) => c - size / 2 + (Math.floor(f * TITLE.cells) + 0.5) * TITLE.cell;
  return [at(0.265, TITLE.centre[0]), at(0.136, TITLE.centre[1])];
})();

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

// ── montage (90–108): the whole app, grouped by the website's chapters ──

/**
 * The website's chapters and the features under each (`montage.chN` and `montage.<id>` in copy.json).
 * The copy agent names the grouping in design/notes-copy.md; this list follows it. Every feature has a
 * capture `app-m-<id>`.
 */
export const MONTAGE_CHAPTERS: { id: string; features: string[] }[] = [
  { id: 'montage.ch1', features: ['navigator', 'until', 'race', 'lanes', 'compare', 'review', 'widget', 'browser', 'terminal', 'pulls', 'customize'] },
  { id: 'montage.ch2', features: ['subagents', 'tracked', 'steer', 'check', 'triage'] },
  { id: 'montage.ch3', features: ['accounts', 'usage', 'spare', 'away', 'stopall'] },
  { id: 'montage.ch4', features: ['phone'] },
];

/** the first feature lands on the drop, with the first chapter's title */
const MONTAGE_FIRST = 90.0;
/** the last feature's label holds this long before the wall */
const MONTAGE_LAST_HOLD = 2.0;

/** windows on screen at once: each is replaced by the one that comes LANES places after it */
export const MONTAGE_LANES = 2;

/**
 * Two lanes, each window replaced by the second after it: a label is up for two gaps. The gaps are one or two
 * beats, two before each chapter's first feature and then wherever they lift the shortest stretch of two gaps,
 * so each cut lands on a beat and every label holds a second or more. Each chapter's title lands with its first
 * feature (the first on the drop) and holds through its chapter.
 */
export const MONTAGE = (() => {
  const t0 = 90;
  const t1 = 108;
  /** every feature on one wall, then it folds into the end card's mark */
  const wall: [number, number] = [106.5, 107.6];
  const fold: [number, number] = [107.6, 108.0];
  const order = MONTAGE_CHAPTERS.flatMap((c, ch) => c.features.map((id) => ({ id, ch })));
  const n = order.length;
  const L = MONTAGE_LANES;
  const budget = Math.round((wall[0] - MONTAGE_LAST_HOLD - MONTAGE_FIRST) / 0.5);
  // every gap a beat; two beats before each chapter's first feature (its title comes a beat before it),
  // then two beats wherever it lifts the shortest stretch of L gaps (a label's time up)
  const gaps: number[] = new Array(Math.max(0, n - 1)).fill(1);
  let extra = budget - gaps.length;
  order.forEach((o, i) => {
    if (i > 0 && o.ch !== order[i - 1].ch && extra > 0) (gaps[i - 1]++, extra--);
  });
  const worst = (g: number[]) => {
    let lo = Infinity;
    let k = 0;
    for (let i = 0; i + L - 1 < g.length; i++) {
      let v = 0;
      for (let j = 0; j < L; j++) v += g[i + j];
      if (v < lo) [lo, k] = [v, 1];
      else if (v === lo) k++;
    }
    return lo * 1000 - k;
  };
  for (; extra > 0; extra--) {
    let best = -1;
    let bs = -Infinity;
    gaps.forEach((g, i) => {
      if (g >= 2) return;
      gaps[i]++;
      const v = worst(gaps);
      gaps[i]--;
      if (v > bs) [bs, best] = [v, i];
    });
    if (best < 0) break;
    gaps[best]++;
  }
  const at: number[] = [MONTAGE_FIRST];
  gaps.forEach((g) => at.push(at[at.length - 1] + g * 0.5));
  // the last window stands on the right
  const turn = (((1 - (n - 1)) % L) + L) % L;
  const slots = order.map((o, i) => ({ id: o.id, ch: o.ch, at: at[i], lane: (i + turn) % L, gone: i + L < n ? at[i + L] : wall[0], beats: gaps[i] ?? 0 }));
  // a chapter's line lands with its first window, as the last chapter's windows step back (a beat before it, it stood
  // over the old chapter's windows for a second and more: both judges of the fourth round)
  const chapters = MONTAGE_CHAPTERS.map((c, ch) => ({ id: c.id, in: ch === 0 ? t0 : (slots.find((sl) => sl.ch === ch)?.at ?? t0), out: 0 }));
  // the last line holds a little into the wall forming: landing with its one window, it needs the time to be read
  chapters.forEach((c, i) => (c.out = (i + 1 < chapters.length ? chapters[i + 1].in : wall[0] + 0.3) - 0.15));
  return { t0, t1, wall, fold, slots, chapters };
})();

// ── end (108–116) ──

export const END = {
  /** the robot: cells across, px a cell (28 x 5 = 140 px) */
  cells: 28,
  cell: 5,
  centre: [960, 540] as [number, number],
  build: 108.0,
  dur: 0.8,
  lift: [108.85, 109.45] as [number, number],
  markTo: [960, 262] as [number, number],
  /** end.1 Devpilot */
  name: { at: 109.0, y: 342 },
  /** end.2 the website's last line */
  line: { at: 109.6, y: 506 },
  /** end.4 free, open source, built with Relate by Neo4j */
  free: { at: 110.2, y: 584 },
  /** end.3 the address (up 4.7 s) */
  url: { at: 110.8, y: 682 },
  /** end.notice as fine print, with the card from its start */
  notice: { at: 108.3, y: 944 },
  /** the last half second goes to ink */
  ink: [115.5, 116.0] as [number, number],
};

export function syncPoints(): SyncPoint[] {
  const p: SyncPoint[] = [];
  const add = (t: number, kind: SyncKind, about: string, t1?: number) =>
    p.push({ t: Math.round(t * 1000) / 1000, kind, about, ...(t1 !== undefined ? { t1: Math.round(t1 * 1000) / 1000 } : {}) });

  add(0, 'cut', 'open: paper and grain');
  for (const c of OPEN.caps) add(c.in, 'caption', c.id, c.out);
  for (const n of OPEN.nodes) add(n.at, 'node', `node ${n.kind.toLowerCase()} builds (${n.name})`);
  for (const [id, ts] of Object.entries(OPEN.words)) for (const t of ts) add(t, 'word', `${id}: a word slams in`);
  for (const [a, b] of OPEN.whips) add((a + b) / 2, 'whoosh', 'the camera whips to the next framing');
  add(OPEN.wipe, 'tick', 'open.2 is wiped away');
  add(OPEN.scatter[0], 'impact', 'a shock ring blows the nodes apart');
  for (const [a, b, t] of OPEN.edges) add(t, 'hairline', `hairline ${a} to ${b}`);
  add(OPEN.collapse[0], 'whoosh', 'the graph folds into one cell');
  add(OPEN.veil[0], 'tick', 'paper turns to ink from the cell');

  add(TITLE.build, 'drop', "first drop: ink, the robot's first cell ignites (its left antenna)");
  for (let i = 1; i < 12; i++) add(TITLE.build + (i * TITLE.dur) / 12, 'build', `the robot builds in dither order, ${i} of 11`);
  add(TITLE.build + TITLE.dur + 0.1, 'tick', 'the cells resolve to the crisp mark');
  add(TITLE.lift[0], 'whoosh', 'the mark lifts; the name rises');
  add(TITLE.name.at, 'caption', 'title.1', TITLE.out[0]);
  add(TITLE.line.at, 'caption', 'title.2', TITLE.out[0]);
  add(said('title-1').words[0], 'word', 'title.1: the name stomps in');
  for (const t of said('title-2').words) add(t, 'word', 'title.2: a word slams in');
  add(TITLE.out[0] + 0.25, 'whoosh', 'the camera flies through the title; a flash cuts to the app');

  add(APP.enter[0], 'impact', 'the app window lands on the field');
  for (const s of APP.shots.slice(1)) add(s.at, 'cut', `${s.name}${s.cut === 'veil' ? ' (dither cut)' : ''}`);
  add(26.31, 'impact', 'the send: signal leaves the key (app-send frame 15, 0.50 s, played at 1.6x from 26.0)');
  for (const c of APP.caps) add(c.in, 'caption', c.id, c.out);
  add(APP.exit[0], 'whoosh', 'the window recedes into ink');

  add(MONTAGE.t0, 'drop', 'montage: the first window and the first chapter title');
  for (const c of MONTAGE.chapters) add(c.in, 'caption', c.id, c.out);
  for (const s of MONTAGE.slots) {
    add(s.at, 'cut', `montage: ${s.id} lands in the ${['left', 'right'][s.lane]} lane`);
    add(s.at, 'caption', `montage.${s.id}`, s.gone - 0.14);
    add(s.at, 'tick', 'the window settles over the one it replaces');
  }
  add(MONTAGE.wall[0], 'impact', 'every feature on one wall');
  add(MONTAGE.wall[0] + 0.06, 'build', 'the wall fills in dither order');
  add(MONTAGE.fold[0], 'whoosh', 'the wall folds into the mark');

  add(END.build, 'impact', 'end card: the mark builds');
  for (let i = 1; i < 12; i++) add(END.build + (i * END.dur) / 12, 'build', `the robot builds in dither order, ${i} of 11`);
  add(END.build + END.dur + 0.1, 'tick', 'the cells resolve to the crisp mark');
  add(END.notice.at, 'caption', 'end.notice', END.ink[1]);
  add(END.name.at, 'caption', 'end.1', END.ink[1]);
  add(END.line.at, 'caption', 'end.2', END.ink[1]);
  add(END.free.at, 'caption', 'end.4', END.ink[1]);
  add(END.url.at, 'caption', 'end.3', END.ink[1]);
  add(END.ink[0], 'whoosh', 'the card goes to ink');
  return p.sort((a, b) => a.t - b.t);
}
