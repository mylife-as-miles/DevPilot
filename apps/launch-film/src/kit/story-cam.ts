/**
 * A camera over a window of the app: the capture (1440 x 900 CSS px) floats in space and the camera
 * says which point of it stands where on the stage, how large, and how it leans. Moves are keyed in
 * log scale so a zoom keeps one pace; positions are written on whole pixels.
 */
import { key, type EaseLike, type Key } from '@devpilot/cines';
import type { Clip } from '../clip';

export type Rect = [number, number, number, number];

export interface Cam {
  /** the capture's point at the stage point (960 + ox, 540 + oy) */
  cx: number;
  cy: number;
  /** log of the scale */
  ls: number;
  ox: number;
  oy: number;
  /** lean, degrees */
  rx: number;
  ry: number;
}

/** A camera that frames `r` (CSS px of the capture) to `fill` of the stage, scale clamped to [min, max]. */
export function frame(r: Rect, fill = 0.8, o: { ox?: number; oy?: number; rx?: number; ry?: number; min?: number; max?: number; s?: number } = {}): Cam {
  const s = o.s ?? Math.min(o.max ?? 2.1, Math.max(o.min ?? 0.3, Math.min((1920 * fill) / r[2], (1080 * fill) / r[3])));
  return { cx: r[0] + r[2] / 2, cy: r[1] + r[3] / 2, ls: Math.log(s), ox: o.ox ?? 0, oy: o.oy ?? 0, rx: o.rx ?? 0, ry: o.ry ?? 0 };
}

/** The region a capture names, or a guess of where it stands until the capture says. */
export function regionOr(c: Clip, id: string, guess: Rect): Rect {
  return (c.info?.regions?.[id] as Rect | undefined) ?? guess;
}

export type CamKey = readonly [number, Cam, EaseLike?];

/** The window's transform at t: origin at the framed point, so lean and scale turn about it. */
export function camStyle(keys: readonly CamKey[], t: number) {
  const c = key(t, keys as unknown as Key<Record<string, number>>[]) as unknown as Cam;
  const s = Math.exp(c.ls);
  const tx = Math.round(960 + c.ox - c.cx);
  const ty = Math.round(540 + c.oy - c.cy);
  return {
    origin: `${c.cx.toFixed(1)}px ${c.cy.toFixed(1)}px`,
    transform: `translate3d(${tx}px, ${ty}px, 0) rotateX(${c.rx.toFixed(3)}deg) rotateY(${c.ry.toFixed(3)}deg) scale(${s.toFixed(4)})`,
    s,
  };
}

/** The local time of a sequence that plays `slot` seconds from `at`: as fast as it needs to fit, 1x to `max`x. */
export function seqTime(c: Clip, t: number, at: number, slot: number, opts: { from?: number; max?: number } = {}) {
  const info = c.info;
  if (!info || info.kind !== 'seq') return 0;
  const dur = (info.frames ?? 1) / (info.fps ?? 30);
  const from = opts.from ?? 0;
  const rate = Math.min(opts.max ?? 2, Math.max(1, (dur - from) / slot));
  return from + Math.max(0, t - at) * rate;
}
