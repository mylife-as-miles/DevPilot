/**
 * Captions of the Relate part: a line from copy.json whose words rise in one after another and leave together,
 * held at least 0.25 s a word plus 0.6 s (a warning in the console when a line is cut shorter).
 *
 *   relateCaption(s, 'memory.1', { x: 120, y: 892, at: 44.1 });   // out defaults to the hold the words need
 */
import { caption, say, type SceneCtx } from '../stage';
import { seg } from '@devpilot/cines';
import { occlude } from './relate-occlude';
import { sync } from './relate-sync';
import { beatStarts, wordHit } from './beat';

export interface CaptionOpts {
  x: number;
  y: number;
  at: number;
  out?: number;
  align?: 'left' | 'center';
  cls?: string;
  parent?: HTMLElement;
  /** each word's start, from the line's `at` (default: stomp typography, on the grid's eighth notes) */
  starts?: (i: number, word: string) => number;
}

export const holdFor = (id: string) => 0.25 * say(id).split(' ').length + 0.6;

export function relateCaption(s: SceneCtx, id: string, o: CaptionOpts) {
  const c = caption(id, o.parent ?? s.root, { x: o.x, y: o.y, cls: `rcap ${o.cls ?? ''}`, align: o.align });
  const need = holdFor(id);
  const out = o.out ?? o.at + need + 0.2;
  if (out - o.at < need - 1e-6) console.warn(`[relate] caption ${id} holds ${(out - o.at).toFixed(2)} s, needs ${need.toFixed(2)} s`);
  const n = c.words.length;
  const grid = beatStarts(o.at, n, out - 0.8);
  c.words.forEach((w, i) => {
    const a = o.starts ? o.at + o.starts(i, w.textContent ?? '') : grid[i];
    wordHit(a);
    const b = out - 0.3 + i * 0.015;
    s.film.el(w, {
      opacity: [[a, 0], [a + 0.22, 1, 'outCubic'], [b, 1], [b + 0.22, 0, 'inCubic']],
      y: [[a, 18], [a + 0.4, 0, 'outExpo'], [b, 0], [b + 0.25, -10, 'inCubic']],
      // each word lands with a snap (kinetic, 10 Dec)
      scale: [[a, 1.22], [a + 0.3, 1, 'outBack']],
    });
  });
  s.film.el(c.el, { opacity: [[o.at - 0.01, 0], [o.at, 1], [out + 0.05 + n * 0.015, 1], [out + 0.06 + n * 0.015, 0]] });
  // the graph's labels give way to the line (an estimate of its box: Inter at the class's size)
  const cls = o.cls ?? '';
  const px = /\bhero\b/.test(cls) ? 72 : /\bbig\b/.test(cls) ? 60 : /\bmid\b/.test(cls) ? 50 : 40;
  const w = say(id).length * px * 0.52;
  const r = [o.align === 'center' ? o.x - w / 2 : o.x, o.y, w, px * 1.3] as const;
  occlude((t) => (t < o.at || t > out + 0.2 ? null : { r, a: seg(t, o.at, o.at + 0.3) * (1 - seg(t, out - 0.3, out + 0.2)) }));
  // the copy id and the end, as sync-story.json has them, so the captions file follows the picture
  sync(o.at, 'caption', id, out);
  return { ...c, at: o.at, out };
}

/**
 * The feature's name over its section's running captions, as the montage names each of its features: in with the
 * section's first line, held to its end, one step quieter than the lines. Not a caption cue (no sync entry, so the
 * captions file leaves it out); its copy id sits outside the sections' prefixes ('feature.memory').
 */
export function relateName(s: SceneCtx, id: string, o: { x: number; y: number; at: number; out: number }) {
  const c = caption(id, s.root, { x: o.x, y: o.y - 54, cls: 'rcap rname' });
  const { at, out } = o;
  c.words.forEach((w, i) => {
    const a = at + i * 0.05;
    const b = out - 0.3 + i * 0.015;
    s.film.el(w, {
      opacity: [[a, 0], [a + 0.22, 1, 'outCubic'], [b, 1], [b + 0.22, 0, 'inCubic']],
      y: [[a, 14], [a + 0.5, 0, 'settle'], [b, 0], [b + 0.25, -8, 'inCubic']],
    });
  });
  s.film.el(c.el, { opacity: [[at - 0.01, 0], [at, 1], [out + 0.1, 1], [out + 0.11, 0]] });
  const w = say(id).length * 34 * 0.52;
  const r = [o.x, o.y - 54, w, 34 * 1.3] as const;
  occlude((t) => (t < at || t > out + 0.2 ? null : { r, a: seg(t, at, at + 0.3) * (1 - seg(t, out - 0.3, out + 0.2)) }));
  return { ...c, at, out };
}
