/**
 * memory (44 to 54 s), owned by scenes-relate.
 *
 * The website's own figure, "How a checkout decision is found" (apps/landing #project-memory), drawn in its order as
 * the hero of the part: checkout.ts (File) -> Update the checkout response (Task that touched this file) -> Keep total
 * and currency for older clients (Decision recorded during the task) -> The original Claude Code session (Source of
 * the decision).
 *   memory.1  the path draws itself from the file, node by node.
 *   memory.2  the real app: Claude Code saves the decision and it arrives in Project memory (relate-memory-save).
 *   restart   the graph blinks out and back (48.6).
 *   memory.3  a fresh Codex chat names checkout.ts; the lookup walks the same path, which is the real retrieval Cypher
 *             of SCHEMA.md, shown once with its parts lit in step; the decision travels to Codex (relate-delivered);
 *             then back along the path to the source session, inspected in the app (relate-memory: its evidence).
 */
import { seg } from '@devpilot/cines';
import { el, type SceneCtx } from '../stage';
import { relateCaption } from '../kit/relate-caption';
import { card } from '../kit/relate-card';
import { CAP, capEnd, links, relateEnd } from '../kit/relate-scene';
import { occlude } from '../kit/relate-occlude';
import { sync } from '../kit/relate-sync';
import { T } from '../kit/relate-world';

const M = T.memory;

const RIGHT: [number, number, number, number] = [1150, 180, 710, 580];
/**
 * The key lines each card pushes in on (capture CSS px): the app's 13 px words read 26 px at 1080p, about 14 px on a
 * phone; the panel is shown whole first.
 */
const SAVED_ROW: [number, number, number, number] = [905, 462, 352, 140];
const DELIVERED_ROW: [number, number, number, number] = [905, 262, 352, 125];
const EVIDENCE: [number, number, number, number] = [905, 727, 352, 130];
/** the save plays at half speed from 1.4 s: the decision lands at 46.97 and the window leaves before the second memory (2.2 s) pushes it down */
const SAVE_OUT = M.save + 1.6;
const LEFT: [number, number, number, number] = [60, 170, 700, 560];
/** the rows' second lines run past these narrow views: a wider fade on the right lets them dissolve, not stop */
const WIDE: [number, number, number, number] = [44, 44, 12, 72];

export function build(s: SceneCtx) {
  const { film } = s;
  const L = links(s);

  // Claude Code records it: the save, the row arriving in Project memory
  const save = card(s, {
    name: 'relate-memory-save',
    at: M.save,
    out: SAVE_OUT,
    from: [0, 0.5],
    box: [[M.save, RIGHT]],
    view: [[M.save, [905, 330, 510, 407]], [M.save + 0.45, [905, 440, 510, 180], 'settle'], [M.save + 0.75, SAVED_ROW, 'settle']],
    play: { from: 1.4, speed: 0.5 },
    fade: WIDE,
  });
  L.add({ node: 'm1', card: save, region: SAVED_ROW, at: M.save + 0.25, out: SAVE_OUT });
  sync(M.save, 'cut', 'Capture: Claude Code saves the decision; the row arrives in Project memory');

  // the fresh Codex chat with what it received with its first message
  const delivered = card(s, {
    name: 'relate-delivered',
    at: M.card2,
    out: M.inspect,
    cut: 'out',
    from: [1, 0.5],
    box: [[M.card2, LEFT]],
    view: [[M.card2, 'delivered'], [M.card2 + 0.45, DELIVERED_ROW, 'settle']],
    fade: WIDE,
  });
  L.add({ node: 's2', card: delivered, region: DELIVERED_ROW, at: M.card2 + 0.15, out: M.inspect });
  sync(M.card2, 'cut', 'Capture: the fresh Codex chat, the decision delivered with its first message');

  // the source, inspected: the decision opened with its evidence (agent, session, time)
  const detail = card(s, {
    name: 'relate-memory',
    at: M.inspect,
    out: s.t1,
    cut: true,
    box: [[M.inspect, RIGHT]],
    view: [[M.inspect, 'detail'], [M.inspect + 0.5, 'detail'], [M.inspect + 0.9, EVIDENCE, 'settle']],
    fade: WIDE,
  });
  L.add({ node: 's1', card: detail, region: EVIDENCE, at: M.inspect + 0.5, out: s.t1 });
  sync(M.inspect, 'cut', 'Hard cut: the decision opened, its evidence names the source session');

  // the real retrieval path, once, lit as the lookup walks it (SCHEMA.md, the actual Cypher)
  const code = el('div', 'rel-code', s.root);
  code.style.left = `${CAP.x}px`;
  code.style.top = '96px';
  const parts: [string, number][] = [
    ['MATCH ', 0],
    ['(:File {id:file})', M.search + 0.2],
    ['<-[:MODIFIED]-', M.search + 0.42],
    ['(:Task)', M.search + 0.55],
    ['-[:PRODUCED_MEMORY]->', M.search + 0.75],
    ['(m:Memory)', M.search + 0.9],
  ];
  for (const [text, lit] of parts) {
    const span = el('span', '', code);
    span.textContent = text;
    if (lit) film.el(span, { opacity: [[lit - 0.01, 0.38], [lit + 0.12, 1, 'outCubic']] });
    else span.style.opacity = '0.6';
  }
  const codeAt = M.search;
  const codeOut = M.card2 + 0.3;
  film.el(code, { opacity: [[codeAt, 0], [codeAt + 0.25, 1], [codeOut - 0.3, 1], [codeOut, 0]], y: [[codeAt, 10], [codeAt + 0.4, 0, 'settle']] });
  occlude((t) => (t < codeAt || t > codeOut ? null : { r: [CAP.x - 10, 90, 1010, 44], a: seg(t, codeAt, codeAt + 0.25) * (1 - seg(t, codeOut - 0.3, codeOut)) }));
  sync(codeAt, 'tick', 'The Cypher of the retrieval path appears; its parts light as the lookup walks them');

  // captions: the question while the path draws, the answer as the app proves it, the restart's answer
  const at1 = Math.max(s.t0 + 0.2, relateEnd() + 0.1);
  const c1 = relateCaption(s, 'memory.1', { ...CAP, at: at1 });
  const at2 = Math.max(M.save + 0.1, c1.out + 0.1);
  const c2 = relateCaption(s, 'memory.2', { ...CAP, at: at2, out: Math.max(capEnd('memory.2', at2), M.restart - 0.1) });
  const at3 = Math.max(M.chat, c2.out + 0.1);
  relateCaption(s, 'memory.3', { ...CAP, at: at3, out: Math.max(capEnd('memory.3', at3), s.t1 - 0.1) });
}
