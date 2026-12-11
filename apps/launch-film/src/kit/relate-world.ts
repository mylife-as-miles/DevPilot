/**
 * The Relate part's one graph (40 to 90 s): every node and edge the six sections draw, the camera that travels
 * through it, and the moments the sections hang their captions and captures on.
 *
 * It is one world because Devpilot's is: project memory, the codebase graph, handover and engineering experience
 * live in one local Relate store per project, anchored on shared File, Commit, Session and Agent nodes. Each
 * feature grows its own neighbourhood around `checkout.ts` and the Project; the finale pulls back and shows them as
 * the one graph they always were.
 *
 * Every label names a real thing of the sample project the captures show (scripts/capture/relate-fixture.ts and the
 * story in relate-capture.ts: the chats' titles, the memories, the symbols, the checkpoint, the failure), and every
 * `sub` is the schema's own label (SCHEMA.md, server/intelligence/*-graph.ts) or the panel's own words for it. Edges follow real relationships; `query` edges are lookups, drawn dotted. Small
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
  v1: [120, -480],
  dsc: [400, -120],
  // memory, upper left
  // memory, upper left: the website's path, File -> Task -> Decision -> Source session, right to left
  t1: [-130, -220],
  m1: [-520, -330],
  s1: [-840, -150],
  term1: [-700, -560],
  term2: [-520, -620],
  term3: [-340, -570],
  // Codex: its project convention, and the new chat that receives the decision (lower right)
  mT: [880, -620],
  s2: [990, 340],
  // codebase, right of the file
  q: [380, -330],
  ad: [600, -240],
  h: [820, -330],
  rt: [1040, -430],
  tct: [860, -80],
  tdt: [1000, -150],
  m2: [560, -560],
  c0: [-120, 330],
  // handover, lower left
  s3: [-900, 300],
  w: [-640, 500],
  td1: [-950, 740],
  td2: [-370, 760],
  chk: [-230, 640],
  cp: [-420, 320],
  hand: [60, 640],
  // failures, lower right round the Codex chat
  o1: [760, 470],
  ep: [500, 380],
  a1: [690, 690],
  o2: [960, 650],
  s6: [-600, 800],
};

// ── the moments every section is cut to (global seconds) ─────────────────────────────────────────────────────────
export const T = {
  relate: { at: 40, cap1: 40.35, window: 41.75, cap2: 42.15, pullBack: 42.0, pushIn: 43.3, end: 44 },
  memory: { at: 44, path: 44.3, save: 46.5, saveOut: 48.3, restart: 48.6, chat: 49.0, search: 49.55, deliver: 50.35, card2: 50.9, inspect: 52.5, end: 54 },
  codebase: { at: 54, bloom: 54.0, history: 56.3, card: 57.4, cardOut: 59.7, impact: 60.3, card2: 61.6, end: 64 },
  handover: { at: 64, gather: 66.7, hand: 67.9, card: 68.6, cardOut: 71.8, restart: 72.2, end: 74 },
  failures: { at: 74, fix: 76.2, card: 77.6, cardOut: 80.0, found: 80.6, card2: 82.3, end: 84 },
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
// each agent reaches the project: Claude Code through its sessions, Codex through the convention it contributed
node('s1', 40.75, 'The original Claude Code session', 'Source of the decision', { size: 3, labelAt: 46.15, lit: dimUntil(46.0), side: 'below' });
node('s3', 40.9, 'Discounts in the mobile checkout', 'Session · Claude Code', { size: 3, labelAt: 64.1, lit: dimUntil(64.0), side: 'left' });
node('mT', 41.0, 'Tests run on node --test', 'Memory · Project convention', { size: 3, labelAt: 84.9, lit: dimUntil(84.8, 0.5), side: 'above' });
edge('claude', 's1', 40.6, { dur: 0.4 });
edge('claude', 's3', 40.75, { dur: 0.4, bend: -0.1 });
edge('codex', 'mT', 40.8, { dur: 0.45, bend: -0.12 });
edge('s1', 'project', 41.05, { dur: 0.5, bend: -0.06 });
edge('s3', 'project', 41.15, { dur: 0.5, bend: 0.06 });
edge('mT', 'project', 41.2, { dur: 0.55, bend: 0.08 });
sync(40.6, 'hairline', 'Hairlines run from both agents into the graph');
sync(41.05, 'hairline', 'Both agents join the Project: one graph');
node('file', 41.2, 'checkout.ts', 'File', { size: 5, shape: 'ring', keep: true, side: 'right', labelAt: 43.3 });
node('w', 41.4, 'Show discount codes in the mobile checkout', 'WorkItem', { size: 4, labelAt: 64.55, lit: dimUntil(64.5), side: 'left' });
// below: at the larger labels (11 Dec) a label on its right ran into the Symbol's kind beside it
node('dsc', 41.45, 'discount.ts', 'File', { shape: 'ring', labelAt: 54.3, lit: dimUntil(54.2), side: 'below' });
node('v1', 41.5, 'v1.ts', 'File', { shape: 'ring', labelAt: 46.2, lit: dimUntil(46.1), side: 'right' });
edge('s3', 'w', 41.45, { dur: 0.35, bend: -0.12 });
edge('w', 'project', 41.6, { dur: 0.45, bend: 0.12 });
edge('file', 'dsc', 41.55, { dur: 0.35, label: 'imports', bend: 0.14 });
edge('v1', 'file', 41.6, { dur: 0.4, label: 'imports', bend: -0.2 });
sync(41.2, 'build', 'checkout.ts and its neighbours bloom round the Project');

// ── memory (44 to 54): the website's path, drawn in its order; a fresh Codex chat reaches it from the file ─────
// apps/landing #project-memory, "How a checkout decision is found": checkout.ts (File) -> Update the checkout
// response (Task that touched this file) -> Keep total and currency for older clients (Decision recorded during the
// task) -> The original Claude Code session (Source of the decision).
const M = T.memory;
ping('file', M.path - 0.2, { reach: 8 });
sync(M.path - 0.2, 'impact', 'checkout.ts pings: the path starts at the file');
node('t1', M.path + 0.3, 'Update the checkout response', 'Task that touched this file', { size: 4, side: 'below', keep: true });
edge('file', 't1', M.path, { dur: 0.5, label: 'modified', bend: 0.12 });
sync(M.path, 'hairline', 'File to the task that touched it');
node('m1', M.path + 1.0, 'Keep total and currency for older clients', 'Decision recorded during the task', { size: 5, dur: 0.5, keep: true, side: 'above' });
edge('t1', 'm1', M.path + 0.75, { dur: 0.45, label: 'produced memory', bend: -0.1 });
ping('m1', M.path + 1.5, { reach: 8 });
sync(M.path + 0.75, 'hairline', 'Task to the decision recorded during it');
sync(M.path + 1.0, 'build', 'The decision builds cell by cell (big node)');
edge('m1', 's1', M.path + 1.55, { dur: 0.5, label: 'from session', bend: 0.1 });
ping('s1', M.path + 2.05);
sync(M.path + 1.55, 'hairline', 'Decision to its source: the original Claude Code session');
sync(M.path + 2.05, 'impact', 'The source session lights');
for (const [i, [id, word]] of ([['term1', 'total'], ['term2', 'currency'], ['term3', 'clients']] as const).entries()) {
  node(id, 46.6 + i * 0.12, word, i === 1 ? 'Term' : undefined, { size: 2, font: 17, side: 'above' });
  edge(id, 'm1', 46.65 + i * 0.12, { dur: 0.3, bend: 0.05 * (i - 1) });
}
sync(46.6, 'tick', 'Three indexed terms tick on');
// the restart, then the other agent
node('s2', M.chat + 0.1, 'Add discount codes to checkout', 'Session · Codex', { size: 3, side: 'above' });
edge('codex', 's2', M.chat, { dur: 0.45, bend: 0.12 });
edge('s2', 'project', M.chat + 0.25, { dur: 0.5, bend: -0.08 });
sync(M.chat, 'node', 'A fresh Codex chat');
edge('s2', 'file', M.search, { dur: 0.4, query: true, label: 'first message', bend: 0.08 });
route(['s2', 'file', 't1', 'm1'], M.search + 0.2, 0.75, { stay: 0.9 });
sync(M.search, 'hairline', "Codex's first message names checkout.ts (dotted: a lookup)");
sync(M.search + 0.2, 'whoosh', 'Traversal: File <-MODIFIED- Task -PRODUCED_MEMORY-> Memory');
ping('m1', M.search + 0.95, { reach: 8 });
sync(M.search + 0.95, 'impact', 'The decision is reached through the file');
edge('m1', 's2', M.deliver, { dur: 0.55, label: 'delivered', bend: -0.12 });
route(['m1', 's2', 'codex'], M.deliver + 0.1, 0.65, { carry: true, stay: 0.5 });
ping('codex', M.deliver + 0.75, { reach: 9 });
sync(M.deliver, 'whoosh', 'The decision travels from the memory to Codex');
sync(M.deliver + 0.75, 'impact', 'Codex receives it (ping on the ivory dot)');
// the source, inspected
route(['m1', 's1'], M.inspect - 0.1, 0.45, { stay: 1.2 });
ping('s1', M.inspect + 0.35, { reach: 9 });
sync(M.inspect - 0.1, 'whoosh', 'Back along the path to the source session');
sync(M.inspect + 0.35, 'impact', 'The source session is inspected');

// ── codebase (54 to 64): declarations, imports, calls, tests and history; follow the calls to the tests ──────────
const C = T.codebase;
const fromFile = (id: string, at: number): readonly Key<[number, number]>[] => [
  [at, [P.file[0] - P[id][0], P.file[1] - P[id][1]]],
  [at + 0.55, [0, 0], 'settle'],
];
ping('file', 54.0, { reach: 10 });
const code: [string, number, string, string, Partial<NodeSpec>][] = [
  ['q', 54.05, 'discountFor', 'Function', { size: 4, side: 'above', keep: true }],
  ['ad', 54.2, 'discount', 'Symbol', { size: 3, side: 'below' }],
  ['h', 54.4, 'checkout', 'Function', { size: 3, side: 'above' }],
  ['rt', 54.6, 'postCheckout', 'Function', { size: 3, side: 'above' }],
  ['tct', 54.75, 'checkout.test.ts', 'File', { shape: 'ring', side: 'below' }],
  ['tdt', 54.9, 'discount.test.ts', 'File', { shape: 'ring', side: 'right' }],
];
for (const [id, at, label, sub, o] of code) node(id, at, label, sub, { move: fromFile(id, at), dur: 0.5, ...o });
ping('q', 54.6, { reach: 8 });
sync(54.0, 'build', 'Codebase bloom starts from checkout.ts (nodes fly out on the half beats)');
sync(54.6, 'impact', 'discountFor: this function');
edge('dsc', 'q', 54.5, { dur: 0.3, label: 'declares', bend: -0.1 });
// no label: discount.ts's own, now under its ring, stands where this edge's 'declares' did (the edge above keeps the word)
edge('file', 'h', 54.65, { dur: 0.35, bend: 0.1 });
edge('ad', 'q', 55.0, { dur: 0.35, label: 'calls', bend: 0.1 });
edge('h', 'ad', 55.15, { dur: 0.3, label: 'references', bend: 0.1 });
edge('rt', 'h', 55.3, { dur: 0.35, label: 'calls', bend: -0.1 });
edge('tdt', 'h', 55.45, { dur: 0.35, label: 'calls', bend: 0.12 });
edge('tct', 'h', 55.6, { dur: 0.35, label: 'calls', bend: -0.1 });
sync(55.0, 'hairline', 'Calls: discount -> discountFor');
sync(55.3, 'hairline', 'Calls: postCheckout -> checkout');
sync(55.45, 'hairline', 'The tests call checkout');
// history and memory in the same graph
node('c0', C.history, 'Add discount codes', 'Commit', { size: 3, side: 'below' });
edge('file', 'c0', C.history - 0.1, { dur: 0.4, label: 'changed in', bend: 0.14 });
edge('dsc', 'c0', C.history + 0.15, { dur: 0.5, bend: -0.12 });
sync(C.history, 'node', 'Git history: the commit joins the files');
node('m2', 56.95, 'Round the discount first', 'Memory · Technical constraint', { size: 4, side: 'above' });
edge('codex', 'm2', 56.75, { dur: 0.6, label: 'contributed', bend: 0.12 });
edge('m2', 'q', 57.15, { dur: 0.4, label: 'linked symbol', bend: -0.12 });
edge('m2', 'dsc', 57.3, { dur: 0.45, bend: 0.14 });
ping('q', 57.55);
sync(56.95, 'node', "Codex's rule, linked to the discountFor symbol");
// impact: follow the calls to the related tests
route(['q', 'ad', 'h', 'tdt'], C.impact, 1.3, { stay: 1.6 });
route(['h', 'tct'], C.impact + 1.0, 0.4, { stay: 1.3 });
ping('q', C.impact - 0.05);
ping('ad', C.impact + 0.4);
ping('h', C.impact + 0.85);
ping('tdt', C.impact + 1.3, { reach: 9, dur: 0.8 });
ping('tct', C.impact + 1.4, { reach: 9, dur: 0.8 });
sync(C.impact - 0.05, 'impact', 'Impact starts at discountFor');
sync(C.impact + 0.4, 'tick', 'Impact: discount');
sync(C.impact + 0.85, 'tick', 'Impact: checkout');
sync(C.impact + 1.3, 'impact', 'Impact reaches the related tests (two pings)');

// ── handover (64 to 74): a checkpoint gathers into one node and goes to the other agent ────────────────────────────
const Hn = T.handover;
ping('s3', 64.0);
ping('w', 64.5);
const into = (id: string, at: number): readonly Key<[number, number]>[] => [
  [at, [0, 0]],
  [at + 0.55, [P.cp[0] - P[id][0], P.cp[1] - P[id][1]], 'inCubic'],
];
// the two open items let go of their names as they gather: moving together, the names ran over each other (67.2 s)
node('td1', 64.9, 'Show the discount line on the mobile receipt', 'Outstanding work', { size: 3, side: 'below', move: into('td1', Hn.gather), out: Hn.gather + 0.42, labelOut: Hn.gather - 0.1 });
node('td2', 65.15, 'Cover the v1 discount in a test', 'Outstanding work', { size: 3, side: 'right', move: into('td2', Hn.gather + 0.1), out: Hn.gather + 0.52, labelOut: Hn.gather - 0.1 });
node('chk', 65.4, 'test succeeded · exit 0', 'Verification evidence', { size: 3, side: 'right' });
edge('w', 'td1', 64.85, { dur: 0.3, bend: 0.1, out: Hn.gather });
edge('w', 'td2', 65.1, { dur: 0.3, bend: -0.1, out: Hn.gather });
edge('w', 'chk', 65.35, { dur: 0.35, bend: -0.1, out: Hn.gather + 0.6 });
sync(64.9, 'node', 'Outstanding work: Show the discount line on the mobile receipt');
sync(65.15, 'node', 'Outstanding work: Cover the v1 discount in a test');
sync(65.4, 'node', 'Verification evidence: test succeeded, exit 0');
node('cp', Hn.gather + 0.45, 'Checkpoint', 'HandoverCheckpoint', { size: 6, dur: 0.5, keep: true, side: 'above' });
ping('cp', Hn.gather + 0.95, { reach: 9 });
sync(Hn.gather, 'whoosh', 'The open work gathers into one node');
sync(Hn.gather + 0.45, 'build', 'The checkpoint builds (6 x 6 cells)');
edge('w', 'cp', Hn.gather + 0.4, { dur: 0.35, label: 'has checkpoint', bend: 0.1 });
edge('cp', 'chk', Hn.gather + 0.6, { dur: 0.4, label: 'includes', bend: 0.1 });
edge('cp', 'v1', Hn.gather + 0.75, { dur: 0.55, label: 'references file', bend: -0.1 });
edge('cp', 'm1', Hn.gather + 0.85, { dur: 0.6, label: 'relevant memory', bend: 0.14 });
edge('cp', 's3', Hn.gather + 0.8, { dur: 0.35, bend: 0.1 });
sync(Hn.gather + 0.75, 'hairline', 'The checkpoint reaches the file and the decisions');
node('hand', Hn.hand, 'Claude Code → Codex', 'Handover', { size: 4, side: 'below', keep: true });
edge('cp', 'hand', Hn.hand - 0.05, { dur: 0.35, label: 'uses checkpoint', bend: 0.1 });
edge('hand', 'w', Hn.hand + 0.2, { dur: 0.4, label: 'transfers work', bend: 0.12 });
edge('hand', 'codex', Hn.hand + 0.35, { dur: 0.7, bend: 0.18, label: 'delivered' });
route(['cp', 'hand', 'codex'], Hn.hand + 0.4, 0.8, { carry: true, stay: 0.7 });
ping('codex', Hn.hand + 1.2, { reach: 9 });
sync(Hn.hand, 'node', 'Handover node: Claude Code to Codex');
sync(Hn.hand + 0.4, 'whoosh', 'The checkpoint travels to Codex (camera follows)');
sync(Hn.hand + 1.2, 'impact', 'Codex receives the checkpoint');

// ── failures (74 to 84): what failed, what was tried, what passed; found before the next agent repeats it ────────
const F = T.failures;
ping('s2', 74.0);
node('o1', 74.3, 'failed · exit 1', 'Observation', { size: 4, side: 'right', broken: [[74.3, 0.42]] });
edge('o1', 's2', 74.25, { dur: 0.35, bend: 0.1, label: 'observed in' });
edge('o1', 'tdt', 74.5, { dur: 0.55, bend: 0.1 });
sync(74.3, 'build', 'A failed run builds broken (cells missing)');
node('ep', 74.75, 'A 15% code rounds the discount to whole cents', 'FailureEpisode', { size: 5, side: 'above', keep: true });
edge('ep', 'o1', 74.65, { dur: 0.35, label: 'has observation', bend: 0.1 });
edge('ep', 'project', 75.1, { dur: 0.55, bend: 0.1 });
sync(74.75, 'node', 'FailureEpisode');
node('a1', F.fix + 0.1, 'Round the discount with Math.round', 'ResolutionAttempt', { size: 4, side: 'left' });
edge('ep', 'a1', F.fix, { dur: 0.4, label: 'has attempt', bend: 0.12 });
node('o2', F.fix + 0.65, 'passed · exit 0', 'Observation', { size: 4, side: 'below' });
edge('a1', 'o2', F.fix + 0.6, { dur: 0.35, label: 'supported by', bend: -0.1 });
edge('o2', 's2', F.fix + 0.9, { dur: 0.4, bend: 0.1 });
ping('o2', F.fix + 1.1, { reach: 8 });
sync(F.fix, 'node', 'ResolutionAttempt');
sync(F.fix + 0.65, 'build', 'The passing run builds whole');
sync(F.fix + 1.1, 'impact', 'The check passed: the fix is verified');
// a later Claude Code chat: the experience is found before it investigates again
node('s6', F.found, 'Checkout total is a cent off', 'Session · Claude Code', { size: 3, side: 'left' });
edge('claude', 's6', F.found - 0.1, { dur: 0.55, bend: 0.14 });
edge('s6', 'project', F.found + 0.2, { dur: 0.45, bend: -0.1 });
edge('s6', 'ep', F.found + 0.45, { dur: 0.5, query: true, label: 'search', bend: -0.1 });
route(['s6', 'ep', 'a1', 'o2'], F.found + 0.65, 0.8, { stay: 1.2 });
ping('ep', F.found + 1.1, { reach: 8 });
route(['o2', 'a1', 'ep', 's6', 'claude'], F.found + 1.5, 0.8, { carry: true, stay: 0.5 });
ping('claude', F.found + 2.3, { reach: 9 });
sync(F.found, 'node', 'A later Claude Code chat');
sync(F.found + 0.65, 'whoosh', 'Lookup: the episode, the attempt, the passing run');
sync(F.found + 1.1, 'impact', 'The past failure is found');
sync(F.found + 1.5, 'whoosh', 'What fixed it travels to Claude Code');
sync(F.found + 2.3, 'impact', 'Claude Code has it before it investigates');

// ── graph (84 to 90): every part at once, and more of the store ────────────────────────────────────────────────────
const G = T.graph;
edge('s2', 'm2', 84.25, { dur: 0.6, bend: 0.12 });
edge('hand', 'm2', 84.35, { dur: 0.8, bend: -0.16 });
edge('ep', 'dsc', 84.45, { dur: 0.6, bend: 0.12 });
edge('s6', 'file', 84.55, { dur: 0.7, bend: -0.1 });
sync(G.at, 'drop', 'Pull back: the whole graph, every part at once');

// the rest of a real store: terms, evidence, sessions, declarations (no labels, no claims), in a wave from the centre
const hubs = ['m1', 'm2', 't1', 'file', 'q', 'h', 'dsc', 'tdt', 'cp', 'w', 'ep', 'a1', 's1', 's2', 's3', 's6', 'project', 'v1', 'c0', 'mT'];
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
    const y = P[agent][1] + k * 120;
    P[id] = [x, y];
    const at = 84.3 + i * 0.06;
    NODES.push({ id, x, y, at, size: 2, dur: 0.3, lit: [[0, 0.75]] });
    EDGES.push({ from: agent, to: id, at: at - 0.1, dur: 0.3, bend: side * 0.1 });
    EDGES.push({ from: id, to: 'project', at: at + 0.15, dur: 0.6, bend: side * -0.05, lit: [[0, 0.45]] });
  }
}
// one long breath of traffic across the whole graph on the last bars
route(['claude', 's1', 'm1', 't1', 'file', 'dsc', 'q', 'ad', 'h', 'tdt', 'o1', 's2', 'codex'], 86.6, 1.7, { stay: 0.8 });
route(['codex', 'hand', 'cp', 'w', 's3', 'claude'], 87.0, 1.5, { stay: 0.8 });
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

// ── focus: each section is about its own neighbourhood; the rest of the graph stays, a third as bright, unlabelled ──
const ALWAYS = new Set(['claude', 'codex']);
const FOCUS: [number, Set<string> | null][] = [
  [T.relate.at, null],
  [T.memory.at, new Set(['project', 'file', 't1', 'm1', 's1', 'term1', 'term2', 'term3', 's2', 'v1'])],
  // while the card shows what Codex received, the decision's side rests behind it: only the way Codex came is lit
  [T.memory.card2, new Set(['project', 'file', 't1', 's2'])],
  // the provenance: the memory, the session it came from, the task and the file it touched
  [T.memory.inspect, new Set(['project', 'file', 't1', 'm1', 's1', 'term1', 'term2', 'term3'])],
  [T.codebase.at, new Set(['project', 'file', 'dsc', 'q', 'ad', 'h', 'rt', 'tct', 'tdt', 'c0', 'm2'])],
  [T.handover.at, new Set(['s3', 'w', 'td1', 'td2', 'chk', 'cp', 'hand', 'v1', 'm1'])],
  [T.failures.at, new Set(['s2', 'o1', 'ep', 'a1', 'o2', 's6', 'tdt'])],
  // the later chat finds it: the card shows what it found, the old run rests behind it
  [T.failures.card2, new Set(['s6'])],
  [T.graph.at, null],
];
/**
 * Agent marks that rest behind a card: the camera brings Claude Code under the card of what Codex received, and a
 * mark and a card both half lit read as two layers of text. It rests from half a second before the card and comes
 * back with the source session it is about.
 */
const BEHIND: [number, number, string][] = [[T.memory.card2, T.memory.inspect, 'claude']];
/** 0..1: how much a node is what the moment is about (blended over half a second at each section's start). */
export function focus(id: string, t: number) {
  if (ALWAYS.has(id)) {
    // an agent's mark rests while a card lies over it, from before the card comes until the card goes
    let f = 1;
    for (const [a, b, who] of BEHIND) if (who === id) f -= seg(t, a - 0.45, a + 0.05) - seg(t, b - 0.15, b + 0.35);
    return f;
  }
  let f = 0;
  for (let i = 0; i < FOCUS.length; i++) {
    const [at, set] = FOCUS[i];
    const next = FOCUS[i + 1]?.[0] ?? Infinity;
    const w = (i === 0 ? 1 : seg(t, at - 0.15, at + 0.35)) - (next === Infinity ? 0 : seg(t, next - 0.15, next + 0.35));
    if (w > 0) f += w * (!set || set.has(id) ? 1 : 0);
  }
  return f;
}
/** In the finale only the agents, the Project and the file keep their names: the rest is the graph itself. */
const FINALE_NAMES = new Set(['claude', 'codex', 'project', 'file']);
// the other names are already going as the focus widens to the whole graph on the drop (from 83.85), so they never
// light together: out from 84.35 they all rose to full first and piled up over the pull back (both judges, round 3)
const NAMES_OUT = T.graph.at - 0.25;

// ── the camera: [x, y, zoom, ox, oy] in global seconds ─────────────────────────────────────────────────────────────
type CamKey = Key<[number, number, number, number, number]>;
const CAM: CamKey[] = [
  // relate: the whole graph small on paper, a pull back into the window, then the push into memory
  [40.0, [0, 30, 0.4, 0, -40]],
  [41.9, [0, 30, 0.44, 0, -40]],
  [42.65, [0, 30, 0.3, 0, -70], 'settle'],
  [43.3, [-40, 0, 0.32, 0, -70]],
  [44.0, [-350, -100, 1.0, 0, 10], 'inOutCubic'],
  // memory: the path, right to left; room for the capture on the right (the window is 1020 px wide from 11 Dec and
  // starts at 850: the graph stands 90 px further in, so the source session's name clears the frame's left margin and
  // the Claude Code mark stands whole at the left, not cut by the frame's edge)
  [46.0, [-345, -100, 1.02, 0, 10]],
  [46.65, [-470, -66, 0.68, -380, 30], 'settle'],
  [48.3, [-465, -66, 0.69, -380, 30]],
  // the restart, then wide: the fresh Codex chat, the file and the path in one view
  [49.25, [160, -20, 0.74, 0, 70], 'inOutCubic'],
  [50.5, [165, -20, 0.745, 0, 70]],
  // what Codex received: Codex on the right, the capture on the left; Codex far enough in for its name (at ox 710 it
  // stood 20 px from the edge and its name faded at the frame's margin: both judges of the fourth round)
  [51.35, [1000, 120, 0.58, 620, 0], 'settle'],
  [52.4, [1010, 120, 0.59, 620, 0]],
  // back to the source: the session, the capture of its provenance on the right
  [53.05, [-560, -150, 0.95, -560, 70], 'inOutCubic'],
  [53.9, [-550, -150, 0.97, -560, 70]],
  // codebase: whip to the code round the file
  [54.25, [600, -105, 0.95, -40, 30], 'inOutCubic'],
  [57.0, [620, -110, 0.98, -40, 30]],
  [57.9, [640, -140, 0.8, -550, 40], 'settle'],
  [59.7, [650, -140, 0.82, -550, 40]],
  [60.3, [640, -130, 0.95, -60, 30], 'settle'],
  [61.4, [650, -130, 0.98, -60, 30]],
  [61.95, [650, -150, 0.8, -550, 40], 'settle'],
  [63.6, [660, -150, 0.82, -550, 40]],
  // handover: whip to the lower left, pulled out enough that the Claude Code mark and its name stand clear of the
  // corner (at 0.9 the mark stood at 208, 75 and its name faded at the margin: both judges of the fourth round)
  [64.25, [-540, 448, 0.8, -140, -60], 'inOutCubic'],
  [66.6, [-525, 435, 0.82, -140, -60]],
  [67.35, [-520, 420, 0.86, -470, -60], 'settle'],
  // follow the checkpoint to Codex
  [68.6, [1060, 240, 0.86, -470, -30], 'inOutCubic'],
  [71.4, [1070, 240, 0.88, -470, -30]],
  // the restart: wide on the transfer that survives it
  [72.1, [0, 330, 0.5, 0, -40], 'inOutCubic'],
  [73.6, [10, 330, 0.51, 0, -40]],
  // failures: whip to the lower right
  [74.25, [740, 400, 1.0, -120, -60], 'inOutCubic'],
  [77.3, [750, 410, 1.04, -120, -60]],
  // beside the wider window: a little further out and in, so the episode's and the attempt's names clear the left margin and the Codex chat's node stands clear of the window
  [78.0, [740, 470, 0.83, -367, -60], 'settle'],
  [79.9, [748, 470, 0.845, -365, -60]],
  // the later chat on the left: what fixed it reaches it before it repeats the work
  [80.7, [-200, 520, 0.7, 0, 0], 'inOutCubic'],
  [82.2, [-210, 520, 0.71, 0, 0]],
  [82.85, [-850, 520, 0.85, -330, 0], 'settle'],
  [83.75, [-860, 520, 0.87, -330, 0]],
  // graph: the pull back on the drop, then a slow drift
  [85.6, [0, 90, 0.43, 0, -50], 'settle'],
  [90.0, [20, 90, 0.4, 0, -50], 'inOutSine'],
];

export function cam(t: number): Cam {
  const [x, y, zoom, ox, oy] = key(t, CAM);
  return { x, y, zoom, ox, oy };
}

/** The named nodes in focus that have appeared by t and where they stand (for checks of the framing, `scripts/check-framing.mjs`). */
export function namedAt(t: number) {
  return NODES.filter((n) => n.label && n.at <= t && focus(n.id, t) > 0.5).map((n) => ({ id: n.id, label: n.label as string, at: nodeAt(n.id, t) }));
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
    const named = n.label && !FINALE_NAMES.has(n.id) ? { labelOut: Math.min(n.labelOut ?? Infinity, NAMES_OUT) } : {};
    g.node({ ...n, ...named, ...(steady ? { lit: n.lit ?? [[0, 1]] } : {}) });
  }
  for (const e of EDGES) g.edge(e);
  for (const r of ROUTES) g.route(r);
  for (const p of PINGS) g.ping(p);
  g.master = master;
  g.steady = STEADY;
  g.focus = focus;
  g.labelZoom = 0.64;
  // labels at 1.25: a 20 px label reads 25 px at 1080p, about 12 px on a phone or in a Devpost embed
  g.labelScale = 1.42; // 11 Dec: labels a step larger (a node's name 28 px, its kind 23 px), so a phone reads them
  return g;
}

/** 0..1: how far into a stretch t is (a convenience for scenes). */
export const within = (t: number, a: number, b: number) => seg(t, a, b);
