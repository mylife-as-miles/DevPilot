/**
 * Determinism, from the cines-engine kit (claude-film/one-too-many/kit/otm.js): never Math.random,
 * never Date. Every variation comes from a seed, so a frame drawn twice is the same frame.
 */

export function hashStr(s: string | number) {
  let h = 2166136261 >>> 0;
  const str = String(s);
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seeded generator: numbers and strings both make seeds. */
export function rng(seed: number | string) {
  return mulberry32(typeof seed === 'number' ? seed : hashStr(seed));
}

/** Smooth value noise in [0, 1]. */
export function vnoise(x: number, y: number, seed = 0) {
  seed |= 0;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const h = (i: number, j: number) => {
    let n = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(seed, 2246822519)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const s = (t: number) => t * t * (3 - 2 * t);
  const u = s(xf);
  const v = s(yf);
  const a = h(xi, yi);
  const b = h(xi + 1, yi);
  const c = h(xi, yi + 1);
  const d = h(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Fractal noise in [0, 1]. */
export function fbm(x: number, y: number, seed = 0, oct = 4) {
  let s = 0;
  let a = 0.5;
  let f = 1;
  let n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * vnoise(x * f, y * f, (seed | 0) + i * 17);
    n += a;
    a *= 0.5;
    f *= 2;
  }
  return s / n;
}

/** Ridged noise in [0, 1]: sharp crests, the shape of mountains. */
export function ridged(x: number, seed = 0, oct = 5) {
  let s = 0;
  let a = 0.5;
  let f = 1;
  let n = 0;
  for (let i = 0; i < oct; i++) {
    const v = 1 - Math.abs(vnoise(x * f, 0.5, (seed | 0) + i * 31) * 2 - 1);
    s += a * v * v;
    n += a;
    a *= 0.5;
    f *= 2.1;
  }
  return s / n;
}

/** Seeded smooth drift in [-1, 1] for breath and handheld (FILM.wob). */
export const wob = (t: number, hz: number, seed = 0) => vnoise(t * hz, 0.5, seed | 0) * 2 - 1;
