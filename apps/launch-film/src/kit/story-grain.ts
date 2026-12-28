/**
 * Film grain, seeded: a few noise tiles made once, and per frame one of them at an offset that is a
 * pure function of the frame number. On paper it multiplies (a speckle in the fibres), on ink it
 * screens (a faint lift). Never animated by CSS.
 */
import type { Film } from '@devpilot/cines';
import { makeCanvas, rng, hashStr } from '@devpilot/cines';
import { el } from '../stage';

const FPS = 30;
const urls = new Map<string, string[]>();

function tiles(kind: 'paper' | 'ink', seed: number) {
  const k = `${kind}:${seed}`;
  const hit = urls.get(k);
  if (hit) return hit;
  const out: string[] = [];
  for (let n = 0; n < 4; n++) {
    const size = 192;
    const c = makeCanvas(size, size);
    const g = c.getContext('2d')!;
    const img = g.createImageData(size, size);
    const r = rng(seed * 97 + n);
    for (let i = 0; i < size * size; i++) {
      // a soft bell: the sum of two uniforms
      const v = (r() + r()) / 2;
      const p = i * 4;
      if (kind === 'paper') {
        const l = 255 - Math.max(0, v - 0.5) * 2 * 120;
        img.data[p] = img.data[p + 1] = img.data[p + 2] = l;
        img.data[p + 3] = 255;
      } else {
        const l = Math.max(0, v - 0.45) * 2 * 255;
        img.data[p] = img.data[p + 1] = img.data[p + 2] = l;
        img.data[p + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    out.push(c.toDataURL());
  }
  urls.set(k, out);
  return out;
}

export function grain(film: Film, parent: HTMLElement, kind: 'paper' | 'ink', opacity: number, seed = 5) {
  const g = el('div', `s-grain ${kind}`, parent);
  const list = tiles(kind, seed);
  g.style.opacity = String(opacity);
  let last = -1;
  film.on((t) => {
    const f = Math.floor(t * FPS + 1e-6);
    if (f === last) return;
    last = f;
    const h = hashStr(f * 7 + seed);
    g.style.backgroundImage = `url(${list[h & 3]})`;
    g.style.backgroundPosition = `${(h >>> 3) % 192}px ${(h >>> 11) % 192}px`;
  });
  return g;
}
