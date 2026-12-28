/**
 * Painted scenes drawn in code: a sky, ridges of mountains, a sea of cloud, a sun or a moon, all from
 * a seed, so the website has its own pictures and every one can be redrawn at any size. The method
 * is the films' (claude-film's sets): flat layers with one motivated light, atmospheric perspective
 * from far to near, then grain. Painted once into a canvas, never per frame.
 */
import { rng, ridged, vnoise, fbm } from './noise';
import { clamp, lerp } from './time';
import { hexRgb, makeCanvas } from './dither';

type Stop = readonly [number, string];

export interface Range {
  /** Baseline as a fraction of the height (where the range meets the cloud or the ground). */
  base: number;
  /** Height of the tallest peaks, as a fraction of the height. */
  amp: number;
  /** Peaks across the width (higher: more, narrower peaks). */
  freq: number;
  /** Top and bottom colour of the range's body. */
  top: string;
  bottom: string;
  /** Colour of the sunlit crest (drawn soft along the ridge), or null. */
  rim?: string | null;
  /** Fraction of the amp above which snow lies, or null. */
  snow?: number | null;
  snowColor?: string;
  seed?: number;
}

export interface CloudSea {
  /** Top of the cloud sea as a fraction of the height. */
  top: number;
  /** How far down the sea runs, as a fraction of the height. */
  depth: number;
  light: string;
  shade: string;
  /** Puffs per 1000 px of width. */
  density?: number;
  /** Puff radius, as a fraction of the height. */
  size?: number;
}

export interface SceneSpec {
  seed: number;
  sky: readonly Stop[];
  /** The light: a sun or a moon, in fractions of the frame. */
  light?: { x: number; y: number; r: number; color: string; glow: string; glowR?: number; disc?: boolean };
  stars?: number;
  /** Thin high cloud: count and colour. */
  streaks?: { n: number; color: string; y?: [number, number] };
  /** Ranges from far to near; clouds sit between the range at `cloudAfter` and the next. */
  ranges: readonly Range[];
  clouds?: CloudSea & { after: number };
  /** A haze over everything below this fraction (the air in front of the far things). */
  haze?: { color: string; from: number; to: number; alpha: number };
  grain?: number;
  vignette?: number;
}

const rgba = (hex: string, a: number) => {
  const [r, g, b] = hexRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
};

export function mixHex(a: string, b: string, t: number) {
  const A = hexRgb(a);
  const B = hexRgb(b);
  const c = A.map((v, i) => Math.round(lerp(v, B[i], t)));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

let grainTile: HTMLCanvasElement | null = null;
let grainData: Uint8ClampedArray | null = null;
function grain() {
  if (grainTile) return grainTile;
  const c = makeCanvas(160, 160);
  const g = c.getContext('2d')!;
  const img = g.createImageData(160, 160);
  const r = rng('grain');
  for (let i = 0; i < 160 * 160; i++) {
    const v = r() * 255;
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return (grainTile = c);
}

function ridgeY(x: number, w: number, h: number, R: Range, seed: number) {
  const u = (x / w) * R.freq;
  const n = ridged(u + seed * 0.37, seed, 5);
  const wide = vnoise(u * 0.35, 2.5, seed + 3);
  const height = clamp(n * 0.75 + wide * 0.45 - 0.2, 0, 1);
  return h * (R.base - R.amp * height);
}

function paintRange(g: CanvasRenderingContext2D, w: number, h: number, R: Range, seed: number, light?: SceneSpec['light']) {
  const step = Math.max(1, Math.round(w / 480));
  const pts: [number, number][] = [];
  for (let x = -step; x <= w + step; x += step) pts.push([x, ridgeY(x, w, h, R, seed)]);
  const peak = Math.min(...pts.map((p) => p[1]));
  const bottom = h * Math.min(1, R.base + 0.25);
  const path = new Path2D();
  path.moveTo(pts[0][0], bottom);
  for (const [x, y] of pts) path.lineTo(x, y);
  path.lineTo(pts[pts.length - 1][0], bottom);
  path.closePath();

  const body = g.createLinearGradient(0, peak, 0, h * R.base);
  body.addColorStop(0, R.top);
  body.addColorStop(1, R.bottom);
  g.fillStyle = body;
  g.fill(path);

  g.save();
  g.clip(path);
  // faces: the slope that looks toward the light is lighter, the other darker. The light's side
  // turns over smoothly round the light's x (no seam under it), the tone is smoothed across
  // neighbouring columns, and each column starts at the highest ridge near it, so the faces read
  // as planes rather than one stripe per column.
  const lx = light ? light.x * w : w * 0.7;
  const win = 5;
  const faceLen = h * R.amp * 0.85;
  const n = pts.length;
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - win);
    const hi = Math.min(n - 1, i + win);
    const slope = (pts[hi][1] - pts[lo][1]) / Math.max(1, pts[hi][0] - pts[lo][0]); // > 0 descending to the right
    const side = clamp((lx - pts[i][0]) / (w * 0.18), -1, 1);
    raw[i] = -slope * side * 1.6;
  }
  const soft = 7;
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let k = 0;
    let top = Infinity;
    for (let j = Math.max(0, i - soft); j <= Math.min(n - 1, i + soft); j++) {
      const wgt = soft + 1 - Math.abs(j - i);
      sum += raw[j] * wgt;
      k += wgt;
      top = Math.min(top, pts[j][1]);
    }
    const facing = sum / k;
    const a = clamp(Math.abs(facing), 0, 1) * (facing < 0 ? 0.16 : 0.2);
    if (a < 0.004) continue;
    const col = facing < 0 ? '255,248,236' : '20,24,40';
    const x0 = pts[i][0];
    const gr = g.createLinearGradient(0, top, 0, top + faceLen);
    gr.addColorStop(0, `rgba(${col},${a.toFixed(3)})`);
    gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr;
    g.fillRect(x0, top, step + 0.6, faceLen);
  }
  if (R.snow != null) {
    const line = h * (R.base - R.amp * R.snow);
    const s = g.createLinearGradient(0, peak, 0, line + h * 0.02);
    s.addColorStop(0, rgba(R.snowColor ?? '#ffffff', 0.85));
    s.addColorStop(0.7, rgba(R.snowColor ?? '#ffffff', 0.35));
    s.addColorStop(1, rgba(R.snowColor ?? '#ffffff', 0));
    g.fillStyle = s;
    g.fillRect(0, peak, w, line - peak + h * 0.02);
  }
  // strata: faint diagonal streaks, a painter's dry brush
  const r = rng(seed * 13 + 5);
  g.globalAlpha = 0.07;
  for (let i = 0; i < 40; i++) {
    const x = r() * w;
    const y = peak + r() * (h * R.base - peak);
    g.strokeStyle = r() > 0.5 ? '#ffffff' : '#0b0d18';
    g.lineWidth = 1 + r() * 2;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (r() - 0.5) * 60, y + 18 + r() * 40);
    g.stroke();
  }
  g.globalAlpha = 1;
  g.restore();

  if (R.rim) {
    g.save();
    g.strokeStyle = rgba(R.rim, 0.55);
    g.lineWidth = Math.max(1.2, h * 0.003);
    g.lineJoin = 'round';
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y + 0.6) : g.moveTo(x, y + 0.6)));
    g.stroke();
    g.restore();
  }
}

interface CloudPass {
  /** Rows to draw (of 4, far to near); the others still take their random numbers. */
  rows?: readonly number[];
  /** The soft band under the puffs. */
  band?: boolean;
}

/** Draws `fn` at x, and again a width to either side where it reaches over an edge: a tile that wraps. */
function wrapped(x: number, reach: number, w: number, fn: (x: number) => void) {
  fn(x);
  if (x - reach < 0) fn(x + w);
  if (x + reach > w) fn(x - w);
}

function paintClouds(g: CanvasRenderingContext2D, w: number, h: number, C: CloudSea, seed: number, pass: CloudPass = {}) {
  const r = rng(seed * 7 + 11);
  const top = h * C.top;
  const depth = h * C.depth;
  const size = h * (C.size ?? 0.06);
  // the body of the sea: a soft band that hides the ranges' feet
  if (pass.band !== false) {
    const band = g.createLinearGradient(0, top - size * 0.4, 0, top + depth);
    band.addColorStop(0, rgba(C.light, 0));
    band.addColorStop(0.18, rgba(C.light, 0.9));
    band.addColorStop(1, C.shade);
    g.fillStyle = band;
    g.fillRect(0, top - size * 0.4, w, depth + size);
  }
  const n = Math.round(((C.density ?? 16) * w) / 1000) + 6;
  const rows = 4;
  const drawn = pass.rows ?? [0, 1, 2, 3];
  for (let row = 0; row < rows; row++) {
    const yRow = top + (row / rows) * depth * 0.6;
    const k = 1 + row * 0.55; // nearer rows: bigger puffs
    for (let i = 0; i < n; i++) {
      const x = (i / n) * w + (r() - 0.5) * (w / n) * 1.6;
      const rad = size * k * (0.6 + r() * 0.8);
      const y = yRow + (r() - 0.5) * size * 0.6 + vnoise(x * 0.004, row, seed) * size * 0.8;
      if (!drawn.includes(row)) continue;
      // shade under the puff, then its lit top; a puff over an edge comes in again at the other,
      // so the sea tiles and can drift for ever
      wrapped(x, rad * 1.3, w, (x) => {
        const sh = g.createRadialGradient(x + rad * 0.15, y + rad * 0.35, 0, x + rad * 0.15, y + rad * 0.35, rad * 1.1);
        sh.addColorStop(0, rgba(C.shade, 0.55));
        sh.addColorStop(1, rgba(C.shade, 0));
        g.fillStyle = sh;
        g.beginPath();
        g.arc(x + rad * 0.15, y + rad * 0.35, rad * 1.1, 0, Math.PI * 2);
        g.fill();
        const lit = g.createRadialGradient(x - rad * 0.2, y - rad * 0.25, rad * 0.1, x, y, rad);
        lit.addColorStop(0, rgba(C.light, 0.95));
        lit.addColorStop(0.6, rgba(C.light, 0.55));
        lit.addColorStop(1, rgba(C.light, 0));
        g.fillStyle = lit;
        g.beginPath();
        g.arc(x, y, rad, 0, Math.PI * 2);
        g.fill();
      });
    }
  }
}

function paintSky(g: CanvasRenderingContext2D, w: number, h: number, S: SceneSpec, r: () => number) {
  const sky = g.createLinearGradient(0, 0, 0, h);
  for (const [at, c] of S.sky) sky.addColorStop(at, c);
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);

  if (S.stars) {
    for (let i = 0; i < S.stars; i++) {
      const x = r() * w;
      const y = r() * r() * h * 0.6;
      const a = 0.25 + r() * 0.75;
      g.fillStyle = `rgba(255,250,235,${a})`;
      const s = r() > 0.94 ? 2 : 1;
      g.fillRect(Math.round(x), Math.round(y), s, s);
    }
  }

  if (S.light) {
    paintGlow(g, w, h, S.light);
    if (S.light.disc !== false) {
      g.fillStyle = S.light.color;
      g.beginPath();
      g.arc(S.light.x * w, S.light.y * h, S.light.r * h, 0, Math.PI * 2);
      g.fill();
    }
  }
}

function paintGlow(g: CanvasRenderingContext2D, w: number, h: number, L: NonNullable<SceneSpec['light']>) {
  const lx = L.x * w;
  const ly = L.y * h;
  const gr = (L.glowR ?? 0.6) * Math.max(w, h);
  const glow = g.createRadialGradient(lx, ly, 0, lx, ly, gr);
  glow.addColorStop(0, rgba(L.glow, 0.75));
  glow.addColorStop(0.25, rgba(L.glow, 0.28));
  glow.addColorStop(1, rgba(L.glow, 0));
  g.fillStyle = glow;
  g.fillRect(0, 0, w, h);
}

function paintStreaks(g: CanvasRenderingContext2D, w: number, h: number, S: SceneSpec, r: () => number) {
  if (!S.streaks) return;
  const [y0, y1] = S.streaks.y ?? [0.08, 0.4];
  for (let i = 0; i < S.streaks.n; i++) {
    const x0 = r() * w;
    const y = h * lerp(y0, y1, r());
    const len = w * (0.15 + r() * 0.35);
    const th = h * (0.006 + r() * 0.018);
    const a = 0.32 + r() * 0.25;
    wrapped(x0, len, w, (x) => {
      g.save();
      g.translate(x, y);
      g.scale(len / th, 1);
      const s = g.createRadialGradient(0, 0, 0, 0, 0, th);
      s.addColorStop(0, rgba(S.streaks!.color, a));
      s.addColorStop(1, rgba(S.streaks!.color, 0));
      g.fillStyle = s;
      g.beginPath();
      g.arc(0, 0, th, 0, Math.PI * 2);
      g.fill();
      g.restore();
    });
  }
}

/** The haze in front of range i: from nothing at `from` to full at `to`, and full to the bottom. */
function paintHaze(g: CanvasRenderingContext2D, w: number, h: number, S: SceneSpec) {
  if (!S.haze) return;
  const z = g.createLinearGradient(0, h * S.haze.from, 0, h);
  z.addColorStop(0, rgba(S.haze.color, 0));
  z.addColorStop(clamp((S.haze.to - S.haze.from) / (1 - S.haze.from), 0.01, 1), rgba(S.haze.color, S.haze.alpha));
  z.addColorStop(1, rgba(S.haze.color, S.haze.alpha));
  g.fillStyle = z;
  g.fillRect(0, h * S.haze.from, w, h * (1 - S.haze.from));
}

function paintVignette(g: CanvasRenderingContext2D, w: number, h: number, S: SceneSpec) {
  if (!S.vignette) return;
  const v = g.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.3, w / 2, h * 0.5, Math.max(w, h) * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, `rgba(0,0,0,${S.vignette})`);
  g.fillStyle = v;
  g.fillRect(0, 0, w, h);
}

/**
 * Grain over what is there, as an overlay of the noise tile. On a layer with clear parts (`clear`)
 * it is laid on each pixel's own colour and leaves its alpha alone, with the tile in step with the
 * whole frame (`dy`: where the layer starts), so the layers stacked read as the one picture.
 */
function paintGrain(g: CanvasRenderingContext2D, w: number, h: number, amount: number, clear = false, dy = 0) {
  if (!amount) return;
  if (!clear) {
    g.save();
    g.globalAlpha = amount;
    g.globalCompositeOperation = 'overlay';
    g.fillStyle = g.createPattern(grain(), 'repeat')!;
    g.fillRect(0, 0, w, h);
    g.restore();
    return;
  }
  const c = g.canvas as HTMLCanvasElement;
  const img = g.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const tile = (grainData ??= grain().getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, 160, 160).data);
  // overlay at `amount` for every pair (noise, value), looked up instead of worked out per pixel
  const lut = new Uint8Array(65536);
  for (let n = 0; n < 256; n++) {
    const s = n / 255;
    for (let b = 0; b < 256; b++) {
      const v = b / 255;
      const o = v < 0.5 ? 2 * v * s : 1 - 2 * (1 - v) * (1 - s);
      lut[(n << 8) | b] = Math.round((v + (o - v) * amount) * 255);
    }
  }
  const cw = c.width;
  for (let y = 0; y < c.height; y++) {
    const row = ((y + dy) % 160) * 160;
    let i = y * cw * 4;
    for (let x = 0; x < cw; x++, i += 4) {
      if (!d[i + 3]) continue;
      const n = tile[(row + (x % 160)) * 4] << 8;
      d[i] = lut[n | d[i]];
      d[i + 1] = lut[n | d[i + 1]];
      d[i + 2] = lut[n | d[i + 2]];
    }
  }
  g.putImageData(img, 0, 0);
}

/** Paints a scene into `g` at w x h. */
export function paintScene(g: CanvasRenderingContext2D, w: number, h: number, S: SceneSpec) {
  const r = rng(S.seed);
  paintSky(g, w, h, S, r);
  paintStreaks(g, w, h, S, r);
  S.ranges.forEach((R, i) => {
    paintRange(g, w, h, R, R.seed ?? S.seed + i * 101, S.light);
    if (S.clouds && S.clouds.after === i) paintClouds(g, w, h, S.clouds, S.seed + i);
    if (i < S.ranges.length - 1) paintHaze(g, w, h, S);
  });
  paintVignette(g, w, h, S);
  paintGrain(g, w, h, S.grain ?? 0);
}

export type LayerName = 'sky' | 'glow' | 'streaks' | 'far' | 'clouds' | 'near' | 'front';

/** One layer of a scene: a canvas for the band [y0, y1] of the frame (fractions of its height). */
export interface SceneLayer {
  name: LayerName;
  canvas: HTMLCanvasElement;
  y0: number;
  y1: number;
  /** Seamless across its width: it can drift sideways for ever with a copy beside it. */
  tile: boolean;
}

/**
 * The same scene as separate layers, back to front, so its parts can move: the sky with its light,
 * the light's glow alone (to breathe), high streaks of cloud, the far ranges, the far and the near
 * rows of the cloud sea, and the near ranges. Laid over each other at no offset they are the
 * picture `paintScene` paints. Soft layers that drift are painted at `soft` of the resolution.
 */
export function sceneLayers(w: number, h: number, S: SceneSpec, opts: { soft?: number } = {}): SceneLayer[] {
  return [...paintLayers(w, h, S, opts)];
}

/** `sceneLayers`, one layer at a time, waiting on `pause` between them (an idle moment, a frame). */
export async function sceneLayersSoon(w: number, h: number, S: SceneSpec, opts: { soft?: number; pause?: () => Promise<void> } = {}) {
  const out: SceneLayer[] = [];
  const pause = opts.pause ?? (() => new Promise<void>((done) => setTimeout(done, 0)));
  for (const L of paintLayers(w, h, S, opts)) {
    out.push(L);
    await pause();
  }
  return out;
}

function* paintLayers(w: number, h: number, S: SceneSpec, opts: { soft?: number }): Generator<SceneLayer> {
  const soft = opts.soft ?? 1;
  const layer = (name: LayerName, y0: number, y1: number, tile: boolean, k: number, paint: (g: CanvasRenderingContext2D, w: number, h: number, dy: number) => void, grained = false) => {
    y0 = clamp(y0, 0, 1);
    y1 = clamp(y1, y0 + 0.01, 1);
    const lw = Math.max(2, Math.round(w * k));
    const lh = Math.max(2, Math.round(h * k));
    const c = makeCanvas(lw, Math.max(2, Math.round(lh * (y1 - y0))));
    const g = c.getContext('2d', { willReadFrequently: grained })!;
    g.translate(0, -y0 * lh);
    paint(g, lw, lh, Math.round(y0 * lh));
    if (grained) paintGrain(g, lw, lh, S.grain ?? 0, true, Math.round(y0 * lh));
    return { name, canvas: c, y0, y1, tile } as SceneLayer;
  };
  const r = rng(S.seed);
  const after = S.clouds ? S.clouds.after : S.ranges.length - 1;
  const crest = (from: number, to: number) => Math.min(...S.ranges.slice(from, to).map((R) => R.base - R.amp), 1) - 0.02;

  yield layer('sky', 0, 1, false, 1, (g, w, h) => {
    paintSky(g, w, h, S, r);
    paintGrain(g, w, h, S.grain ?? 0);
  });
  if (S.light) yield layer('glow', 0, 1, false, 0.5, (g, w, h) => paintGlow(g, w, h, S.light!));
  if (S.streaks) {
    const [a, b] = S.streaks.y ?? [0.08, 0.4];
    yield layer('streaks', a - 0.03, b + 0.03, true, soft, (g, w, h) => paintStreaks(g, w, h, S, r));
  }
  const hazeFrom = S.haze ? S.haze.from : 1;
  yield layer('far', Math.min(crest(0, after + 1), after > 0 ? hazeFrom : 1), 1, false, 1, (g, w, h) => {
    for (let i = 0; i <= after; i++) {
      paintRange(g, w, h, S.ranges[i], S.ranges[i].seed ?? S.seed + i * 101, S.light);
      if (i < after) paintHaze(g, w, h, S);
    }
  }, true);
  if (S.clouds) {
    const C = S.clouds;
    const reach = (C.size ?? 0.06) * 4.2;
    const seed = S.seed + after;
    yield layer('clouds', C.top - reach, 1, true, soft, (g, w, h) => paintClouds(g, w, h, C, seed, { rows: [0, 1] }));
    yield layer('near', C.top - reach, 1, true, soft, (g, w, h) => paintClouds(g, w, h, C, seed, { rows: [2, 3], band: false }));
  }
  const last = S.ranges.length - 1;
  const frontTop = S.vignette ? 0 : Math.min(after < last ? hazeFrom : 1, crest(after + 1, S.ranges.length));
  if (after < last || S.vignette) {
    yield layer('front', frontTop, 1, false, 1, (g, w, h) => {
      if (after < last) paintHaze(g, w, h, S);
      for (let i = after + 1; i <= last; i++) {
        paintRange(g, w, h, S.ranges[i], S.ranges[i].seed ?? S.seed + i * 101, S.light);
        if (i < last) paintHaze(g, w, h, S);
      }
      paintVignette(g, w, h, S);
    }, true);
  }
}

/** Cumulus towers in grey, lit from the top left: the picture under a dithered sky. */
export function paintCumulus(g: CanvasRenderingContext2D, w: number, h: number, seed = 5, opts: { base?: number; ink?: string; light?: string } = {}) {
  const r = rng(seed);
  g.fillStyle = opts.ink ?? '#000000';
  g.fillRect(0, 0, w, h);
  const base = h * (opts.base ?? 0.55);
  const light = opts.light ?? '#ffffff';
  const towers = 7;
  for (let t = 0; t < towers; t++) {
    const cx = (t / (towers - 1)) * w + (r() - 0.5) * w * 0.12;
    const tall = h * (0.18 + r() * 0.42) * (Math.abs(t - (towers - 1) / 2) / ((towers - 1) / 2) * 0.8 + 0.45);
    const width = w * (0.12 + r() * 0.1);
    const puffs = 26;
    for (let i = 0; i < puffs; i++) {
      const u = r();
      const y = base - u * tall + (r() - 0.5) * 20;
      const spread = width * (1 - u * 0.55);
      const x = cx + (r() - 0.5) * spread;
      const rad = h * (0.05 + r() * 0.07) * (1 - u * 0.35);
      const lit = 0.35 + (1 - (y - (base - tall)) / tall) * 0.45 + fbm(x * 0.01, y * 0.01, seed) * 0.25;
      const gr = g.createRadialGradient(x - rad * 0.35, y - rad * 0.4, rad * 0.05, x, y, rad);
      gr.addColorStop(0, rgba(light, clamp(lit, 0, 1)));
      gr.addColorStop(0.65, rgba(light, clamp(lit * 0.45, 0, 1)));
      gr.addColorStop(1, rgba(light, 0));
      g.fillStyle = gr;
      g.beginPath();
      g.arc(x, y, rad, 0, Math.PI * 2);
      g.fill();
    }
  }
  // a floor of cloud
  const floor = g.createLinearGradient(0, base - h * 0.08, 0, h);
  floor.addColorStop(0, rgba(light, 0));
  floor.addColorStop(0.35, rgba(light, 0.32));
  floor.addColorStop(1, rgba(light, 0.12));
  g.fillStyle = floor;
  g.fillRect(0, base - h * 0.08, w, h);
}

/** Paints into a new canvas. */
export function sceneCanvas(w: number, h: number, S: SceneSpec) {
  const c = makeCanvas(w, h);
  paintScene(c.getContext('2d')!, c.width, c.height, S);
  return c;
}

// ── presets ──

/** Dawn above a sea of cloud: pale, warm, light enough for dark type on its upper half. */
export const DAWN: SceneSpec = {
  seed: 72,
  sky: [
    [0, '#e8edef'],
    [0.38, '#f3ece3'],
    [0.6, '#f7dcc4'],
    [0.75, '#f1c9b3'],
  ],
  light: { x: 0.72, y: 0.6, r: 0.03, color: '#fff6e6', glow: '#ffe2bf', glowR: 0.55 },
  streaks: { n: 16, color: '#ffffff', y: [0.12, 0.5] },
  ranges: [
    { base: 0.66, amp: 0.2, freq: 3.2, top: '#c9bfd0', bottom: '#e9d6cf', rim: '#fff3e4', snow: 0.75, snowColor: '#fbf6f2' },
    { base: 0.7, amp: 0.16, freq: 4.5, top: '#a7a6bd', bottom: '#dccbc7', rim: '#ffe9d2', snow: 0.8 },
    { base: 0.98, amp: 0.2, freq: 2.4, top: '#6f7891', bottom: '#9aa0b0', rim: '#ffd9b5' },
    { base: 1.06, amp: 0.2, freq: 1.6, top: '#3d4458', bottom: '#5a6274', rim: '#f6c9a0' },
  ],
  clouds: { after: 1, top: 0.7, depth: 0.3, light: '#fff7ee', shade: '#e6cfc8', density: 14, size: 0.055 },
  haze: { color: '#f6e5d8', from: 0.55, to: 0.85, alpha: 0.35 },
  grain: 0.12,
};

/** Night over the same mountains: a moon, stars, a cloud sea that holds the moonlight. */
export const NIGHT: SceneSpec = {
  seed: 31,
  sky: [
    [0, '#05070d'],
    [0.5, '#0d1424'],
    [0.8, '#1a2338'],
  ],
  stars: 420,
  light: { x: 0.24, y: 0.24, r: 0.025, color: '#f3eedf', glow: '#8ea2c9', glowR: 0.4 },
  ranges: [
    { base: 0.7, amp: 0.24, freq: 3, top: '#26304a', bottom: '#1a2236', rim: '#8ea2c9', snow: 0.78, snowColor: '#9fb0d2' },
    { base: 0.78, amp: 0.18, freq: 4.2, top: '#1b2438', bottom: '#151c2c', rim: '#6f84b0' },
    { base: 1.04, amp: 0.22, freq: 2, top: '#0c111d', bottom: '#080b13', rim: '#4b5d86' },
  ],
  clouds: { after: 1, top: 0.78, depth: 0.25, light: '#5c6f99', shade: '#141b2b', density: 12, size: 0.05 },
  haze: { color: '#0d1424', from: 0.6, to: 0.95, alpha: 0.4 },
  grain: 0.16,
  vignette: 0.45,
};

/** Small variations for cards: one palette each, same grammar. */
export const PALETTES: Record<string, SceneSpec> = {
  dawn: DAWN,
  night: NIGHT,
  dusk: {
    seed: 14,
    sky: [
      [0, '#2a2546'],
      [0.45, '#7a4f72'],
      [0.7, '#e08a6a'],
      [0.85, '#f4c08a'],
    ],
    light: { x: 0.5, y: 0.74, r: 0.05, color: '#ffe2b0', glow: '#ffb27a', glowR: 0.6 },
    streaks: { n: 10, color: '#ffc7a1', y: [0.2, 0.55] },
    ranges: [
      { base: 0.76, amp: 0.2, freq: 3.4, top: '#5d4365', bottom: '#a8667a', rim: '#ffc89a' },
      { base: 0.9, amp: 0.2, freq: 2.2, top: '#3a2c48', bottom: '#5c3f5c', rim: '#f8a982' },
      { base: 1.05, amp: 0.16, freq: 1.4, top: '#1d1828', bottom: '#2b2236', rim: '#e3906f' },
    ],
    clouds: { after: 0, top: 0.78, depth: 0.2, light: '#f6b896', shade: '#6b4664', density: 10, size: 0.05 },
    grain: 0.14,
  },
  noon: {
    seed: 58,
    sky: [
      [0, '#7fb2d8'],
      [0.55, '#bcd7e6'],
      [0.8, '#e6eef0'],
    ],
    light: { x: 0.82, y: 0.12, r: 0.03, color: '#ffffff', glow: '#ffffff', glowR: 0.45 },
    streaks: { n: 8, color: '#ffffff', y: [0.1, 0.4] },
    ranges: [
      { base: 0.72, amp: 0.26, freq: 2.8, top: '#8aa0b9', bottom: '#c3d3df', rim: '#ffffff', snow: 0.7 },
      { base: 0.88, amp: 0.2, freq: 3.6, top: '#5f7d6a', bottom: '#8fae8c', rim: '#e8f2d8' },
      { base: 1.04, amp: 0.14, freq: 2, top: '#3d5b45', bottom: '#4f7050', rim: '#c9e0a8' },
    ],
    clouds: { after: 0, top: 0.74, depth: 0.12, light: '#ffffff', shade: '#c5d6e0', density: 10, size: 0.045 },
    grain: 0.1,
  },
  mist: {
    seed: 91,
    sky: [
      [0, '#cfe0dd'],
      [0.6, '#e7efe9'],
      [0.85, '#f2f1ea'],
    ],
    light: { x: 0.3, y: 0.3, r: 0.04, color: '#fffdf4', glow: '#ffffff', glowR: 0.5, disc: false },
    ranges: [
      { base: 0.6, amp: 0.22, freq: 3, top: '#a8c0bb', bottom: '#d8e5df', rim: null },
      { base: 0.74, amp: 0.2, freq: 3.8, top: '#7e9e98', bottom: '#c2d6cf', rim: null },
      { base: 0.92, amp: 0.2, freq: 2.6, top: '#4f726b', bottom: '#8fb0a6', rim: '#e9f3ea' },
      { base: 1.06, amp: 0.16, freq: 1.8, top: '#2c4843', bottom: '#3d5f57', rim: '#cfe3d6' },
    ],
    haze: { color: '#eef3ee', from: 0.45, to: 0.95, alpha: 0.55 },
    grain: 0.1,
  },
  amber: {
    seed: 23,
    sky: [
      [0, '#f2d58f'],
      [0.5, '#f6e2b0'],
      [0.85, '#f8ecd2'],
    ],
    light: { x: 0.65, y: 0.32, r: 0.05, color: '#fffaf0', glow: '#ffe9b0', glowR: 0.6 },
    streaks: { n: 10, color: '#fff7e0', y: [0.1, 0.45] },
    ranges: [
      { base: 0.72, amp: 0.22, freq: 3, top: '#d9a96a', bottom: '#efd1a0', rim: '#fff2d2' },
      { base: 0.88, amp: 0.2, freq: 2.4, top: '#b47c48', bottom: '#d7a66e', rim: '#ffe3b0' },
      { base: 1.05, amp: 0.16, freq: 1.6, top: '#7a5233', bottom: '#93653f', rim: '#f2c27e' },
    ],
    clouds: { after: 0, top: 0.74, depth: 0.16, light: '#fff6e2', shade: '#e3bd86', density: 10, size: 0.05 },
    grain: 0.12,
  },
  indigo: {
    seed: 47,
    sky: [
      [0, '#141a3a'],
      [0.5, '#2e3a78'],
      [0.85, '#7d86c4'],
    ],
    stars: 160,
    light: { x: 0.7, y: 0.22, r: 0.022, color: '#f6f2ff', glow: '#9aa6ff', glowR: 0.4 },
    ranges: [
      { base: 0.74, amp: 0.22, freq: 3.2, top: '#36407a', bottom: '#5560a0', rim: '#b9c1ff', snow: 0.75, snowColor: '#c8cdf5' },
      { base: 0.9, amp: 0.2, freq: 2.2, top: '#1f2550', bottom: '#2c3468', rim: '#8e98e8' },
      { base: 1.05, amp: 0.14, freq: 1.5, top: '#0f1330', bottom: '#161b3e', rim: '#6a74c8' },
    ],
    clouds: { after: 0, top: 0.78, depth: 0.16, light: '#a4acec', shade: '#2a3170', density: 10, size: 0.05 },
    grain: 0.14,
  },
};

/** A palette with another seed: the same light, other mountains. */
export const variant = (name: keyof typeof PALETTES | string, seed: number): SceneSpec => {
  const base = PALETTES[name] ?? DAWN;
  return { ...base, seed, ranges: base.ranges.map((r, i) => ({ ...r, seed: seed * 31 + i * 7 })) };
};
