/**
 * open (0–14 s), owned by scenes-story.
 *
 * Paper and ink. A quiet sheet with grain, the story told in bold small captions: what your agents
 * learned yesterday, and that a new chat starts without it. As each thing is named it appears as a
 * node of the shared graph vocabulary (a square of dither cells, its label beside it), scattered
 * and unconnected. On "Scattered." they drift apart; on "Unless they can see how it relates."
 * hairlines join them, branching wave by wave round the words. Then the graph folds into one cell,
 * the paper turns to ink from that cell, and on the drop (14.0) the cell is the first of the mark.
 *
 * Why paper: the "before" is a page of notes, calm and unlit; the app and everything after it live
 * on ink and the field, so the drop into ink at 14.0 is the film's first change of world.
 */
import { clamp, dissolveOrder, ease, key, lerp, makeCanvas, maskedLayer, seg, wob } from '@devpilot/cines';
import { el, type SceneCtx } from '../stage';
import { FIRST_CELL, OPEN } from '../kit/story-plan';
import { capKeys, storyCap } from '../kit/story-text';
import { grain } from '../kit/story-grain';
import { bow, drawEdge, graphNode, nodeKeys, type GNode } from '../kit/story-graph';
import '../css/story.css';

const C: [number, number] = [960, 540];
const INK = '#141414';

export function build(s: SceneCtx) {
  const { film } = s;
  const ground = el('div', 's-paper', s.root);
  ground.style.background = 'radial-gradient(ellipse 75% 70% at 50% 46%, #f6f6f3 0%, #f1f0ec 62%, #e6e5df 100%)';

  // everything on the sheet moves with one slow push of the camera
  const cam = el('div', 's-cam', s.root);
  const edges = makeCanvas(1920, 1080);
  edges.className = 's-edges';
  cam.append(edges);
  const g = edges.getContext('2d')!;

  // ── captions: a question, short answers ──
  const capY = 513;
  const listY: Record<string, number> = { 'open.3a': capY - 63, 'open.3b': capY, 'open.3c': capY + 63 };
  for (const c of OPEN.caps) {
    const cap = storyCap(c.id, cam, 960, listY[c.id] ?? capY, { cls: 'paper' });
    capKeys(film, cap, c.in, c.out, { stagger: c.id === 'open.5' ? 0.1 : 0.075, rise: 14 });
  }

  // ── the nodes ──
  const nodes: GNode[] = OPEN.nodes.map((spec) => {
    const n = graphNode(cam, spec, 'paper');
    nodeKeys(film, n, OPEN.labelsOut);
    return n;
  });
  const byId = new Map(nodes.map((n) => [n.spec.id, n]));

  // the camera: a slow push in, eased back to rest as the graph folds so the cell lands exactly
  const camScale = (t: number) => key(t, [[0, 1], [OPEN.collapse[0], 1.045, 'inOutSine'], [OPEN.collapse[1], 1, 'inOutCubic']]);
  film.on((t) => {
    cam.style.transform = `scale(${camScale(t).toFixed(5)})`;
  });

  // where a node stands at t (in the camera's space)
  const pos = (n: GNode, i: number, t: number): [number, number] => {
    const { x, y, at } = n.spec;
    // a breath of drift once it is there
    const live = clamp((t - at) / 0.6, 0, 1);
    let px = x + wob(t, 0.22, 31 + i) * 3 * live;
    let py = y + wob(t, 0.19, 71 + i) * 3 * live;
    // "Scattered.": apart, away from the words
    const sc = seg(t, OPEN.scatter[0], OPEN.scatter[0] + 0.9, ease.settle);
    const dx = x - C[0];
    const dy = y - C[1];
    const dl = Math.hypot(dx, dy) || 1;
    px += (dx / dl) * 34 * sc;
    py += (dy / dl) * 34 * sc;
    // the fold: into the title's first cell
    const u = seg(t, OPEN.collapse[0] + i * 0.012, OPEN.collapse[1], ease.inOutCubic);
    if (u > 0) {
      const k = camScale(t);
      const tx = C[0] + (FIRST_CELL[0] - C[0]) / k;
      const ty = C[1] + (FIRST_CELL[1] - C[1]) / k;
      px = lerp(px, tx, u);
      py = lerp(py, ty, u);
    }
    return [px, py];
  };

  film.on((t) => {
    const P = nodes.map((n, i) => pos(n, i, t));
    nodes.forEach((n, i) => {
      n.el.style.transform = `translate3d(${P[i][0].toFixed(2)}px, ${P[i][1].toFixed(2)}px, 0)`;
      const u = seg(t, OPEN.collapse[0] + i * 0.012, OPEN.collapse[1], ease.inOutCubic);
      n.sq.style.transform = u > 0 ? `scale(${lerp(1, 0.25, u).toFixed(3)})` : '';
    });
    // the hairlines, drawn from where the nodes stand now
    g.clearRect(0, 0, 1920, 1080);
    for (const [a, b, t0, bend] of OPEN.edges) {
      const u = seg(t, t0, t0 + OPEN.edgeDur, ease.inOutCubic);
      if (u <= 0) continue;
      const ia = nodes.indexOf(byId.get(a)!);
      const ib = nodes.indexOf(byId.get(b)!);
      const A = P[ia];
      const B = P[ib];
      const fold = seg(t, OPEN.collapse[0], OPEN.collapse[1], ease.inOutCubic);
      const q = bow(A, B, bend * (1 - fold), C);
      const head = t < t0 + OPEN.edgeDur ? 1 : 1 - seg(t, t0 + OPEN.edgeDur, t0 + OPEN.edgeDur + 0.25);
      drawEdge(g, A, q, B, u, head, INK, 0.82);
    }
  });

  grain(film, s.root, 'paper', 0.55, 3);

  // ── paper turns to ink from the cell outward, ahead of the drop ──
  const veil = makeCanvas(1920, 1080);
  veil.className = 's-veil';
  s.root.append(veil);
  const inkSrc = makeCanvas(1920, 1080);
  const ig = inkSrc.getContext('2d')!;
  ig.fillStyle = '#0c0c0e';
  ig.fillRect(0, 0, 1920, 1080);
  const layer = maskedLayer(veil, inkSrc, 6);
  layer.setOrder(dissolveOrder(layer.cols, layer.rows, { from: [FIRST_CELL[0] / 1920, FIRST_CELL[1] / 1080], seed: 23, noise: 0.3, spread: 0.32 }));
  film.span(OPEN.veil[0], OPEN.veil[1], (u) => layer.at(u), ease.inQuad);
}
