/**
 * The film's kinetic grammar, learnt from how the author's reference reels move (their motion was measured and
 * watched; nothing of theirs is used): the picture never rests for long, a word lands on the beat with a snap, the
 * camera punches in and whips between framings, a white frame or a ring marks a change of world, things burst out
 * of the point that was pressed, and lines shoot out and branch.
 *
 * Everything here is a pure function of t (and of fixed seeds): a scene asks for a value at t and writes it.
 * Colour stays out: white, ink and ivory only; the field and the agent marks keep the colour.
 */
import type { Film } from '@devpilot/cines';
import { bayer4, clamp, ease, lerp, makeCanvas, seg, wob } from '@devpilot/cines';
import { el } from '../stage';

/** fast in the middle, still at both ends (the whip's curve) */
export const inOutExpo = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u < 0.5 ? 2 ** (20 * u - 10) / 2 : (2 - 2 ** (-20 * u + 10)) / 2);

/** a word or thing snapping in at `at`: scale from `from` past 1 and back (about `dur`), seen within two frames */
export function snap(t: number, at: number, o: { from?: number; dur?: number; over?: number } = {}) {
  const from = o.from ?? 1.32;
  const dur = o.dur ?? 0.32;
  if (t < at) return { s: from, o: 0, u: 0 };
  const u = clamp((t - at) / dur, 0, 1);
  // a fast fall to just under 1 and a soft settle: outExpo to (1 - over), then back to 1
  const over = o.over ?? 0.035;
  const a = ease.outExpo(clamp(u / 0.55, 0, 1));
  const b = ease.inOutSine(clamp((u - 0.55) / 0.45, 0, 1));
  const s = u < 0.55 ? lerp(from, 1 - over, a) : lerp(1 - over, 1, b);
  return { s, o: clamp((t - at) / 0.066, 0, 1), u };
}

/** the camera's kick: a short decaying shove at each time in `at` (px, and degrees), the sum of all */
export function kick(t: number, at: readonly number[], amp = 9, decay = 0.16, seed = 1) {
  let x = 0;
  let y = 0;
  let r = 0;
  at.forEach((a, i) => {
    const d = t - a;
    if (d < 0 || d > decay * 6) return;
    const env = Math.exp(-d / decay);
    const w = Math.sin(d * 2 * Math.PI * 7.5);
    const ang = (wob(i * 0.37, 1, seed) * Math.PI) / 1.2;
    x += Math.cos(ang) * amp * env * w;
    y += Math.sin(ang) * amp * env * w;
    r += wob(i * 0.53, 1, seed + 7) * 0.35 * env * w;
  });
  return { x, y, r };
}

/** a whip between two framings, a..b: progress (fast in the middle) and how hard it moves (0..1, for a smear) */
export function whip(t: number, a: number, b: number) {
  const u = seg(t, a, b);
  const p = inOutExpo(u);
  const speed = u <= 0 || u >= 1 ? 0 : Math.sin(Math.PI * u) ** 3;
  return { p, speed };
}

/**
 * A directional smear for whips: an SVG blur along x and/or y on one element. Returns a setter; at 0 the filter
 * is off, so a frame at rest is exactly the element.
 */
let smears = 0;
export function smear(target: HTMLElement) {
  const id = `ksmear${smears++}`;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.position = 'absolute';
  svg.innerHTML = `<filter id="${id}" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="0 0"/></filter>`;
  document.body.append(svg);
  const blur = svg.querySelector('feGaussianBlur')!;
  let last = '';
  return (sx: number, sy = 0) => {
    const v = `${sx.toFixed(1)} ${sy.toFixed(1)}`;
    if (v === last) return;
    last = v;
    if (sx < 0.3 && sy < 0.3) {
      target.style.filter = '';
      return;
    }
    blur.setAttribute('stdDeviation', v);
    target.style.filter = `url(#${id})`;
  };
}

/** A white frame: full at `at`, gone over `dur` (a change of world). `peak` < 1 for a softer one. */
export function flash(film: Film, parent: HTMLElement, at: readonly number[], o: { dur?: number; peak?: number; color?: string; rise?: number } = {}) {
  const f = el('div', 'k-flash', parent);
  f.style.background = o.color ?? '#f6f6f3';
  const dur = o.dur ?? 0.2;
  const rise = o.rise ?? 0;
  film.on((t) => {
    let v = 0;
    for (const a of at) {
      if (t >= a && t < a + dur) v = Math.max(v, (o.peak ?? 1) * (1 - ease.outCubic((t - a) / dur)));
      else if (rise > 0 && t >= a - rise && t < a) v = Math.max(v, (o.peak ?? 1) * ease.inQuad((t - (a - rise)) / rise));
    }
    f.style.opacity = v.toFixed(3);
  });
  return f;
}

/**
 * Rings: concentric bands that open from a point (the "connected" moment of a reel, made of the app's own 4x4
 * dither). Each ring is a band of cells whose radius runs out on outExpo; drawn into one canvas per frame.
 */
export function rings(film: Film, parent: HTMLElement, o: { at: number; x: number; y: number; n?: number; gap?: number; dur?: number; reach?: number; width?: number; color?: string; cell?: number }) {
  const cv = makeCanvas(1920, 1080);
  cv.className = 'k-rings';
  parent.append(cv);
  const g = cv.getContext('2d')!;
  const n = o.n ?? 4;
  const gap = o.gap ?? 0.07;
  const dur = o.dur ?? 0.9;
  const reach = o.reach ?? 1300;
  const width = o.width ?? 46;
  const cell = o.cell ?? 6;
  const col = o.color ?? '#f2f1ee';
  let drawn = false;
  film.on((t) => {
    const live = t >= o.at && t < o.at + dur + gap * n;
    if (!live) {
      if (drawn) g.clearRect(0, 0, 1920, 1080);
      drawn = false;
      return;
    }
    drawn = true;
    g.clearRect(0, 0, 1920, 1080);
    g.fillStyle = col;
    for (let i = 0; i < n; i++) {
      const u = seg(t, o.at + i * gap, o.at + i * gap + dur);
      if (u <= 0 || u >= 1) continue;
      const r = reach * ease.outExpo(u);
      const w = width * (1 - u * 0.6);
      const dens = 1 - ease.inQuad(u);
      const r0 = Math.max(0, r - w);
      const x0 = Math.max(0, Math.floor((o.x - r) / cell));
      const x1 = Math.min(1920 / cell, Math.ceil((o.x + r) / cell));
      const y0 = Math.max(0, Math.floor((o.y - r) / cell));
      const y1 = Math.min(1080 / cell, Math.ceil((o.y + r) / cell));
      for (let cy = y0; cy < y1; cy++)
        for (let cx = x0; cx < x1; cx++) {
          const px = cx * cell + cell / 2 - o.x;
          const py = cy * cell + cell / 2 - o.y;
          const d = Math.hypot(px, py);
          if (d < r0 || d > r) continue;
          // denser at the band's leading edge
          const edge = 1 - (r - d) / w;
          if (bayer4(cx, cy) < dens * (0.35 + 0.65 * edge)) g.fillRect(cx * cell, cy * cell, cell - 1, cell - 1);
        }
    }
  });
  return cv;
}

/** An iris: the element is seen inside a circle that opens from (x, y) between a and b (and closes again if given). */
export function iris(film: Film, target: HTMLElement, o: { x: number; y: number; open: [number, number]; close?: [number, number]; to?: number }) {
  const to = o.to ?? 2300;
  let last = '';
  film.on((t) => {
    let r: number;
    if (t < o.open[0]) r = 0;
    else if (!o.close || t < o.close[0]) r = to * inOutExpo(seg(t, o.open[0], o.open[1]));
    else r = to * (1 - inOutExpo(seg(t, o.close[0], o.close[1])));
    const v = r >= to - 1 ? 'none' : `circle(${r.toFixed(1)}px at ${o.x}px ${o.y}px)`;
    if (v === last) return;
    last = v;
    target.style.clipPath = v;
  });
}

/** where a thing thrown out of (ox, oy) toward (x, y) stands at u (0..1): fast out, a small overshoot, settled */
export function burst(u: number, ox: number, oy: number, x: number, y: number) {
  const p = ease.outBack(clamp(u, 0, 1));
  return [lerp(ox, x, p), lerp(oy, y, p)] as [number, number];
}

/** a time on the 120 BPM grid: bar b (2 s), beat k (0.5 s), sixteenth s (0.125 s) */
export const grid = (b: number, k = 0, s = 0) => b * 2 + k * 0.5 + s * 0.125;
