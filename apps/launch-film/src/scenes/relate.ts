/**
 * relate (40 to 44 s), owned by scenes-relate. Also the ground of the whole Relate part (40 to 90 s).
 *
 * The turn: on the website's paper, the graph of a project builds from one cell (the Project, then both agents and
 * what joins them); "relate.1". Then the app's window opens in the paper in the 4x4 ordered dither, the graph is
 * inside it on ink, Devpilot's own ground, and the camera pulls back into it: one graph, local, inside the app
 * ("relate.2", Relate by Neo4j named). At 43.3 the window grows to the frame and the camera pushes into the memory.
 *
 * This root stays on screen until 90 s (`pad.post`): it holds the ink ground, the dither field and the one graph
 * canvas the next five sections travel through (src/kit/relate-world.ts). Their captures and captions paint over
 * it from their own roots.
 */
import { dissolveOrder, key, makeCanvas, seg, type Key } from '@devpilot/cines';
import { FIELD_PALETTES, fieldCanvas } from '../../../landing/src/field';
import { markSvg } from '../../../landing/src/icons';
import { el, type SceneCtx } from '../stage';
import { Graph, graphFonts, stageCanvas } from '../kit/graph';
import { relateCaption } from '../kit/relate-caption';
import { relateEnd } from '../kit/relate-scene';
import type { Rect } from '../kit/relate-card';
import { occludersAt } from '../kit/relate-occlude';
import { sync } from '../kit/relate-sync';
import { buildWorld, cam, master, T } from '../kit/relate-world';
import '../css/relate.css';

const R = T.relate;
const END = T.graph.end;
/** the window as it opens in the paper, then as it grows to the frame */
const WIN: Key<Rect>[] = [
  [R.window, [240, 135, 1440, 810]],
  [R.pushIn, [228, 128, 1464, 824]],
  [R.end, [-2, -2, 1924, 1084], 'inOutCubic'],
];
const CELL = 12;

declare global {
  interface Window {
    /** the ink graph of the part, for layout checks (`collect`, `boxes`) */
    RELATE_GRAPH?: Graph;
  }
}

export async function build(s: SceneCtx) {
  s.pad.post = END - s.t1;
  await graphFonts();
  const { film } = s;

  // ── ink: the ground, the field, the graph ──
  const ink = el('div', 'rel-layer', s.root);
  ink.style.background = 'var(--ink)';
  const fieldSrc = fieldCanvas(960, 540, FIELD_PALETTES.ember, { cell: 3, seed: 23, ground: '#0c0c0e' });
  const field = makeCanvas(fieldSrc.width, fieldSrc.height);
  field.getContext('2d')!.drawImage(fieldSrc, 0, 0);
  field.className = 'rel-field';
  ink.append(field);
  const g = buildWorld(new Graph(stageCanvas(ink, 1920, 1080, 'rel-graph'), { theme: 'ink' }));
  const shade = el('div', 'rel-shade', ink);
  g.occluders = occludersAt;
  window.RELATE_GRAPH = g;

  // the field: low and calm while the graph works, a blink with each restart, the light up on the pull back
  const fieldKeys: Key[] = [[40, 0.2], [44, 0.16], [83.8, 0.16], [84.2, 0.62, 'outCubic'], [86.5, 0.42], [90, 0.36]];
  const fieldY: Key[] = [[40, 30], [44, 0, 'outCubic'], [84, 0], [85.6, -40, 'settle'], [90, -50]];
  let fieldMemo = '';
  film.on((t) => {
    const o = (key(t, fieldKeys) * (0.35 + 0.65 * master(t))).toFixed(3);
    const y = key(t, fieldY).toFixed(1);
    const v = `${o}|${y}`;
    if (v === fieldMemo) return;
    fieldMemo = v;
    field.style.opacity = o;
    field.style.transform = `translate3d(0, ${y}px, 0)`;
  });
  film.el(shade, { opacity: [[43.6, 0], [44.4, 1], [84, 1], [85.2, 0.55], [90, 0.55]] });

  film.on((t) => {
    if (t < s.t0 - s.pad.pre || t >= END) return;
    g.draw(t, cam(t));
  });

  // ── paper: the same graph on the website's paper, with the window punched into it ──
  const paper = stageCanvas(s.root, 1920, 1080, 'rel-paper');
  const pg = new Graph(paper, { theme: 'paper' });
  buildWorld(pg);
  pg.master = () => 1;
  const pc = paper.getContext('2d')!;
  const maxW = 1464;
  const maxH = 824;
  const cols = Math.ceil(maxW / CELL);
  const rows = Math.ceil(maxH / CELL);
  const order = dissolveOrder(cols, rows, { from: [0.5, 0.5], noise: 0.35, spread: 0.5, seed: 44 });
  const opening = (t: number) => seg(t, R.window, R.window + 0.36);
  // the paper arrives over the app's ink as the open's ink arrived over its paper: cells from the centre outward
  const fullCols = Math.ceil(1920 / CELL);
  const fullRows = Math.ceil(1080 / CELL);
  const fullOrder = dissolveOrder(fullCols, fullRows, { from: [0.5, 0.5], noise: 0.35, spread: 0.5, seed: 45 });
  const arriving = (t: number) => seg(t, s.t0, s.t0 + 0.32);
  film.on((t) => {
    const on = t >= s.t0 && t < R.end;
    if (paper.hidden === on) paper.hidden = !on;
    if (!on) return;
    pc.setTransform(1, 0, 0, 1, 0, 0);
    pc.globalCompositeOperation = 'source-over';
    pc.fillStyle = '#f4f4f1';
    pc.fillRect(0, 0, 1920, 1080);
    pg.paint(pc, t, cam(t));
    const a = arriving(t);
    if (a < 1) {
      pc.globalCompositeOperation = 'destination-out';
      pc.fillStyle = '#000';
      pc.beginPath();
      for (let i = 0; i < fullOrder.length; i++) {
        if (fullOrder[i] < a) continue;
        pc.rect((i % fullCols) * CELL, Math.floor(i / fullCols) * CELL, CELL, CELL);
      }
      pc.fill();
      pc.globalCompositeOperation = 'source-over';
    }
    const u = opening(t);
    if (u <= 0) return;
    const [x, y, w, h] = key(t, WIN);
    const r = key(t, [[R.pushIn, 16], [R.end, 0, 'inOutCubic']]);
    pc.globalCompositeOperation = 'destination-out';
    pc.fillStyle = '#000';
    pc.beginPath();
    if (u >= 1) {
      pc.roundRect(x, y, w, h, r);
    } else {
      // cells of the window, nearest the centre first, in the 4x4 ordered dither
      for (let i = 0; i < order.length; i++) {
        if (order[i] >= u) continue;
        const cx = x + (i % cols) * CELL;
        const cy = y + Math.floor(i / cols) * CELL;
        if (cx >= x + w || cy >= y + h) continue;
        pc.rect(cx, cy, Math.min(CELL, x + w - cx), Math.min(CELL, y + h - cy));
      }
    }
    pc.fill();
  });
  sync(R.window, 'cut', 'The app window opens in the paper in dither cells: the graph is inside it, on ink');

  // ── the window's frame on the paper: its rim and shadow, the mark and the window controls ──
  const frame = el('div', 'rel-window', s.root);
  const chrome = el('div', 'rel-chrome', frame);
  chrome.innerHTML = `<span class="brand">${markSvg('mark')}<span>Devpilot</span></span><span class="ctl">${[
    '<path d="M2 6h8"/>',
    '<rect x="2.5" y="2.5" width="7" height="7" rx="1"/>',
    '<path d="M2.5 2.5l7 7M9.5 2.5l-7 7"/>',
  ]
    .map((d) => `<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.1">${d}</svg>`)
    .join('')}</span>`;
  film.on((t) => {
    const on = t >= R.window && t < R.end + 0.05;
    if (frame.hidden === on) frame.hidden = !on;
    if (!on) return;
    const [x, y, w, h] = key(t, WIN);
    frame.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
    frame.style.width = `${w.toFixed(2)}px`;
    frame.style.height = `${h.toFixed(2)}px`;
    frame.style.borderRadius = `${key(t, [[R.pushIn, 16], [R.end, 0, 'inOutCubic']]).toFixed(2)}px`;
    // the rim and shadow come in with the last cells; the chrome lifts off as the window takes the frame
    const rim = seg(t, R.window + 0.18, R.window + 0.45) * (1 - seg(t, R.end - 0.25, R.end));
    frame.style.opacity = rim.toFixed(3);
    chrome.style.opacity = (seg(t, R.window + 0.3, R.window + 0.6) * (1 - seg(t, R.pushIn, R.pushIn + 0.35))).toFixed(3);
  });

  // ── captions: on the paper, then inside the window ──
  relateCaption(s, 'relate.1', { x: 960, y: 884, at: R.cap1, align: 'center', cls: 'big paper' });
  relateCaption(s, 'relate.2', { x: 960, y: 846, at: R.cap2, out: relateEnd(), align: 'center', cls: 'mid' });
  sync(R.pullBack, 'whoosh', 'The camera pulls back into the window');
  sync(R.pushIn, 'whoosh', 'The window takes the frame; the camera pushes into the memory');
  sync(R.end, 'cut', 'On ink, inside the graph');
}
