/**
 * The page's other clock: how far an element has travelled through the viewport. A scroll clock
 * hands `fn` a progress in 0..1, and the same `seg` / `key` grammar as a film reads it. One passive
 * listener and one frame per scroll for every clock; a clock only runs while its element is near
 * the viewport.
 */
import { clamp } from './time';

/** Where the clock starts and ends: the element's edge against the viewport's, as fractions of their heights. */
export interface ClockRange {
  /** Progress 0 when the element's top (0) or bottom (1) meets this fraction of the viewport. Default: top meets bottom (0, 1). */
  start?: [elFrac: number, viewFrac: number];
  /** Progress 1 when ... Default: bottom meets top (1, 0). */
  end?: [elFrac: number, viewFrac: number];
}

interface Clock {
  el: Element;
  fn: (p: number, info: { top: number; height: number; vh: number }) => void;
  range: Required<ClockRange>;
  near: boolean;
  last: number;
}

const clocks = new Set<Clock>();
let scheduled = false;
let io: IntersectionObserver | null = null;

function tick() {
  scheduled = false;
  const vh = window.innerHeight;
  for (const c of clocks) {
    if (!c.near) continue;
    run(c, vh);
  }
}

function run(c: Clock, vh: number) {
  const r = c.el.getBoundingClientRect();
  const [se, sv] = c.range.start;
  const [ee, ev] = c.range.end;
  // the element point's position minus the viewport point's position, in px
  const a = r.top + r.height * se - vh * sv;
  const b = r.top + r.height * ee - vh * ev;
  const p = a === b ? (a <= 0 ? 1 : 0) : clamp(a / (a - b), 0, 1);
  if (p === c.last) return;
  c.last = p;
  c.fn(p, { top: r.top, height: r.height, vh });
}

function schedule() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(tick);
}

function ensureListeners() {
  if (io) return;
  io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        for (const c of clocks) {
          if (c.el !== e.target) continue;
          const was = c.near;
          c.near = e.isIntersecting;
          // leaving: draw the end it left by, so nothing is left half way
          if (was && !c.near) run(c, window.innerHeight);
        }
      }
      schedule();
    },
    { rootMargin: '50% 0px 50% 0px' },
  );
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
}

/** Runs `fn(progress)` as `el` travels through the viewport. Returns a function that stops it. */
export function scrollClock(el: Element | null, fn: Clock['fn'], range: ClockRange = {}) {
  if (!el) return () => {};
  ensureListeners();
  const c: Clock = { el, fn, range: { start: range.start ?? [0, 1], end: range.end ?? [1, 0] }, near: false, last: -1 };
  clocks.add(c);
  io!.observe(el);
  // first frame: draw where it stands now
  requestAnimationFrame(() => run(c, window.innerHeight));
  return () => {
    clocks.delete(c);
    io?.unobserve(el);
  };
}

/** Calls `fn` once (or every time, with `once: false`) the element comes into view. */
export function inView(el: Element | null, fn: (entering: boolean) => void, opts: { once?: boolean; threshold?: number; margin?: string } = {}) {
  if (!el) return () => {};
  const once = opts.once ?? true;
  const obs = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          fn(true);
          if (once) obs.disconnect();
        } else if (!once) fn(false);
      }
    },
    { threshold: opts.threshold ?? 0.2, rootMargin: opts.margin ?? '0px' },
  );
  obs.observe(el);
  return () => obs.disconnect();
}

export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
