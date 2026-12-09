/**
 * The real app, proving it: a capture in a calm floating window over the graph, as a pure function of t.
 *
 *   const c = card(s, { name: 'relate-memory', at: 47.5, out: 49.6,
 *     box: [[47.5, [900, 150, 960, 600]]],                       // the window on the stage, px
 *     view: [[47.5, 'full'], [48.2, 'row-decision', 'settle']] }); // what of the capture it shows: a region or a rect
 *   overlay: drawLink(ctx, nodeAt('m1', t), c.regionOnStage('row-decision', t), u, 'ink');
 *
 * A window comes in and goes out through the app's own veil (cells of the ground in the 4x4 ordered dither, a
 * ragged front from one side); `cut: true` makes it a hard cut on the beat instead. A view is a region of the
 * capture's manifest (or [x, y, w, h] in its CSS px); the window shows all of it, centred, the rest of the capture
 * round it, never past the capture's edges. A sequence plays on the film's clock from `at` (`play.from`, `play.speed`).
 */
import { clamp, dissolveOrder, key, seg, type EaseLike, type Key } from '@devpilot/cines';
import { clip, type Clip } from '../clip';
import type { SceneCtx } from '../stage';
import { drawTrace, graphCurve, PALETTES, type Theme } from './graph';
import { occlude } from './relate-occlude';

export type Rect = [number, number, number, number];
export type ViewKey = readonly [number, string | Rect, EaseLike?];

export interface CardSpec {
  name: string;
  at: number;
  out: number;
  box: readonly Key<Rect>[];
  view?: readonly ViewKey[];
  /** corner radius keys (14, the app's window); 0 for a full-frame cut-in */
  radius?: readonly Key[];
  /** hard cuts instead of the veil */
  cut?: boolean | 'in' | 'out';
  /** where the veil's front starts, 0..1 of the window ([0, 0.5]: from the left) */
  from?: [number, number];
  play?: { from?: number; speed?: number };
  /** the ground the veil is cut from */
  ground?: string;
  /** a slight turn in space, degrees about y */
  tilt?: readonly Key[];
  /** the edge fades in window px: top, bottom, left, right */
  fade?: [number, number, number, number];
}

export interface Card {
  el: HTMLDivElement;
  clip: Clip;
  spec: CardSpec;
  /** a capture rect (or region id) on the stage at t: [x, y, w, h] */
  regionOnStage(r: string | Rect, t: number): Rect;
  /** 0..1, how far the window is in at t (0 hidden, 1 whole) */
  shown(t: number): number;
}

const CELL = 10;

export function card(s: SceneCtx, spec: CardSpec, parent: HTMLElement = s.root): Card {
  const c = clip(spec.name);
  const cw = c.info?.w ?? 1440;
  const ch = c.info?.h ?? 900;
  const rect = (r: string | Rect): Rect => (typeof r === 'string' ? (r === 'full' ? [0, 0, cw, ch] : c.region(r)) : r);
  const viewKeys: Key<Rect>[] = (spec.view ?? [[spec.at, 'full']]).map(([t, r, e]) => (e ? [t, rect(r), e] : [t, rect(r)]) as Key<Rect>);

  const el = document.createElement('div');
  el.className = 'rcard';
  const shade = document.createElement('div');
  shade.className = 'rcard-shade';
  const win = document.createElement('div');
  win.className = 'rcard-win';
  c.el.style.transformOrigin = '0 0';
  c.el.style.left = '0';
  c.el.style.top = '0';
  win.append(c.el);
  // where the window shows less than the capture, its edges fade into the panel's ground, so a push-in reads as
  // a camera's framing and no row stands cut at the window's edge
  // top, bottom, left, right: the left is narrow, as the panel's words start 25 px into the rail; a view that
  // starts on the rail's own ground (x 905) keeps it over empty ground
  const FADE = spec.fade ?? [44, 44, 12, 32];
  const ground = spec.ground ?? '#0c0c0e';
  const fades = (['top', 'bottom', 'left', 'right'] as const).map((side, i) => {
    const f = document.createElement('div');
    f.className = 'rcard-fade';
    const vertical = side === 'top' || side === 'bottom';
    Object.assign(f.style, { position: 'absolute', pointerEvents: 'none', [side]: '0', [vertical ? 'left' : 'top']: '0', [vertical ? 'width' : 'height']: '100%', [vertical ? 'height' : 'width']: `${FADE[i]}px`, background: `linear-gradient(to ${{ top: 'bottom', bottom: 'top', left: 'right', right: 'left' }[side]}, ${ground}, ${ground}00)`, opacity: '0' });
    win.append(f);
    return f;
  });
  const veil = document.createElement('canvas');
  veil.className = 'rcard-veil';
  // the veil at the largest size the window takes
  const maxW = Math.max(...spec.box.map((k) => k[1][2]));
  const maxH = Math.max(...spec.box.map((k) => k[1][3]));
  veil.width = Math.ceil(maxW);
  veil.height = Math.ceil(maxH);
  const vg = veil.getContext('2d')!;
  const cols = Math.ceil(veil.width / CELL);
  const rows = Math.ceil(veil.height / CELL);
  const order = dissolveOrder(cols, rows, { from: spec.from ?? [0, 0.5], noise: 0.3, spread: 0.4, seed: spec.name.length * 7 + 3 });
  el.append(shade, win, veil);
  parent.append(el);

  const cutIn = spec.cut === true || spec.cut === 'in';
  const cutOut = spec.cut === true || spec.cut === 'out';
  const shown = (t: number) => {
    if (t < spec.at || t >= spec.out) return 0;
    const a = cutIn ? 1 : seg(t, spec.at, spec.at + 0.34);
    const b = cutOut ? 1 : 1 - seg(t, spec.out - 0.3, spec.out);
    return Math.min(a, b);
  };

  // the graph's labels give way under the window (graph.ts `occluders`)
  occlude((t) => {
    const u = shown(t);
    return u > 0 ? { r: key(t, spec.box), a: u } : null;
  });

  /** the capture's placement in the window at t: scale and offset (capture px to window px) */
  const place = (t: number) => {
    const [, , bw, bh] = key(t, spec.box);
    const [vx, vy, vw, vh] = key(t, viewKeys);
    const k = Math.min(bw / vw, bh / vh);
    // the window's span in capture px, centred on the view, kept inside the capture where it can be
    const sw = bw / k;
    const sh = bh / k;
    let cx = vx + vw / 2 - sw / 2;
    let cy = vy + vh / 2 - sh / 2;
    cx = sw >= cw ? (cw - sw) / 2 : clamp(cx, 0, cw - sw);
    cy = sh >= ch ? (ch - sh) / 2 : clamp(cy, 0, ch - sh);
    return { k, cx, cy };
  };

  let lastVeil = -1;
  let lastSize = '';
  s.film.on((t) => {
    const u = shown(t);
    if (u <= 0) {
      if (el.style.display !== 'none') el.style.display = 'none';
      return;
    }
    if (el.style.display === 'none') el.style.display = '';
    const [bx, by, bw, bh] = key(t, spec.box);
    const tilt = spec.tilt ? key(t, spec.tilt) : 0;
    el.style.transform = `translate3d(${bx.toFixed(2)}px, ${by.toFixed(2)}px, 0)${tilt ? ` perspective(2400px) rotateY(${tilt.toFixed(3)}deg)` : ''}`;
    const size = `${bw.toFixed(1)}x${bh.toFixed(1)}`;
    if (size !== lastSize) {
      lastSize = size;
      el.style.width = `${bw}px`;
      el.style.height = `${bh}px`;
    }
    const r = spec.radius ? key(t, spec.radius) : 14;
    win.style.borderRadius = `${r}px`;
    shade.style.borderRadius = `${r}px`;
    shade.style.opacity = String(Math.round(u * 1000) / 1000);
    const { k, cx, cy } = place(t);
    c.el.style.transform = `translate3d(${(-cx * k).toFixed(2)}px, ${(-cy * k).toFixed(2)}px, 0) scale(${k.toFixed(5)})`;
    // each edge fades by how much of the capture lies beyond it (none where the window meets the capture's edge)
    const beyond = [cy * k, (ch - cy - bh / k) * k, cx * k, (cw - cx - bw / k) * k];
    fades.forEach((f, i) => {
      const o = (Math.round(clamp(beyond[i] / FADE[i], 0, 1) * 100) / 100).toString();
      if (f.style.opacity !== o) f.style.opacity = o;
    });
    c.at(Math.max(0, (t - spec.at) * (spec.play?.speed ?? 1) + (spec.play?.from ?? 0)));
    // the veil: cells of the ground that clear in a ragged dither front (only while it moves)
    const vu = u >= 1 ? 1 : u;
    if (vu !== lastVeil) {
      lastVeil = vu;
      vg.clearRect(0, 0, veil.width, veil.height);
      if (vu < 1) {
        vg.fillStyle = spec.ground ?? '#0c0c0e';
        vg.beginPath();
        for (let i = 0; i < order.length; i++) {
          if (order[i] < vu) continue;
          const x = (i % cols) * CELL;
          const y = Math.floor(i / cols) * CELL;
          vg.rect(x, y, CELL, CELL);
        }
        vg.fill();
      }
    }
    veil.style.clipPath = `inset(0 ${Math.max(0, veil.width - bw).toFixed(1)}px ${Math.max(0, veil.height - bh).toFixed(1)}px 0 round ${r}px)`;
  });

  return {
    el,
    clip: c,
    spec,
    shown,
    regionOnStage(reg, t) {
      const [vx, vy, vw, vh] = rect(reg);
      const [bx, by] = key(t, spec.box);
      const { k, cx, cy } = place(t);
      return [bx + (vx - cx) * k, by + (vy - cy) * k, vw * k, vh * k];
    },
  };
}

/**
 * A link from a point on the graph into a rectangle of a capture: a hairline drawn by a bright head from the node
 * to the near side of the rectangle, and four corner ticks of cells that close round the rectangle as it arrives.
 * `u` runs 0..1 over the draw; `fade` takes it away.
 */
export function drawLink(g: CanvasRenderingContext2D, from: readonly [number, number], to: Rect, u: number, theme: Theme = 'ink', fade = 1) {
  if (u <= 0 || fade <= 0) return;
  const P = PALETTES[theme];
  const [x, y, w, h] = to;
  // the target: the middle of the side that faces the node
  const tx = from[0] < x ? x - 6 : from[0] > x + w ? x + w + 6 : x + w / 2;
  const ty = from[0] < x || from[0] > x + w ? y + h / 2 : from[1] < y ? y - 6 : y + h + 6;
  const p = graphCurve(from, [tx, ty], 0.1, 20, 0);
  g.save();
  g.lineCap = 'round';
  if (p) {
    const k = clamp(u / 0.7, 0, 1);
    const head = k * p.total;
    g.strokeStyle = `rgba(${P.line.join(',')},${0.55 * fade})`;
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(p.pts[0], p.pts[1]);
    for (let i = 1; i < p.len.length && p.len[i] <= head; i++) g.lineTo(p.pts[i * 2], p.pts[i * 2 + 1]);
    g.stroke();
    if (k < 1 || u < 0.85) drawTrace(g, p, u < 0.7 ? head : p.total + (u - 0.7) * p.total * 4, { hot: P.hot }, fade);
  }
  // corner ticks: two cells each way from every corner, closing in as the head arrives
  const c = seg(u, 0.55, 1, 'outCubic');
  if (c > 0) {
    const pad = 6 + (1 - c) * 18;
    const L = 14;
    g.fillStyle = `rgba(${P.hot.join(',')},${0.9 * c * fade})`;
    const corners: [number, number, number, number][] = [
      [x - pad, y - pad, 1, 1],
      [x + w + pad, y - pad, -1, 1],
      [x - pad, y + h + pad, 1, -1],
      [x + w + pad, y + h + pad, -1, -1],
    ];
    for (const [cx, cy, sx, sy] of corners) {
      g.fillRect(Math.round(cx) - (sx < 0 ? 2 : 0), Math.round(cy) - (sy < 0 ? 2 : 0), sx * L, sy * 2);
      g.fillRect(Math.round(cx) - (sx < 0 ? 2 : 0), Math.round(cy) - (sy < 0 ? 2 : 0), sx * 2, sy * L);
    }
  }
  g.restore();
}
