/**
 * open (0–14 s), owned by scenes-story. Kinetic since 10 Dec (the author's reference reels).
 *
 * Paper and ink, and a camera that never rests. The question slams in word by word with a kick on each; the camera
 * whips across the sheet to "A new chat starts without it.", which is wiped away; then it whips into three close-ups,
 * one per thing an agent learned (the decision, the file it touched, the test that failed), each node building as
 * the camera lands; it pulls back hard and the other five snap in. "Scattered.": a shock ring blows the nodes apart,
 * trailing streaks. "Unless they are connected.": hairlines shoot between them wave by wave, each arrival a small ring,
 * the camera pushing in. Then the graph folds into one cell, the paper turns to ink from that cell, and on the drop
 * (14.0) the cell is the first of the mark.
 *
 * Everything on the sheet lives in one world the camera moves over (`world`): captions too, so a whip carries words
 * and nodes together. Times are in kit/story-plan.ts (OPEN) and the framings below.
 */
import { clamp, dissolveOrder, ease, lerp, makeCanvas, maskedLayer, seg, wob } from '@devpilot/cines';
import { el, type SceneCtx } from '../stage';
import { FIRST_CELL, OPEN } from '../kit/story-plan';
import { storyCap, type Cap } from '../kit/story-text';
import { dither } from '../kit/story-dither';
import { grain } from '../kit/story-grain';
import { bow, drawEdge, graphNode, nodeKeys, type GNode } from '../kit/story-graph';
import { inOutExpo, kick, rings, smear, snap } from '../kit/kinetic';
import '../css/story.css';

const C: [number, number] = [960, 540];
const INK = '#141414';
/** where open.2 stands in the world: a sheet's width to the right of the question */
const RIGHT: [number, number] = [3160, 540];

type Frame = { x: number; y: number; z: number };
/** a close-up of a node: the frame takes in its square, its label and the caption under it */
const near = (id: string, dx: number, dy: number, z = 2.55): Frame => {
  const n = OPEN.nodes.find((m) => m.id === id)!;
  return { x: n.x + dx, y: n.y + dy, z };
};
const WHOLE: Frame = { x: 960, y: 540, z: 1 };
const DEC = near('decision', 150, 62);
const FILE = near('file', -110, 52);
const TEST = near('test', 150, -6);

/** the camera's framings: [t, frame, how it gets there ('whip' fast in the middle, 'ease' a slow drift)] */
const [W1, W2, W3, W4, W5] = OPEN.whips;
const CAM: [number, Frame, 'whip' | 'ease'][] = [
  [0, { ...WHOLE, z: 1 }, 'ease'],
  [W1[0], { ...WHOLE, z: 1.07 }, 'ease'],
  [W1[1], { x: RIGHT[0], y: RIGHT[1], z: 1 }, 'whip'],
  [W2[0], { x: RIGHT[0] + 30, y: RIGHT[1], z: 1.06 }, 'ease'],
  [W2[1], DEC, 'whip'],
  [W3[0], { ...DEC, z: DEC.z * 1.06 }, 'ease'],
  [W3[1], FILE, 'whip'],
  [W4[0], { ...FILE, z: FILE.z * 1.06 }, 'ease'],
  [W4[1], TEST, 'whip'],
  [W5[0], { ...TEST, z: TEST.z * 1.07 }, 'ease'],
  [W5[1], { ...WHOLE, z: 0.98 }, 'whip'],
  [OPEN.scatter[0], { ...WHOLE, z: 1.03 }, 'ease'],
  [13.3, { ...WHOLE, z: 1.1 }, 'ease'],
  [OPEN.collapse[1], WHOLE, 'ease'],
];

/** the camera at t (log-scaled zoom, so a zoom keeps one pace) */
function camAt(t: number): Frame {
  if (t <= CAM[0][0]) return CAM[0][1];
  for (let i = 1; i < CAM.length; i++) {
    const [t1, b, how] = CAM[i];
    if (t > t1) continue;
    const [t0, a] = CAM[i - 1];
    const u = seg(t, t0, t1);
    const p = how === 'whip' ? inOutExpo(u) : ease.inOutSine(u);
    return { x: lerp(a.x, b.x, p), y: lerp(a.y, b.y, p), z: Math.exp(lerp(Math.log(a.z), Math.log(b.z), p)) };
  }
  return CAM[CAM.length - 1][1];
}

/** the beats the camera is kicked on: each word of the slams, the scatter, each wave of hairlines */
const KICKS = [...OPEN.words['open.1'], ...OPEN.whips.map((w) => w[1]), OPEN.scatter[0], OPEN.words['open.5'][0], ...new Set(OPEN.edges.map((e) => e[2]))];

const WORDS = OPEN.words;

/** Keys a slammed caption: each word snaps in at its time (dither in two frames, scale past 1 and back), and on the
 *  way out blows out (a touch larger, gone in dither order). `wipe`: out left to right, a word at a time. */
function slamKeys(film: SceneCtx['film'], cap: Cap, at: number[], out: number, o: { from?: number; wipe?: number; cell?: number; blow?: number } = {}) {
  const cell = o.cell ?? 4;
  cap.words.forEach((w, i) => {
    const a = at[i] ?? at[at.length - 1];
    const oo = out + i * (o.wipe ?? 0.02);
    let last = '';
    film.on((t) => {
      const sn = snap(t, a, { from: o.from ?? 1.36, dur: 0.34 });
      let u: number;
      let sc = sn.s;
      if (t < oo) u = seg(t, a, a + 0.07);
      else {
        const v = seg(t, oo, oo + 0.14);
        u = 1 - v;
        sc = 1 + (o.blow ?? 0.12) * ease.outCubic(v);
      }
      dither(w, u, cell);
      const v = sc.toFixed(4);
      if (v === last) return;
      last = v;
      w.style.transform = sc === 1 ? '' : `scale(${v})`;
    });
  });
}

/** A caption in the world, centred on (x, y) (y the middle of its block); `breakAfter` makes two lines. */
function worldCap(id: string, parent: HTMLElement, x: number, y: number, cls: string, breakAfter?: number) {
  const cap = storyCap(id, parent, x, y, { cls: `paper ${cls}` });
  if (breakAfter !== undefined) {
    const w = cap.words[breakAfter];
    w.after(document.createElement('br'));
    // drop the space that followed the broken word
    const sp = w.nextSibling?.nextSibling;
    if (sp && sp.nodeType === 3) sp.remove();
  }
  cap.el.style.textAlign = 'center';
  cap.el.style.transform = 'translate(-50%, -50%)';
  return cap;
}

export function build(s: SceneCtx) {
  const { film } = s;
  const ground = el('div', 's-paper', s.root);
  ground.style.background = 'radial-gradient(ellipse 75% 70% at 50% 46%, #f6f6f3 0%, #f1f0ec 62%, #e6e5df 100%)';

  // the world the camera moves over, seen through a lens that smears it on a whip (in screen pixels, so a close-up
  // stays crisp: a filter on the scaled world itself would raster it at 1x and scale the picture up)
  const lens = el('div', 's-cam', s.root);
  const world = el('div', 's-cam', lens);
  world.style.transformOrigin = '960px 540px';
  const edges = makeCanvas(1920, 1080);
  edges.className = 's-edges';
  world.append(edges);
  const g = edges.getContext('2d')!;

  // ── captions, placed in the world ──
  const q = worldCap('open.1', world, 960, 532, 'slam', 3);
  slamKeys(film, q, WORDS['open.1'], 2.78);
  const fresh = worldCap('open.2', world, RIGHT[0], RIGHT[1], 'big');
  slamKeys(film, fresh, WORDS['open.2'], OPEN.wipe, { wipe: 0.07 });
  const closeCaps: [string, Frame, string][] = [
    ['open.3a', DEC, 'decision'],
    ['open.3b', FILE, 'file'],
    ['open.3c', TEST, 'test'],
  ];
  for (const [id, f] of closeCaps) {
    const cap = worldCap(id, world, f.x, f.y + 96, 'near');
    const c = OPEN.caps.find((x) => x.id === id)!;
    // a close-up's words go in place (a blow-out swells them into each other as the camera pulls back)
    slamKeys(film, cap, WORDS[id], c.out, { from: 1.28, cell: 2, blow: 0 });
  }
  const sc = worldCap('open.4', world, 960, 540, 'slam');
  slamKeys(film, sc, WORDS['open.4'], 10.82, { from: 1.6, cell: 5 });
  const join = worldCap('open.5', world, 960, 540, 'big');
  slamKeys(film, join, WORDS['open.5'], 13.3, { from: 1.3 });

  // ── the nodes ──
  const nodes: GNode[] = OPEN.nodes.map((spec) => {
    const n = graphNode(world, spec, 'paper');
    nodeKeys(film, n, OPEN.labelsOut);
    return n;
  });
  const byId = new Map(nodes.map((n) => [n.spec.id, n]));
  const index = (id: string) => nodes.indexOf(byId.get(id)!);

  /** how far a node is blown out from the centre on "Scattered." (px) */
  const SCATTER = 104;
  const blown = (t: number) => ease.outExpo(seg(t, OPEN.scatter[0], OPEN.scatter[0] + 0.55));

  // where a node stands at t (world px)
  const pos = (n: GNode, i: number, t: number): [number, number] => {
    const { x, y, at } = n.spec;
    const live = clamp((t - at) / 0.6, 0, 1);
    let px = x + wob(t, 0.35, 31 + i) * 4 * live;
    let py = y + wob(t, 0.31, 71 + i) * 4 * live;
    const dx = x - C[0];
    const dy = y - C[1];
    const dl = Math.hypot(dx, dy) || 1;
    const b = blown(t);
    px += (dx / dl) * SCATTER * b;
    py += (dy / dl) * SCATTER * b;
    const u = seg(t, OPEN.collapse[0] + i * 0.012, OPEN.collapse[1], ease.inOutCubic);
    if (u > 0) {
      px = lerp(px, FIRST_CELL[0], u);
      py = lerp(py, FIRST_CELL[1], u);
    }
    return [px, py];
  };

  // when an edge's head reaches a node, the node rings (a small pulse of cells round its square)
  const arrivals = new Map<string, number[]>();
  for (const [, b, t0] of OPEN.edges) arrivals.set(b, [...(arrivals.get(b) ?? []), t0 + OPEN.edgeDur]);
  for (const [a, , t0] of OPEN.edges) arrivals.set(a, [...(arrivals.get(a) ?? []), t0 + 0.02]);

  const pulse = (x: number, y: number, u: number) => {
    // a ring of 6 px cells, opening from 14 to 64 px, thinning as it goes
    const r = lerp(14, 64, ease.outExpo(u));
    const dens = 1 - ease.inQuad(u);
    const cell = 6;
    g.fillStyle = INK;
    for (let cy = Math.floor((y - r) / cell); cy <= Math.ceil((y + r) / cell); cy++)
      for (let cx = Math.floor((x - r) / cell); cx <= Math.ceil((x + r) / cell); cx++) {
        const d = Math.hypot(cx * cell + 3 - x, cy * cell + 3 - y);
        if (d > r || d < r - 9) continue;
        if (((cx * 7 + cy * 13) & 15) / 16 < dens * 0.9) g.fillRect(cx * cell, cy * cell, cell - 1, cell - 1);
      }
  };

  const look = smear(lens);
  film.on((t) => {
    // the camera
    const f = camAt(t);
    const k = kick(t, KICKS, 7, 0.11, 3);
    // the scatter punches in a little and settles
    const punch = 1 + 0.07 * Math.exp(-Math.max(0, t - OPEN.scatter[0]) / 0.18) * (t >= OPEN.scatter[0] ? 1 : 0);
    const z = f.z * punch;
    const tx = z * (960 - f.x) + k.x;
    const ty = z * (540 - f.y) + k.y;
    world.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) rotate(${k.r.toFixed(3)}deg) scale(${z.toFixed(5)})`;
    // a smear along the way the frame moves (its speed in screen px per frame)
    const p = camAt(t - 1 / 30);
    const vx = Math.abs(z * (960 - f.x) - p.z * (960 - p.x));
    const vy = Math.abs(z * (540 - f.y) - p.z * (540 - p.y));
    // only a whip smears: a drift or a kick moves a few px a frame and stays sharp
    const sm = (v: number) => (v < 6 ? 0 : Math.min(44, (v - 6) * 0.3));
    look(sm(vx), sm(vy));

    // the nodes
    const P = nodes.map((n, i) => pos(n, i, t));
    nodes.forEach((n, i) => {
      n.el.style.transform = `translate3d(${P[i][0].toFixed(2)}px, ${P[i][1].toFixed(2)}px, 0)`;
      const u = seg(t, OPEN.collapse[0] + i * 0.012, OPEN.collapse[1], ease.inOutCubic);
      // each square snaps in as it builds
      const sn = snap(t, n.spec.at, { from: 1.9, dur: 0.4, over: 0.06 });
      const sq = u > 0 ? lerp(1, 0.25, u) : sn.s;
      n.sq.style.transform = sq === 1 ? '' : `scale(${sq.toFixed(3)})`;
    });

    g.clearRect(0, 0, 1920, 1080);
    // streaks behind the nodes as they are blown apart
    const st = seg(t, OPEN.scatter[0], OPEN.scatter[0] + 0.7);
    if (st > 0 && st < 1) {
      nodes.forEach((n, i) => {
        if (n.spec.at > t) return;
        const tail = pos(n, i, Math.max(OPEN.scatter[0], t - 0.16));
        const head = P[i];
        g.strokeStyle = INK;
        g.globalAlpha = 0.55 * (1 - st);
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(tail[0], tail[1]);
        g.lineTo(head[0], head[1]);
        g.stroke();
        g.globalAlpha = 1;
      });
    }
    // a node's ring as it builds, and when a hairline reaches it
    nodes.forEach((n, i) => {
      const times = [n.spec.at + 0.02, ...(arrivals.get(n.spec.id) ?? [])];
      for (const a of times) {
        const u = seg(t, a, a + 0.42);
        if (u > 0 && u < 1 && t < OPEN.collapse[0]) pulse(P[i][0], P[i][1], u);
      }
    });
    // the hairlines, drawn from where the nodes stand now
    for (const [a, b, t0, bend] of OPEN.edges) {
      const u = seg(t, t0, t0 + OPEN.edgeDur, ease.outCubic);
      if (u <= 0) continue;
      const A = P[index(a)];
      const B = P[index(b)];
      const fold = seg(t, OPEN.collapse[0], OPEN.collapse[1], ease.inOutCubic);
      const qq = bow(A, B, bend * (1 - fold), C);
      const head = t < t0 + OPEN.edgeDur ? 1 : 1 - seg(t, t0 + OPEN.edgeDur, t0 + OPEN.edgeDur + 0.25);
      drawEdge(g, A, qq, B, u, head, INK, 0.82);
    }
  });

  // "Scattered.": a shock ring from the centre
  rings(film, s.root, { at: OPEN.scatter[0], x: 960, y: 540, n: 3, gap: 0.06, dur: 0.75, reach: 1250, width: 40, color: INK });

  grain(film, s.root, 'paper', 0.28, 3);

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
