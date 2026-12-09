/**
 * The Relate part's one graph (40 to 90 s): every node and edge the six sections draw, the camera that travels
 * through it, and the moments the sections hang their captions and captures on.
 *
 * It is one world because Devpilot's is: project memory, the codebase graph, handover and engineering experience
 * live in one local RelateDB store per project, anchored on shared File, Commit, Session and Agent nodes. Each
 * feature grows its own neighbourhood around `checkout.ts` and the Project; the finale pulls back and shows them as
 * the one graph they always were.
 *
 * Every label names a real thing of the sample project the captures use (the checkout fixture of
 * docs/intelligence/DEMO.md and the UI smokes), and every `sub` is the schema's own label (SCHEMA.md,
 * server/intelligence/*-graph.ts). Edges follow real relationships; `query` edges are lookups, drawn dotted. Small
 * unlabelled nodes in the finale stand for the many Term, Evidence, Session and declaration nodes a real store holds.
 */
import { key, rng, seg, type Key } from '@devpilot/cines';
import type { Cam, EdgeSpec, Graph, NodeSpec, PingSpec, RouteSpec } from './graph';
import { sync } from './relate-sync';

// ── places (world px; the Project at the centre, checkout.ts just below right) ──────────────────────────────────
export const P: Record<string, [number, number]> = {
  claude: [-1240, 20],
  codex: [1240, 20],
  project: [0, 0],
  file: [200, 170],
  // memory, upper left
  s1: [-900, -250],
  t1: [-640, -470],
  m1: [-330, -300],
  e1: [-610, -110],
  c1: [-250, -70],
  term1: [-500, -590],
  term2: [-330, -650],
  term3: [-150, -560],
  // the other agent's chat, upper right
  s2: [760, -600],
  // codebase, right of the file
  ad: [330, -320],
  q: [560, -210],
  h: [800, -330],
  tst: [1020, -220],
  ctl: [820, -90],
  tf: [1060, -10],
  md: [430, 0],
  cr: [600, 40],
  c0: [-60, 300],
  // handover, lower left
  s3: [-900, 300],
  w: [-640, 500],
  td1: [-880, 740],
  td2: [-470, 760],
  chk: [-230, 640],
  cp: [-420, 320],
  hand: [-40, 560],
  // failures, lower right
  s5: [990, 340],
  o1: [760, 470],
  ep: [500, 380],
  sig: [420, 610],
  a1: [690, 690],
  o2: [960, 650],
  s6: [-330, 860],
  // the finale's additions
  t2: [420, -500],
  m2: [180, -620],
};

// ── the moments every section is cut to (global seconds) ─────────────────────────────────────────────────────────
export const T = {
  relate: { at: 40, window: 41.75, pullBack: 42.0, pushIn: 43.3, end: 44 },
  memory: { at: 44, link: 46.0, card: 47.5, cardOut: 49.6, restart: 50.0, search: 51.0, deliver: 51.8, card2: 52.4, end: 54 },
  codebase: { at: 54, bloom: 54.0, history: 56.4, card: 57.6, cardOut: 59.9, impact: 60.3, card2: 61.6, end: 64 },
  handover: { at: 64, gather: 66.0, hand: 67.0, card: 68.2, restart: 72.0, end: 74 },
  failures: { at: 74, fix: 76.2, card: 77.6, cardOut: 80.0, found: 80.6, card2: 82.0, end: 84 },
  graph: { at: 84, end: 90 },
} as const;

const NODES: NodeSpec[] = [];
const EDGES: EdgeSpec[] = [];
const ROUTES: RouteSpec[] = [];
const PINGS: PingSpec[] = [];

const node = (id: string, at: number, label?: string, sub?: string, o: Partial<NodeSpec> = {}) =>
  NODES.push({ id, x: P[id][0], y: P[id][1], at, label, sub, ...o });
const edge = (from: string, to: string, at: number, o: Partial<EdgeSpec> = {}) => EDGES.push({ from, to, at, ...o });
const route = (via: string[], at: number, dur: number, o: Partial<RouteSpec> = {}) => ROUTES.push({ via, at, dur, ...o });
const ping = (id: string, at: number, o: Partial<PingSpec> = {}) => PINGS.push({ id, at, ...o });

/** dim until `on`, then lit: a node seeded early that comes into its own later */
const dimUntil = (on: number, dim = 0.42): readonly Key[] => [[on - 0.01, dim], [on + 0.3, 1]];

// ── relate (40 to 44): one graph, both agents in it ──────────────────────────────────────────────────────────────
const R = T.relate;
node('project', R.at, 'checkout', 'Project', { size: 5, keep: true, side: 'below' });
sync(R.at, 'node', 'The Project node ignites at the centre (one cell, then the square)');
node('claude', R.at + 0.25, 'Claude Code', undefined, { agent: 'claude', size: 6, shape: 'disc', font: 22, keep: true, side: 'left' });
node('codex', R.at + 0.5, 'Codex', undefined, { agent: 'codex', size: 6, shape: 'disc', font: 22, keep: true, side: 'right' });
sync(R.at + 0.25, 'node', 'Claude Code dot (orange)');
sync(R.at + 0.5, 'node', 'Codex dot (ivory)');
// sessions join each agent to the project: the graph both agents share
node('s1', 40.75, 'Record the checkout contract', 'Session · Claude Code', { size: 3, labelAt: 44.05, lit: dimUntil(44.0), side: 'above' });
node('s3', 40.9, 'Checkout continuity', 'Session · Claude Code', { size: 3, labelAt: 64.1, lit: dimUntil(64.0), side: 'left' });
node('s5', 41.0, 'Checkout regression', 'Session · Codex', { size: 3, labelAt: 74.05, lit: dimUntil(74.0), side: 'right' });
edge('claude', 's1', 40.6, { dur: 0.4 });
edge('claude', 's3', 40.75, { dur: 0.4, bend: -0.1 });
edge('codex', 's5', 40.8, { dur: 0.4, bend: -0.12 });
edge('s1', 'project', 41.05, { dur: 0.5, bend: -0.06 });
edge('s3', 'project', 41.15, { dur: 0.5, bend: 0.06 });
edge('s5', 'project', 41.2, { dur: 0.55, bend: 0.06 });
sync(40.6, 'hairline', 'Hairlines run from both agents to their sessions');
sync(41.05, 'hairline', 'Sessions join the Project: both agents in one graph');
node('file', 41.2, 'checkout.ts', 'File', { size: 5, shape: 'ring', keep: true, side: 'right', labelAt: 41.4 });
node('t1', 41.3, 'Keep total and currency for older clients', 'Task', { size: 3, labelAt: 44.55, lit: dimUntil(44.5), side: 'above' });
node('w', 41.4, 'Add checkout discounts and preserve compatibility', 'Task', { size: 4, labelAt: 64.55, lit: dimUntil(64.5), side: 'right' });
node('q', 41.45, 'quoteCheckout', 'Function', { size: 3, labelAt: 54.3, lit: dimUntil(54.2), side: 'above' });
edge('s1', 't1', 41.3, { dur: 0.35 });
edge('t1', 'file', 41.45, { dur: 0.5, label: 'modified', bend: -0.1, lit: [[44, 1]] });
edge('s3', 'w', 41.45, { dur: 0.35, bend: -0.12 });
edge('w', 'project', 41.6, { dur: 0.45, bend: 0.12 });
edge('file', 'q', 41.55, { dur: 0.35, label: 'declares', bend: 0.14 });
sync(41.2, 'build', 'checkout.ts and the first tasks bloom round the Project');

// ── memory (44 to 54): Claude Code records a decision; after a restart a fresh Codex chat receives it ─────────────
const M = T.memory;
ping('s1', 44.0);
ping('t1', 44.5);
node('m1', 44.95, 'Keep total and currency in the response', 'Memory · Architectural decision', { size: 5, dur: 0.5, keep: true, side: 'right' });
edge('t1', 'm1', 44.75, { dur: 0.35, label: 'produced memory', bend: -0.12 });
sync(44.75, 'hairline', 'Task produces the memory');
sync(44.95, 'build', 'The decision builds cell by cell (big node)');
ping('m1', 45.45, { reach: 8 });
edge('claude', 'm1', 45.3, { dur: 0.7, label: 'contributed', bend: -0.22 });
sync(45.3, 'hairline', 'Claude Code: contributed');
// linked to the file, the task and the evidence
edge('m1', 'file', M.link, { dur: 0.45, label: 'relates to', bend: 0.16 });
sync(M.link, 'hairline', 'Decision links to checkout.ts');
node('e1', 46.45, 'Agent-reported', 'Evidence', { size: 3, side: 'below' });
edge('m1', 'e1', 46.35, { dur: 0.35, label: 'supported by', bend: 0.1 });
edge('e1', 's1', 46.7, { dur: 0.4, bend: 0.1, label: 'from session' });
node('c1', 46.9, 'HEAD on main', 'Commit', { size: 3, side: 'below' });
edge('e1', 'c1', 46.8, { dur: 0.35, bend: -0.1, label: 'at commit' });
sync(46.35, 'node', 'Evidence');
sync(46.9, 'node', 'Commit');
for (const [i, [id, word]] of ([['term1', 'total'], ['term2', 'currency'], ['term3', 'response']] as const).entries()) {
  node(id, 47.1 + i * 0.12, word, i === 1 ? 'Term' : undefined, { size: 2, font: 17, side: 'above' });
  edge(id, 'm1', 47.15 + i * 0.12, { dur: 0.3, bend: 0.05 * (i - 1) });
}
sync(47.1, 'tick', 'Three indexed terms tick on');
// the restart, then the other agent
node('s2', 50.45, 'Plan the next checkout change', 'Session · Codex', { size: 3, side: 'right' });
edge('codex', 's2', 50.35, { dur: 0.45, bend: 0.12 });
edge('s2', 'project', 50.6, { dur: 0.45, bend: -0.08 });
sync(50.35, 'node', 'A fresh Codex chat');
edge('s2', 'file', M.search, { dur: 0.4, query: true, label: 'asks about', bend: 0.08 });
route(['s2', 'file', 't1', 'm1'], M.search + 0.2, 0.75, { stay: 0.9 });
sync(M.search, 'hairline', 'The lookup starts at the file Codex asks about (dotted)');
sync(M.search + 0.2, 'whoosh', 'Traversal: File <- modified - Task - produced -> Memory');
ping('m1', M.search + 0.95, { reach: 8 });
sync(M.search + 0.95, 'impact', 'The decision is found');
edge('m1', 's2', M.deliver, { dur: 0.55, label: 'delivered', bend: -0.16 });
route(['m1', 's2', 'codex'], M.deliver + 0.1, 0.65, { carry: true, stay: 0.5 });
ping('codex', M.deliver + 0.75, { reach: 9 });
sync(M.deliver, 'whoosh', 'The decision travels from the memory to Codex');
sync(M.deliver + 0.75, 'impact', 'Codex receives it (ping on the ivory dot)');

// ── codebase (54 to 64): files and symbols bloom; follow a call to the test it affects ─────────────────────────────
const C = T.codebase;
const fromFile = (id: string, at: number): readonly Key<[number, number]>[] => [
  [at, [P.file[0] - P[id][0], P.file[1] - P[id][1]]],
  [at + 0.55, [0, 0], 'settle'],
];
ping('file', 54.0, { reach: 10 });
const code: [string, number, string, string, Partial<NodeSpec>][] = [
  ['ad', 54.05, 'applyDiscount', 'Function', { size: 3, side: 'above' }],
  ['md', 54.15, 'model.ts', 'File', { shape: 'ring', side: 'below' }],
  ['ctl', 54.4, 'controller.ts', 'File', { shape: 'ring', side: 'below' }],
  ['cr', 54.5, 'CheckoutResponse', 'Type', { size: 3, side: 'below' }],
  ['h', 54.6, 'handleCheckout', 'Function', { size: 3, side: 'above' }],
  ['tf', 54.85, 'checkout.test.ts', 'File', { shape: 'ring', side: 'below' }],
  ['tst', 55.0, 'assertCheckoutContract', 'Test', { size: 3, side: 'above' }],
];
for (const [id, at, label, sub, o] of code) node(id, at, label, sub, { move: fromFile(id, at), dur: 0.5, ...o });
sync(54.0, 'build', 'Codebase bloom starts from checkout.ts (nodes fly out on the half beats)');
sync(54.5, 'build', 'Bloom: controller.ts, CheckoutResponse, handleCheckout');
sync(55.0, 'build', 'Bloom: checkout.test.ts, its test');
edge('file', 'ad', 54.55, { dur: 0.3, label: 'declares', bend: -0.1 });
edge('file', 'md', 54.65, { dur: 0.3, label: 'imports', bend: 0.1 });
edge('md', 'cr', 54.9, { dur: 0.3, bend: 0.1 });
edge('ctl', 'file', 55.0, { dur: 0.4, label: 'imports', bend: 0.12 });
edge('ctl', 'h', 55.1, { dur: 0.3, bend: 0.1 });
edge('tf', 'ctl', 55.4, { dur: 0.35, label: 'imports', bend: -0.12 });
edge('tf', 'tst', 55.5, { dur: 0.3, bend: 0.1 });
edge('q', 'ad', 55.55, { dur: 0.35, label: 'calls', bend: 0.1 });
edge('h', 'q', 55.7, { dur: 0.35, label: 'calls', bend: 0.1 });
edge('tst', 'h', 55.85, { dur: 0.35, label: 'calls', bend: 0.1 });
edge('q', 'cr', 55.95, { dur: 0.3, label: 'type', bend: -0.1 });
sync(55.55, 'hairline', 'Calls: quoteCheckout -> applyDiscount');
sync(55.7, 'hairline', 'Calls: handleCheckout -> quoteCheckout');
sync(55.85, 'hairline', 'Calls: the test -> handleCheckout');
// history and memory in the same graph
node('c0', C.history, 'HEAD~1', 'Commit', { size: 3, side: 'below' });
edge('file', 'c0', C.history - 0.1, { dur: 0.4, label: 'changed in', bend: 0.14 });
edge('file', 'c1', C.history + 0.15, { dur: 0.45, label: 'changed in', bend: -0.1 });
sync(C.history, 'node', 'History: commits join the file');
edge('m1', 'q', 56.9, { dur: 0.7, label: 'linked symbol', bend: -0.12 });
ping('q', 57.6);
sync(56.9, 'hairline', 'The decision from memory links to the quoteCheckout symbol');
// impact: follow the call to the test it affects
route(['ad', 'q', 'h', 'tst'], C.impact, 1.3, { stay: 1.6 });
ping('ad', C.impact - 0.05);
ping('q', C.impact + 0.4);
ping('h', C.impact + 0.85);
ping('tst', C.impact + 1.3, { reach: 9, dur: 0.8 });
sync(C.impact - 0.05, 'impact', 'Impact starts at applyDiscount');
sync(C.impact + 0.4, 'tick', 'Impact: quoteCheckout');
sync(C.impact + 0.85, 'tick', 'Impact: handleCheckout');
sync(C.impact + 1.3, 'impact', 'Impact reaches the test (biggest ping)');

// ── handover (64 to 74): a checkpoint gathers into one node and goes to the other agent ────────────────────────────
const Hn = T.handover;
ping('s3', 64.0);
ping('w', 64.5);
const into = (id: string, at: number): readonly Key<[number, number]>[] => [
  [at, [0, 0]],
  [at + 0.55, [P.cp[0] - P[id][0], P.cp[1] - P[id][1]], 'inCubic'],
];
node('td1', 64.9, 'Implement discount calculation', 'Todo · done', { size: 3, side: 'left', move: into('td1', Hn.gather), out: Hn.gather + 0.42 });
node('td2', 65.15, 'Wire in mobile checkout', 'Todo · open', { size: 3, side: 'right', move: into('td2', Hn.gather + 0.1), out: Hn.gather + 0.52 });
node('chk', 65.4, 'pnpm test checkout.test.ts', 'Check · exit 0', { size: 3, side: 'right' });
edge('w', 'td1', 64.85, { dur: 0.3, bend: 0.1, out: Hn.gather });
edge('w', 'td2', 65.1, { dur: 0.3, bend: -0.1, out: Hn.gather });
sync(64.9, 'node', 'Todo: Implement discount calculation (done)');
sync(65.15, 'node', 'Todo: Wire in mobile checkout (open)');
sync(65.4, 'node', 'Check: pnpm test checkout.test.ts, exit 0');
node('cp', Hn.gather + 0.45, 'Checkpoint', 'HandoverCheckpoint', { size: 6, dur: 0.5, keep: true, side: 'above' });
ping('cp', Hn.gather + 0.95, { reach: 9 });
sync(Hn.gather, 'whoosh', 'The todos gather into one node');
sync(Hn.gather + 0.45, 'build', 'The checkpoint builds (6 x 6 cells)');
edge('w', 'cp', Hn.gather + 0.4, { dur: 0.35, label: 'has checkpoint', bend: 0.1 });
edge('cp', 'chk', Hn.gather + 0.6, { dur: 0.35, label: 'includes', bend: 0.1 });
edge('cp', 'file', Hn.gather + 0.7, { dur: 0.55, label: 'references file', bend: -0.1 });
edge('cp', 'q', Hn.gather + 0.9, { dur: 0.6, bend: -0.16 });
edge('cp', 's3', Hn.gather + 0.8, { dur: 0.35, bend: 0.1 });
sync(Hn.gather + 0.7, 'hairline', 'Checkpoint references checkout.ts and quoteCheckout');
node('hand', Hn.hand, 'Claude Code to Codex', 'Handover', { size: 4, side: 'below' });
edge('cp', 'hand', Hn.hand - 0.05, { dur: 0.35, label: 'uses checkpoint', bend: 0.1 });
edge('hand', 'w', Hn.hand + 0.2, { dur: 0.4, label: 'transfers work', bend: 0.12 });
edge('hand', 'codex', Hn.hand + 0.35, { dur: 0.7, bend: 0.18, label: 'delivered' });
route(['cp', 'hand', 'codex'], Hn.hand + 0.4, 0.8, { carry: true, stay: 0.7 });
ping('codex', Hn.hand + 1.2, { reach: 9 });
sync(Hn.hand, 'node', 'Handover node: Claude Code to Codex');
sync(Hn.hand + 0.4, 'whoosh', 'The checkpoint travels to Codex (camera follows)');
sync(Hn.hand + 1.2, 'impact', 'Codex receives the checkpoint');

// ── failures (74 to 84): a failure and the check that passed, found before the next agent repeats it ──────────────
const F = T.failures;
ping('s5', 74.0);
node('o1', 74.3, 'node --test checkout.test.ts', 'Observation · exit 1', { size: 4, side: 'right', broken: [[74.3, 0.42]] });
edge('s5', 'o1', 74.25, { dur: 0.3, bend: 0.1, label: 'observed in' });
sync(74.3, 'build', 'A failed run builds broken (cells missing)');
node('ep', 74.75, 'Checkout contract test failed', 'FailureEpisode', { size: 5, side: 'above', keep: true });
edge('ep', 'o1', 74.65, { dur: 0.35, label: 'has observation', bend: 0.1 });
edge('ep', 'file', 75.0, { dur: 0.45, label: 'affects file', bend: -0.12 });
edge('ep', 'project', 75.15, { dur: 0.5, bend: 0.1 });
node('sig', 75.3, 'Named test failure', 'FailureSignature', { size: 3, side: 'left' });
edge('ep', 'sig', 75.25, { dur: 0.35, label: 'matches signature', bend: -0.1 });
sync(74.75, 'node', 'FailureEpisode');
sync(75.0, 'hairline', 'Episode affects checkout.ts');
sync(75.3, 'node', 'FailureSignature');
node('a1', F.fix + 0.1, 'Keep currency in the quote', 'ResolutionAttempt', { size: 4, side: 'below' });
edge('ep', 'a1', F.fix, { dur: 0.4, label: 'has attempt', bend: 0.12 });
node('o2', F.fix + 0.55, 'node --test checkout.test.ts', 'Observation · exit 0', { size: 4, side: 'right' });
edge('a1', 'o2', F.fix + 0.5, { dur: 0.35, label: 'supported by', bend: -0.1 });
edge('o2', 's5', F.fix + 0.8, { dur: 0.35, bend: 0.1 });
ping('o2', F.fix + 1.0, { reach: 8 });
sync(F.fix, 'node', 'ResolutionAttempt');
sync(F.fix + 0.55, 'build', 'The passing run builds whole');
sync(F.fix + 1.0, 'impact', 'The check passed: the fix is verified');
// later, another agent starts work on the same file: the experience reaches it first
node('s6', F.found, 'Add a discount code', 'Session · Claude Code', { size: 3, side: 'left' });
edge('claude', 's6', F.found - 0.1, { dur: 0.55, bend: 0.14 });
edge('s6', 'project', F.found + 0.2, { dur: 0.45, bend: -0.1 });
edge('s6', 'file', F.found + 0.45, { dur: 0.4, query: true, label: 'asks about', bend: -0.1 });
route(['s6', 'file', 'ep', 'a1'], F.found + 0.65, 0.8, { stay: 1.2 });
ping('ep', F.found + 1.15, { reach: 8 });
edge('a1', 's6', F.found + 1.4, { dur: 0.55, label: 'advisory', bend: 0.16 });
route(['a1', 's6', 'claude'], F.found + 1.45, 0.7, { carry: true, agent: undefined, stay: 0.5 });
ping('claude', F.found + 2.15, { reach: 9 });
sync(F.found, 'node', 'A new Claude Code chat on the same file');
sync(F.found + 0.65, 'whoosh', 'Lookup: file -> episode -> the fix');
sync(F.found + 1.15, 'impact', 'The past failure is found');
sync(F.found + 1.45, 'whoosh', 'The fix travels to Claude Code before it investigates');
sync(F.found + 2.15, 'impact', 'Claude Code receives it');

// ── graph (84 to 90): every part at once, and more of the store ────────────────────────────────────────────────────
const G = T.graph;
node('t2', 84.35, 'Add discounts to checkout', 'Task', { size: 3, side: 'above' });
node('m2', 84.55, 'Round discounts before applying them', 'Memory · Project convention', { size: 4, side: 'above' });
edge('s2', 't2', 84.25, { dur: 0.4, bend: 0.1 });
edge('t2', 'm2', 84.45, { dur: 0.35, bend: 0.1 });
edge('codex', 'm2', 84.6, { dur: 0.8, bend: -0.12 });
edge('m2', 'm1', 84.7, { dur: 0.6, label: 'related to', bend: -0.1 });
edge('t2', 'file', 84.5, { dur: 0.5, bend: 0.1 });
edge('cp', 'm1', 84.4, { dur: 0.7, bend: 0.2 });
edge('ep', 'w', 84.55, { dur: 0.8, bend: 0.14 });
edge('s6', 'codex', 84.8, { dur: 0.9, bend: 0.22 });
sync(G.at, 'drop', 'Pull back: the whole graph, every part at once');

// the rest of a real store: terms, evidence, sessions, declarations (no labels, no claims), in a wave from the centre
const hubs = ['m1', 'm2', 't1', 'file', 'q', 'h', 'ctl', 'tf', 'cp', 'w', 'ep', 'a1', 's1', 's2', 's3', 's5', 'project', 'md', 'c1'];
const r = rng('relate-world-finale');
let extra = 0;
for (const hub of hubs) {
  const count = hub === 'project' ? 7 : hub === 'file' ? 5 : 3;
  for (let i = 0; i < count; i++) {
    const a = r() * Math.PI * 2;
    const d = 70 + r() * 110;
    const id = `x${extra++}`;
    const x = P[hub][0] + Math.cos(a) * d;
    const y = P[hub][1] + Math.sin(a) * d * 0.8;
    P[id] = [x, y];
    const wave = 84.1 + Math.min(1.1, Math.hypot(x, y) / 1300) + r() * 0.12;
    NODES.push({ id, x, y, at: wave, size: 2, dur: 0.3, lit: [[0, 0.7]] });
    EDGES.push({ from: hub, to: id, at: wave - 0.12, dur: 0.25, bend: (r() - 0.5) * 0.3, lit: [[0, 0.7]] });
  }
}
// both agents reach many sessions
for (const [agent, n, side] of [['claude', 6, -1], ['codex', 6, 1]] as const) {
  for (let i = 0; i < n; i++) {
    const id = `${agent}-s${i}`;
    const k = i - (n - 1) / 2;
    const x = P[agent][0] - side * (150 + 26 * Math.abs(k));
    const y = P[agent][1] + (i - (n - 1) / 2) * 120;
    P[id] = [x, y];
    const at = 84.3 + i * 0.06;
    NODES.push({ id, x, y, at, size: 2, dur: 0.3, lit: [[0, 0.75]] });
    EDGES.push({ from: agent, to: id, at: at - 0.1, dur: 0.3, bend: side * 0.1 });
    EDGES.push({ from: id, to: 'project', at: at + 0.15, dur: 0.6, bend: side * -0.05, lit: [[0, 0.45]] });
  }
}
// one long breath of traffic across the whole graph on the last bars
route(['claude', 's1', 't1', 'm1', 'file', 'ep', 'a1', 'o2', 's5', 'codex'], 86.6, 1.6, { stay: 0.8 });
route(['codex', 's2', 'file', 'cp', 'hand', 'w', 's3', 'claude'], 87.0, 1.6, { stay: 0.8 });
ping('claude', 88.3, { reach: 10, dur: 0.8 });
ping('codex', 88.7, { reach: 10, dur: 0.8 });
ping('project', 88.0, { reach: 12, dur: 0.9 });
sync(86.6, 'whoosh', 'Traffic runs across the whole graph, Claude Code to Codex');
sync(87.0, 'whoosh', 'And back, Codex to Claude Code');
sync(88.0, 'impact', 'The Project pings (bar 44)');
sync(88.3, 'tick', 'Claude Code pings');
sync(88.7, 'tick', 'Codex pings');

// ── master brightness: the restarts (the graph blinks out and comes back) ──────────────────────────────────────────
const blink = (t: number, at: number) => {
  if (t < at || t > at + 0.5) return 1;
  const k = t - at;
  // down at once, a flicker, back by half a second (stepped like a power cycle, on ones)
  const steps: [number, number][] = [[0, 0.08], [0.08, 0.5], [0.12, 0.1], [0.22, 0.65], [0.3, 0.35], [0.38, 1]];
  let v = 1;
  for (const [s, b] of steps) if (k >= s) v = b;
  return v;
};
export function master(t: number) {
  return blink(t, T.memory.restart) * blink(t, T.handover.restart);
}
sync(T.memory.restart, 'drop', 'Restart: the graph blinks out and back');
sync(T.handover.restart, 'drop', 'Restart: everything blinks but the handover, which stays');

/** Nodes and edges that keep their light through the handover's restart: the transfer survives it. */
const STEADY = new Set(['cp', 'hand', 'w', 'codex', 'claude', 's3', 'chk']);

// ── the camera: [x, y, zoom, ox, oy] in global seconds ─────────────────────────────────────────────────────────────
type CamKey = Key<[number, number, number, number, number]>;
const CAM: CamKey[] = [
  // relate: the whole graph small on paper, a pull back into the window, then the push into memory
  [40.0, [0, 30, 0.4, 0, -40]],
  [41.9, [0, 30, 0.44, 0, -40]],
  [42.65, [0, 30, 0.3, 0, -70], 'settle'],
  [43.3, [-40, 0, 0.32, 0, -70]],
  [44.0, [-560, -270, 1.0, -60, 10], 'inOutCubic'],
  // memory: the decision; make room for the capture on the right; back
  [47.2, [-540, -270, 1.03, -60, 10]],
  [47.85, [-520, -270, 1.03, -470, 10], 'settle'],
  [49.6, [-510, -270, 1.04, -470, 10]],
  [50.0, [-500, -270, 1.04, -380, 10]],
  // after the restart: across to Codex's new chat
  [50.85, [240, -250, 0.78, -40, 0], 'inOutCubic'],
  [52.2, [260, -250, 0.8, -40, 0]],
  // the capture of what was delivered, Codex on the left of it
  [52.75, [1240, -180, 0.9, -230, 0], 'settle'],
  [53.75, [1240, -180, 0.92, -230, 0]],
  // codebase: whip to the code round the file
  [54.25, [640, -140, 1.0, -40, 20], 'inOutCubic'],
  [57.3, [660, -150, 1.04, -40, 20]],
  [57.95, [660, -150, 1.0, -520, 20], 'settle'],
  [59.9, [670, -150, 1.02, -520, 20]],
  [60.4, [670, -170, 1.02, -60, 20], 'settle'],
  [61.5, [680, -170, 1.04, -60, 20]],
  [62.0, [700, -170, 1.0, -560, 20], 'settle'],
  [63.6, [710, -170, 1.02, -560, 20]],
  // handover: whip to the lower left
  [64.25, [-560, 470, 1.0, -140, -60], 'inOutCubic'],
  [66.9, [-540, 470, 1.04, -140, -60]],
  // follow the checkpoint to Codex
  [68.0, [1240, 200, 0.9, -230, -30], 'inOutCubic'],
  [70.9, [1240, 200, 0.94, -230, -30]],
  // the restart: wide on the transfer that survives it
  [71.6, [380, 330, 0.74, 0, -40], 'inOutCubic'],
  [73.6, [400, 330, 0.76, 0, -40]],
  // failures: whip to the lower right
  [74.25, [700, 470, 1.0, -120, -60], 'inOutCubic'],
  [77.3, [720, 480, 1.04, -120, -60]],
  [77.95, [720, 480, 1.0, -560, -60], 'settle'],
  [79.9, [730, 480, 1.02, -560, -60]],
  // the next agent, on the left: the fix reaches it before it repeats the work
  [80.7, [-180, 440, 0.76, 0, -60], 'inOutCubic'],
  [81.9, [-200, 440, 0.78, 0, -60]],
  [82.45, [-200, 440, 0.78, -380, -60], 'settle'],
  [83.75, [-200, 440, 0.8, -380, -60]],
  // graph: the pull back on the drop, then a slow drift
  [85.6, [0, 90, 0.43, 0, -50], 'settle'],
  [90.0, [20, 90, 0.4, 0, -50], 'inOutSine'],
];

export function cam(t: number): Cam {
  const [x, y, zoom, ox, oy] = key(t, CAM);
  return { x, y, zoom, ox, oy };
}

/** Where a node stands on the stage at t (for links from the graph into a capture). */
export function nodeAt(id: string, t: number): [number, number] {
  const n = NODES.find((x) => x.id === id);
  if (!n) return [0, 0];
  const m = n.move ? key(t, n.move) : [0, 0];
  const c = cam(t);
  return [(n.x + m[0] - c.x) * c.zoom + 960 + (c.ox ?? 0), (n.y + m[1] - c.y) * c.zoom + 540 + (c.oy ?? 0)];
}

/** Puts the world into a graph. Every frame after: `g.draw(t, cam(t))`. */
export function buildWorld(g: Graph) {
  for (const n of NODES) {
    const steady = STEADY.has(n.id);
    g.node(steady ? { ...n, lit: n.lit ?? [[0, 1]] } : n);
  }
  for (const e of EDGES) g.edge(e);
  for (const r of ROUTES) g.route(r);
  for (const p of PINGS) g.ping(p);
  g.master = master;
  g.steady = STEADY;
  return g;
}

/** 0..1: how far into a stretch t is (a convenience for scenes). */
export const within = (t: number, a: number, b: number) => seg(t, a, b);
