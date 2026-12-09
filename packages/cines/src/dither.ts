/**
 * Ordered dither, Devpilot's own texture (the app's mark, its backdrop and its veil are all cut from
 * the same 4x4 Bayer pattern). Everything here draws into plain canvases at CSS-pixel resolution;
 * shown with `image-rendering: pixelated`, the cells stay square on any screen.
 */
import { rng, vnoise } from './noise';
import { clamp } from './time';

export const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
] as const;

/** The Bayer threshold of cell (x, y) in (0, 1). */
export const bayer4 = (x: number, y: number) => (BAYER4[y & 3][x & 3] + 0.5) / 16;

/** 8x8 Bayer threshold, built from the 4x4 one. */
export function bayer8(x: number, y: number) {
  const a = BAYER4[y & 3][x & 3];
  const b = BAYER4[(y >> 2) & 1 ? 1 : 0][(x >> 2) & 1 ? 1 : 0];
  return (a * 4 + (b & 3) + 0.5) / 64;
}

export function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export const hexRgb = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** A source sampled once per cell: luminance (0..1) and colour. */
export interface CellGrid {
  cols: number;
  rows: number;
  cell: number;
  lum: Float32Array;
  rgb: Uint8ClampedArray;
}

/** Samples `src` (any canvas) into one value per cell of `cell` px. */
export function sampleCells(src: HTMLCanvasElement, cell: number, w = src.width, h = src.height): CellGrid {
  const cols = Math.ceil(w / cell);
  const rows = Math.ceil(h / cell);
  const small = makeCanvas(cols, rows);
  const g = small.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, cols, rows);
  const d = g.getImageData(0, 0, cols, rows).data;
  const lum = new Float32Array(cols * rows);
  const rgb = new Uint8ClampedArray(cols * rows * 3);
  for (let i = 0; i < cols * rows; i++) {
    const r = d[i * 4];
    const gg = d[i * 4 + 1];
    const b = d[i * 4 + 2];
    lum[i] = (0.2126 * r + 0.7152 * gg + 0.0722 * b) / 255;
    rgb[i * 3] = r;
    rgb[i * 3 + 1] = gg;
    rgb[i * 3 + 2] = b;
  }
  return { cols, rows, cell, lum, rgb };
}

export interface DotOptions {
  /** Dot size inside its cell, px (default cell - 1: a hairline of gap). */
  dot?: number;
  /** Ink of the dots, or 'source' for each cell's own colour. */
  ink?: string | 'source';
  /** Shapes the luminance before the threshold (x, y in cells). Return 0..1. */
  tone?: (l: number, x: number, y: number) => number;
  /** Only cells whose `keep(i)` is true are drawn (a dissolve). */
  keep?: (i: number, x: number, y: number) => boolean;
  /** 4 (coarse, the app's) or 8 (finer ramps). */
  matrix?: 4 | 8;
  /** Opacity of each dot, 0..255 (default 255). */
  alpha?: number;
}

/**
 * Draws a cell grid as dots into `img` (an ImageData of the output size). Clears it first.
 * Kept as raw pixels: tens of thousands of dots cost about a millisecond.
 */
export function drawDots(img: ImageData, grid: CellGrid, o: DotOptions = {}) {
  const { cols, rows, cell, lum, rgb } = grid;
  const W = img.width;
  const H = img.height;
  const data = img.data;
  data.fill(0);
  const dot = Math.max(1, Math.min(cell, o.dot ?? cell - 1));
  const pad = Math.floor((cell - dot) / 2);
  const ink = o.ink && o.ink !== 'source' ? hexRgb(o.ink) : null;
  const alpha = o.alpha ?? 255;
  const thr = o.matrix === 8 ? bayer8 : bayer4;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      if (o.keep && !o.keep(i, x, y)) continue;
      const l = o.tone ? o.tone(lum[i], x, y) : lum[i];
      if (l <= thr(x, y)) continue;
      const r = ink ? ink[0] : rgb[i * 3];
      const g = ink ? ink[1] : rgb[i * 3 + 1];
      const b = ink ? ink[2] : rgb[i * 3 + 2];
      const x0 = x * cell + pad;
      const y0 = y * cell + pad;
      for (let yy = y0; yy < y0 + dot && yy < H; yy++) {
        let p = (yy * W + x0) * 4;
        for (let xx = x0; xx < x0 + dot && xx < W; xx++, p += 4) {
          data[p] = r;
          data[p + 1] = g;
          data[p + 2] = b;
          data[p + 3] = alpha;
        }
      }
    }
  }
  return img;
}

/** One-shot: `src` dithered into a new canvas of the same size. */
export function ditherCanvas(src: HTMLCanvasElement, cell: number, o: DotOptions = {}) {
  const out = makeCanvas(src.width, src.height);
  const g = out.getContext('2d')!;
  const img = g.createImageData(out.width, out.height);
  g.putImageData(drawDots(img, sampleCells(src, cell), o), 0, 0);
  return out;
}

/**
 * A dissolve order for a grid: each cell's moment in 0..1. Cells go in Bayer order inside a
 * front that travels from `from` (a point in 0..1 of the grid) outward, with seeded noise so the
 * front is ragged, never a straight wipe.
 */
export function dissolveOrder(cols: number, rows: number, opts: { from?: [number, number]; noise?: number; seed?: number; spread?: number } = {}) {
  const [fx, fy] = opts.from ?? [0.5, 0.5];
  const noise = opts.noise ?? 0.25;
  const spread = opts.spread ?? 0.35;
  const seed = opts.seed ?? 7;
  const out = new Float32Array(cols * rows);
  const aspect = cols / Math.max(1, rows);
  let max = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const dx = (x / cols - fx) * aspect;
      const dy = y / rows - fy;
      const d = Math.sqrt(dx * dx + dy * dy);
      const v = d + (vnoise(x * 0.09, y * 0.09, seed) - 0.5) * noise;
      out[y * cols + x] = v;
      if (v > max) max = v;
    }
  }
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      // the front (1 - spread of the run) plus the cell's own place in the pattern
      out[i] = clamp((out[i] / max) * (1 - spread) + bayer4(x, y) * spread, 0, 1);
    }
  }
  return out;
}

export interface EdgeOptions {
  /** Cell size of the steps, px. */
  cell?: number;
  ink: string;
  /** Where the solid ink is: 'bottom' (an edge on top of a dark section) or 'top'. */
  solid?: 'top' | 'bottom';
  seed?: number;
  /** Shifts the pattern sideways (in cells), for an edge that drifts with the scroll. */
  phase?: number;
}

/**
 * The stair-stepped pixel edge where a dark section meets a light one: solid ink, then a ragged
 * band of whole cells, then a few loose ones, as if the page were cut from the dither itself.
 */
export function drawEdge(ctx: CanvasRenderingContext2D, w: number, h: number, o: EdgeOptions) {
  const cell = o.cell ?? 8;
  const cols = Math.ceil(w / cell) + 1;
  const rows = Math.ceil(h / cell);
  const seed = o.seed ?? 3;
  const phase = o.phase ?? 0;
  const r = rng(seed);
  const jitter = Array.from({ length: 64 }, () => r());
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = o.ink;
  for (let x = 0; x < cols; x++) {
    const px = x + phase;
    // the solid front: a coarse step profile (blocks of 2 to 4 cells) plus fine noise
    const coarse = vnoise(Math.floor(px / 3) * 0.7, 1.3, seed);
    const fine = vnoise(px * 0.45, 4.1, seed + 9);
    const front = rows * (0.35 + coarse * 0.35 + fine * 0.15);
    for (let y = 0; y < rows; y++) {
      // distance from the solid side, in rows
      const d = o.solid === 'top' ? y : rows - 1 - y;
      let on: boolean;
      if (d < rows - front) on = true;
      else {
        const k = (d - (rows - front)) / Math.max(1, front);
        const t = bayer4(x, y) * 0.7 + jitter[(x * 7 + y * 13) & 63] * 0.3;
        on = t > 0.35 + k * 0.9;
      }
      if (on) ctx.fillRect(x * cell - (phase % 1) * cell, y * cell, cell, cell);
    }
  }
}

/**
 * A layer drawn from `src` through a mask of cells: a cell shows once its moment in `order` is
 * below u. The mask is a canvas of one pixel per cell, scaled up without smoothing, so a frame
 * costs one small loop and two draws, whatever the size of the picture.
 */
export function maskedLayer(target: HTMLCanvasElement, src: HTMLCanvasElement, cell: number) {
  const g = target.getContext('2d')!;
  const cols = Math.ceil(target.width / cell);
  const rows = Math.ceil(target.height / cell);
  const m = makeCanvas(cols, rows);
  const mg = m.getContext('2d')!;
  const img = mg.createImageData(cols, rows);
  let order: Float32Array = dissolveOrder(cols, rows);
  let last = -1;
  return {
    cols,
    rows,
    setOrder(o: Float32Array) {
      order = o;
      last = -1;
    },
    at(u: number) {
      if (u === last) return;
      last = u;
      if (u <= 0) {
        g.clearRect(0, 0, target.width, target.height);
        return;
      }
      const d = img.data;
      for (let i = 0; i < order.length; i++) d[i * 4 + 3] = order[i] < u ? 255 : 0;
      mg.putImageData(img, 0, 0);
      g.save();
      g.imageSmoothingEnabled = false;
      g.globalCompositeOperation = 'copy';
      g.drawImage(m, 0, 0, cols * cell, rows * cell);
      g.globalCompositeOperation = 'source-in';
      g.drawImage(src, 0, 0);
      g.restore();
    },
  };
}
