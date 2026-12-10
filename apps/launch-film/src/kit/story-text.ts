/**
 * Captions in the story's voice: small, bold, sentence case, a question then short answers. Each
 * word resolves out of the ground in dither order as it rises a little, one after another; on the
 * way out the words go in place in dither order (the app's own send: words never slide away).
 */
import type { Film } from '@devpilot/cines';
import { ease, seg } from '@devpilot/cines';
import { caption } from '../stage';
import { dither } from './story-dither';
import { snap } from './kinetic';

export interface Cap {
  el: HTMLDivElement;
  words: HTMLSpanElement[];
}

export interface CapMotion {
  /** seconds between two words coming in */
  stagger?: number;
  /** px each word rises on its way in */
  rise?: number;
  /** seconds a word takes to resolve */
  resolve?: number;
  /** dither cell, px */
  cell?: number;
  /** seconds between two words going out */
  outStagger?: number;
  /** the scale a word lands from (0: no snap; default 1.22) */
  snap?: number;
  /** words that come in at a later moment: [first word index, time] */
  later?: [number, number][];
}

/** A caption placed in stage px; `cls` adds to `.scap` (`paper`, `big`, `name`, `notice`). */
export function storyCap(id: string, parent: HTMLElement, x: number, y: number, opts: { align?: 'left' | 'center'; cls?: string } = {}): Cap {
  const c = caption(id, parent, { x, y, align: opts.align ?? 'center', cls: `scap ${opts.cls ?? ''}` });
  return c;
}

/** Keys a caption's words in at `tIn` and out at `tOut` (out may be Infinity: it stays). */
export function capKeys(film: Film, cap: Cap, tIn: number, tOut: number, m: CapMotion = {}) {
  const stagger = m.stagger ?? 0.07;
  const rise = m.rise ?? 16;
  const resolve = m.resolve ?? 0.2;
  const cell = m.cell ?? 3;
  const outStagger = m.outStagger ?? 0.025;
  const n = cap.words.length;
  const starts = cap.words.map((_, i) => {
    let t = tIn + i * stagger;
    for (const [from, at] of m.later ?? []) if (i >= from) t = at + (i - from) * stagger;
    return t;
  });
  cap.words.forEach((w, i) => {
    const a = starts[i];
    const o = tOut + i * outStagger;
    let lastY = '';
    film.on((t) => {
      let u: number;
      if (t < o) u = seg(t, a, a + resolve);
      else u = 1 - seg(t, o, o + 0.16);
      dither(w, u, cell);
      const y = t < o ? rise * (1 - seg(t, a, a + 0.4, ease.outExpo)) : 0;
      // each word lands with a snap (kinetic, 10 Dec)
      const sc = t < o && m.snap !== 0 ? snap(t, a, { from: m.snap ?? 1.22, dur: 0.3 }).s : 1;
      const ys = `${y.toFixed(2)}|${sc.toFixed(4)}`;
      if (ys !== lastY) {
        lastY = ys;
        w.style.transform = y || sc !== 1 ? `translate3d(0, ${y.toFixed(2)}px, 0) scale(${sc.toFixed(4)})` : '';
      }
    });
  });
  return { starts, end: tOut + (n - 1) * outStagger + 0.16 };
}
