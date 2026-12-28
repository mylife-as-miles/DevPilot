/**
 * Time, the way the cines-engine films keep it (claude-film/autopilot/film/engine.js).
 *
 * A moment is a pure function of a clock: `seg` maps a stretch of the clock to 0..1, `key` reads
 * keyframes at any instant. Nothing here reads the wall clock, so the same code scrubs, plays live
 * and exports frame by frame.
 */

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** A cubic-bezier easing, as CSS names it (x1, y1, x2, y2). */
export function bezier(x1: number, y1: number, x2: number, y2: number) {
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const cx = 3 * x1 * t * (1 - t) ** 2 + 3 * x2 * t * t * (1 - t) + t ** 3 - x;
      const d = 3 * x1 * (1 - t) ** 2 + 6 * (x2 - x1) * t * (1 - t) + 3 * (1 - x2) * t * t;
      if (Math.abs(d) < 1e-6) break;
      t = clamp(t - cx / d, 0, 1);
    }
    return 3 * y1 * t * (1 - t) ** 2 + 3 * y2 * t * t * (1 - t) + t ** 3;
  };
}

export type Ease = (t: number) => number;

export const ease = {
  linear: (t: number) => t,
  inQuad: (t: number) => t * t,
  outQuad: (t: number) => 1 - (1 - t) * (1 - t),
  inOutQuad: (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
  inCubic: (t: number) => t ** 3,
  outCubic: (t: number) => 1 - (1 - t) ** 3,
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
  inOutSine: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
  outExpo: (t: number) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t)),
  inExpo: (t: number) => (t <= 0 ? 0 : 2 ** (10 * t - 10)),
  outBack: (t: number) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2,
  /** The films' arrival: quick, then a long soft landing. */
  settle: bezier(0.22, 1, 0.36, 1),
  /** A slow start that leans in. */
  weary: bezier(0.45, 0.05, 0.35, 1),
  /** Devpilot's own unfold (--ease-unfold in the app's tokens). */
  unfold: bezier(0.16, 1, 0.3, 1),
} satisfies Record<string, Ease>;

export type EaseName = keyof typeof ease;
export type EaseLike = EaseName | Ease;

const easeOf = (e: EaseLike | undefined): Ease | null => (e == null ? null : typeof e === 'string' ? ease[e] : e);

/** Normalised progress of t through [a, b], clamped, optionally eased. */
export function seg(t: number, a: number, b: number, e?: EaseLike) {
  const u = clamp((t - a) / (b - a || 1e-6), 0, 1);
  const f = easeOf(e);
  return f ? f(u) : u;
}

/** A value that keys can hold: numbers interpolate, arrays and objects recurse, anything else snaps at the midpoint. */
export type Keyable = number | string | boolean | null | readonly Keyable[] | { readonly [k: string]: Keyable };

export function mixv<T extends Keyable>(a: T, b: T, u: number): T {
  if (typeof a === 'number' && typeof b === 'number') return lerp(a, b, u) as T;
  if (Array.isArray(a) && Array.isArray(b)) return a.map((v, i) => (i < b.length ? mixv(v, b[i], u) : v)) as unknown as T;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const o: Record<string, Keyable> = {};
    const A = a as Record<string, Keyable>;
    const B = b as Record<string, Keyable>;
    for (const k in A) o[k] = k in B ? mixv(A[k], B[k], u) : A[k];
    for (const k in B) if (!(k in A)) o[k] = B[k];
    return o as T;
  }
  return u < 0.5 ? a : b;
}

/** One keyframe: [time, value, ease of the segment arriving at it]. */
export type Key<T extends Keyable = number> = readonly [number, T, EaseLike?];

/** Reads keyframes at t: `key(t, [[0, 0], [1, 1, 'settle']])`. The ease on a key shapes the segment arriving at it. */
export function key<T extends Keyable>(t: number, ks: readonly Key<T>[]): T {
  if (t <= ks[0][0]) return ks[0][1];
  const last = ks[ks.length - 1];
  if (t >= last[0]) return last[1];
  let i = 0;
  while (i < ks.length - 1 && t > ks[i + 1][0]) i++;
  const [t0, v0] = ks[i];
  const [t1, v1, e] = ks[i + 1];
  return mixv(v0, v1, seg(t, t0, t1, e ?? 'inOutSine'));
}

/** Characters animate on twos (12 fps); light, type and the camera on ones. */
export const twos = (t: number) => Math.floor(t * 12 + 1e-6) / 12;
export const ones = (t: number) => Math.floor(t * 24 + 1e-6) / 24;

/** A pulse that rises and falls over [a, b]: 0 outside, 1 at the middle. */
export function bump(t: number, a: number, b: number, e: EaseLike = 'inOutSine') {
  const u = seg(t, a, b);
  return easeOf(e)!(u < 0.5 ? u * 2 : (1 - u) * 2);
}

/** Staggered progress for item i of n inside [a, b], each item taking `share` of the span. */
export function stagger(t: number, a: number, b: number, i: number, n: number, share = 0.5, e?: EaseLike) {
  const span = b - a;
  const each = span * share;
  const start = n > 1 ? a + ((span - each) * i) / (n - 1) : a;
  return seg(t, start, start + each, e);
}
