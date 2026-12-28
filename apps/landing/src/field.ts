/**
 * Devpilot's backdrop as a picture: coloured light pooled under the composer, then dithered into
 * cells of its own colour, as the app's dither field draws it. Painted once per palette.
 */
import { drawDots, fbm, makeCanvas, rng, sampleCells } from '@devpilot/cines';

export const FIELD_PALETTES: Record<string, [string, string, string]> = {
  ember: ['#ffb36b', '#e0526f', '#4a2470'],
  tide: ['#7fe3e0', '#3d7bf0', '#22206a'],
  moss: ['#e3f27a', '#46b37a', '#163d3a'],
  dusk: ['#ffd98a', '#ff7aa0', '#6b3fb0'],
  ink: ['#d9d7cf', '#7d7b85', '#2a2a33'],
};

export function fieldCanvas(w: number, h: number, colors: [string, string, string], opts: { cell?: number; seed?: number; ground?: string; lift?: number; reach?: number } = {}) {
  const cell = opts.cell ?? 4;
  const src = makeCanvas(w, h);
  const g = src.getContext('2d')!;
  g.fillStyle = opts.ground ?? '#000';
  g.fillRect(0, 0, w, h);
  const r = rng(opts.seed ?? 3);
  // three pools of light, the warmest nearest the bottom centre
  const pools: [number, number, number, string, number][] = [
    [0.5, 1.08, 0.75, colors[2], 0.95],
    [0.32 + r() * 0.1, 1.0, 0.5, colors[1], 0.85],
    [0.68 - r() * 0.1, 1.02, 0.45, colors[1], 0.7],
    [0.5, 1.1, 0.34, colors[0], 1],
  ];
  // a swatch lifts the pools into its square and lets them reach further, so it shows its colour
  const lift = opts.lift ?? 0;
  const reach = opts.reach ?? 1;
  for (const [x, y0, rad, c, a] of pools) {
    const y = y0 - lift;
    const gr = g.createRadialGradient(x * w, y * h, 0, x * w, y * h, rad * reach * w);
    gr.addColorStop(0, c);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = a;
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  }
  g.globalAlpha = 1;
  // drift in the light, so the dots are never a plain ramp
  const grid = sampleCells(src, cell);
  const seed = opts.seed ?? 3;
  const out = makeCanvas(w, h);
  const og = out.getContext('2d')!;
  const img = og.createImageData(w, h);
  drawDots(img, grid, {
    ink: 'source',
    dot: cell - 1,
    tone: (l, x, y) => l * 1.9 * (0.75 + fbm(x * 0.06, y * 0.09, seed) * 0.5),
  });
  // brighten the dots: each takes its cell's colour at full strength
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const m = Math.max(d[i], d[i + 1], d[i + 2], 1);
    const k = Math.min(2.4, 235 / m);
    d[i] = Math.min(255, d[i] * k);
    d[i + 1] = Math.min(255, d[i + 1] * k);
    d[i + 2] = Math.min(255, d[i + 2] * k);
  }
  og.putImageData(img, 0, 0);
  return out;
}
