/**
 * The 4x4 ordered dither as a CSS mask, for anything in the story that resolves or dissolves: a
 * word, a node, a cell of the mark, a window. Coverage u in 0..1 shows the cells whose Bayer
 * threshold is below it (sparse, checker, solid, as the app's veil and launch step), so a thing
 * comes out of the ground in dither order and goes back into it the same way. Masks are SVG tiles
 * of crisp cells, made once per level and cell size.
 */
import { BAYER4, clamp } from '@devpilot/cines';

const tiles = new Map<string, string>();

/** A mask tile (CSS url) showing the cells whose threshold is below `level` (0..16), cells of `cell` px. */
export function bayerMask(level: number, cell: number) {
  const k = `${level}:${cell}`;
  let v = tiles.get(k);
  if (v) return v;
  const s = cell * 4;
  let rects = '';
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if (BAYER4[y][x] < level) rects += `<rect x="${x * cell}" y="${y * cell}" width="${cell}" height="${cell}"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" shape-rendering="crispEdges">${rects}</svg>`;
  v = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  tiles.set(k, v);
  return v;
}

const shown = new WeakMap<Element, string>();

/**
 * Shows `el` at dither coverage u: 0 hidden, 1 whole, between a mask of whole cells. Writes only
 * when the level changes. `cell` is in the element's own (untransformed) pixels.
 */
export function dither(el: HTMLElement | SVGElement, u: number, cell = 3) {
  const level = Math.round(clamp(u, 0, 1) * 16);
  const k = `${level}:${cell}`;
  if (shown.get(el) === k) return;
  shown.set(el, k);
  const s = el.style as CSSStyleDeclaration & { webkitMaskImage: string; webkitMaskSize: string };
  if (level <= 0) {
    s.visibility = 'hidden';
    return;
  }
  s.visibility = '';
  if (level >= 16) {
    s.maskImage = s.webkitMaskImage = '';
    return;
  }
  const m = bayerMask(level, cell);
  s.maskImage = s.webkitMaskImage = m;
  s.maskSize = s.webkitMaskSize = `${cell * 4}px ${cell * 4}px`;
  s.maskRepeat = 'repeat';
}
