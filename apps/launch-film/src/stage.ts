/**
 * What every scene shares: the stage, its sections on the one clock, the copy, captions.
 *
 * A scene module exports `build(s: SceneCtx)`. It adds parts to `s.film` (cines `Film`), keyed in GLOBAL seconds;
 * `s.t0` / `s.t1` are its section's times from timeline.json, and `s.local(t)` gives seconds into the section. Its
 * DOM goes into `s.root`, which main.ts shows only while t is within [t0 - pre, t1 + post] (a scene that overlaps a
 * neighbour for a transition sets `pre` / `post`). Build everything once; per frame only write styles.
 *
 * Determinism: no Math.random, no Date, no CSS transitions or animations, no requestAnimationFrame of your own.
 * Every picture is a pure function of t (seeded noise from @devpilot/cines).
 */
import type { Film } from '@devpilot/cines';
import copy from './copy.json';
import timeline from './timeline.json';

export const W = timeline.width;
export const H = timeline.height;
export const BPM = timeline.bpm;
/** seconds of bar n (bars count from 0 at t = 0; 2 s each at 120 BPM) */
export const bar = (n: number) => (n * 240) / BPM;
/** seconds of beat n */
export const beat = (n: number) => (n * 60) / BPM;

export type Section = (typeof timeline.sections)[number];
export const sections: Section[] = timeline.sections;
export const section = (id: string) => {
  const s = sections.find((x) => x.id === id);
  if (!s) throw new Error(`no section ${id}`);
  return s;
};

const lines = copy.lines as Record<string, { text: string }>;
/** The words of a line by id (copy.json). A missing id shows as its id, so it is seen. */
export const say = (id: string) => lines[id]?.text ?? `[${id}]`;

export interface SceneCtx {
  film: Film;
  root: HTMLElement;
  id: string;
  t0: number;
  t1: number;
  local: (t: number) => number;
  /** how long before t0 / after t1 the section stays on screen (set by the scene during build) */
  pad: { pre: number; post: number };
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', parent?: HTMLElement, html = '') {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  parent?.append(e);
  return e;
}

/**
 * A caption: the words of a line, each in its own span so a scene can key them (rise, dissolve, scatter).
 * Placed by its left edge and baseline-ish top in stage pixels; `align: 'center'` centres it on x.
 */
export function caption(id: string, parent: HTMLElement, opts: { x: number; y: number; cls?: string; align?: 'left' | 'center' } = { x: 0, y: 0 }) {
  const c = el('div', `cap ${opts.cls ?? ''}`, parent);
  const words = say(id).split(' ');
  c.append(
    ...words.flatMap((w, i) => {
      const s = document.createElement('span');
      s.className = 'w';
      s.textContent = w;
      return i < words.length - 1 ? [s, document.createTextNode(' ')] : [s];
    }),
  );
  c.style.left = `${opts.x}px`;
  c.style.top = `${opts.y}px`;
  if (opts.align === 'center') c.style.transform = 'translateX(-50%)';
  return { el: c, words: [...c.querySelectorAll<HTMLSpanElement>('.w')] };
}
