/**
 * memory (44 to 54 s), owned by scenes-relate.
 *
 * Question, graph, the app proving it, answer:
 *   memory.1  Claude Code's task produces a memory node; it links to checkout.ts, v1.ts, its evidence and commit.
 *   memory.2  the real app: Claude Code saves the decision and it arrives in Project memory (relate-memory-save),
 *             then the decision opened with its provenance, held (relate-memory: agent, session, files).
 *   restart   the graph blinks out and back (50.0).
 *   memory.3  a new Codex chat names checkout.ts; the lookup walks the real retrieval path
 *             (:File)<-[:MODIFIED]-(:Task)-[:PRODUCED_MEMORY]->(m:Memory), shown once as the Cypher of SCHEMA.md,
 *             and the decision travels to Codex; the real app shows it delivered (relate-delivered).
 */
import { el, type SceneCtx } from '../stage';
import { relateCaption } from '../kit/relate-caption';
import { card } from '../kit/relate-card';
import { CAP, capEnd, links, relateEnd } from '../kit/relate-scene';
import { sync } from '../kit/relate-sync';
import { T } from '../kit/relate-world';

const M = T.memory;
const BOX: [number, number, number, number] = [1000, 150, 860, 640];

export function build(s: SceneCtx) {
  const { film } = s;
  const L = links(s);

  // the decision saved in the app, then opened with its provenance (one window, a cut between the two captures)
  const save = card(s, {
    name: 'relate-memory-save',
    at: M.save,
    out: M.card,
    cut: 'out',
    from: [0, 0.5],
    box: [[M.save, BOX]],
    view: [[M.save, 'panel'], [M.save + 0.55, 'list', 'settle']],
    play: { from: 1.57 },
  });
  const detail = card(s, {
    name: 'relate-memory',
    at: M.card,
    out: M.cardOut,
    cut: 'in',
    box: [[M.card, BOX]],
    view: [[M.card, 'row-decision'], [M.card + 0.15, 'row-decision'], [M.card + 0.6, 'detail', 'settle']],
  });
  L.add({ node: 'm1', card: save, region: 'list', at: M.save + 0.25, out: M.card });
  L.add({ node: 'm1', card: detail, region: 'detail', at: M.card, out: M.cardOut, dur: 0.01 });
  sync(M.save, 'cut', 'Capture: Claude Code saves the decision; the row arrives in Project memory');
  sync(M.card, 'cut', 'Hard cut: the decision opened with its provenance (agent, session, files), held');

  // Codex's chat with what was delivered with its first message
  const delivered = card(s, {
    name: 'relate-delivered',
    at: M.card2,
    out: s.t1,
    cut: 'out',
    from: [0, 0.5],
    box: [[M.card2, BOX]],
    view: [[M.card2, 'delivered']],
  });
  L.add({ node: 's2', card: delivered, region: 'delivered', at: M.card2 + 0.15, out: s.t1 });
  sync(M.card2, 'cut', 'Capture: the new Codex chat, the decision delivered with its first message');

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
  const codeOut = M.card2 + 0.1;
  film.el(code, { opacity: [[codeAt, 0], [codeAt + 0.25, 1], [codeOut - 0.3, 1], [codeOut, 0]], y: [[codeAt, 10], [codeAt + 0.4, 0, 'settle']] });
  sync(codeAt, 'tick', 'The Cypher of the retrieval path appears; its parts light as the lookup walks them');

  // captions: the question, the answer as the app proves it, the restart's answer
  const at1 = Math.max(s.t0 + 0.2, relateEnd() + 0.1);
  const c1 = relateCaption(s, 'memory.1', { ...CAP, at: at1 });
  const at2 = Math.max(M.save + 0.25, c1.out + 0.1);
  relateCaption(s, 'memory.2', { ...CAP, at: at2, out: Math.max(capEnd('memory.2', at2), M.restart - 0.15) });
  relateCaption(s, 'memory.3', { ...CAP, at: M.restart + 0.6, out: Math.max(capEnd('memory.3', M.restart + 0.6), s.t1 - 0.1) });
}
