/**
 * Devpilot's mark, the robot (brand/README.md: a 100-unit viewBox; the master is
 * brand/devpilot-mark.svg, imported, never copied), built the way the app's launch builds its mark:
 * the master is rasterised once into a square grid of cells, one cell ignites (the left antenna's
 * ball, where the open folded), and a wake of 4x4 ordered-dither thresholds lights the rest of the
 * mark's own cells; once every cell stands, the cells give way to the crisp vector. Monochrome: the
 * cells are the mark's ivory, colour stays in the field.
 */
import type { Film } from '@devpilot/cines';
import { BAYER4, ease, seg } from '@devpilot/cines';
import MARK_SVG from '../../../../brand/devpilot-mark.svg?raw';
import { el } from '../stage';
import { dither } from './story-dither';

/** where the build begins, as a fraction of the mark's box: the left antenna's ball (26.5, 13.6) */
export const ROBOT_FIRST: [number, number] = [0.265, 0.136];

const IVORY = '#f2f1ee';

export interface Robot {
  el: HTMLDivElement;
  canvas: HTMLCanvasElement;
  vector: HTMLImageElement;
  /** the mark's cells, each with its place in the build (0 the first, 1 the last) */
  cells: { x: number; y: number; k: number }[];
  n: number;
  cell: number;
  size: number;
}

let master: Promise<HTMLImageElement> | null = null;
function loadMaster() {
  master ??= (async () => {
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(MARK_SVG)}`;
    await img.decode();
    return img;
  })();
  return master;
}

/** which cells of an n x n grid the mark covers (at least `fill` of the cell) */
async function coverage(n: number, fill = 0.42) {
  const img = await loadMaster();
  const sub = 8;
  const c = document.createElement('canvas');
  c.width = c.height = n * sub;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, n * sub, n * sub);
  const a = g.getImageData(0, 0, n * sub, n * sub).data;
  const on: [number, number][] = [];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let s = 0;
      for (let j = 0; j < sub; j++) for (let i = 0; i < sub; i++) s += a[((y * sub + j) * n * sub + x * sub + i) * 4 + 3];
      if (s / (sub * sub * 255) >= fill) on.push([x, y]);
    }
  return on;
}

/** The mark as `n` cells across of `cell` px, its top-left at 0,0 of `parent` (move it by its transform). */
export async function robotEl(parent: HTMLElement, n: number, cell: number, cls = ''): Promise<Robot> {
  const size = n * cell;
  const m = el('div', `srobot ${cls}`, parent);
  m.style.width = m.style.height = `${size}px`;
  const canvas = el('canvas', '', m);
  canvas.width = canvas.height = size;
  const vector = el('img', '', m);
  vector.src = (await loadMaster()).src;
  vector.width = vector.height = size;
  vector.alt = '';
  await vector.decode();
  const on = await coverage(n);
  // a wake from the first cell: distance first, then the cell's 4x4 threshold
  const fx = Math.min(n - 1, Math.floor(ROBOT_FIRST[0] * n));
  const fy = Math.min(n - 1, Math.floor(ROBOT_FIRST[1] * n));
  const far = Math.max(...on.map(([x, y]) => Math.hypot(x - fx, y - fy)));
  const cells = on.map(([x, y]) => ({
    x,
    y,
    k: x === fx && y === fy ? 0 : Math.min(1, 0.04 + 0.56 * (Math.hypot(x - fx, y - fy) / far) + 0.4 * ((BAYER4[y & 3][x & 3] + 0.5) / 16)),
  }));
  return { el: m, canvas, vector, cells, n, cell, size };
}

/**
 * Lights the cells from `t0` over `dur`, each with a short give (drawn a hair large, then home);
 * once all stand, the cells give way to the vector over `resolve`. `out` (optional) dissolves the
 * whole mark from that moment. Returns the moment the vector stands.
 */
export function buildRobot(film: Film, r: Robot, t0: number, dur: number, opts: { resolve?: number; out?: number } = {}) {
  const resolve = opts.resolve ?? 0.24;
  const out = opts.out ?? Infinity;
  const crisp = t0 + dur + 0.1;
  const g = r.canvas.getContext('2d')!;
  let drawn = '';
  film.on((t) => {
    // the cells, drawn only when what stands changes
    const lit = r.cells.filter((c) => t >= t0 + c.k * dur);
    const popping = lit.filter((c) => t < t0 + c.k * dur + 0.12);
    const sig = `${lit.length}|${popping.map((c) => ((t - t0 - c.k * dur) / 0.12).toFixed(2)).join(',')}`;
    if (sig !== drawn) {
      drawn = sig;
      g.clearRect(0, 0, r.size, r.size);
      g.fillStyle = IVORY;
      const gap = r.cell >= 5 ? 1 : 0;
      for (const c of lit) {
        const p = 1 - seg(t, t0 + c.k * dur, t0 + c.k * dur + 0.12, ease.outQuad);
        const grow = (r.cell * 0.3 * p) / 2;
        g.fillRect(c.x * r.cell - grow, c.y * r.cell - grow, r.cell - gap + grow * 2, r.cell - gap + grow * 2);
      }
    }
    const v = seg(t, crisp, crisp + resolve, ease.inOutQuad);
    r.canvas.style.opacity = (1 - v).toFixed(3);
    r.vector.style.opacity = v.toFixed(3);
    dither(r.el, t < out ? 1 : 1 - seg(t, out, out + 0.3), Math.max(2, Math.round(r.cell / 2)));
  });
  return crisp + resolve;
}
