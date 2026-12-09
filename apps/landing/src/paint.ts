/**
 * Paintings for the page's frames: each `[data-scene]` element gets a canvas with its palette,
 * painted once when it comes near the viewport, one at a time between frames so a scroll never
 * waits for a picture.
 */
import { makeCanvas, paintScene, variant, type SceneSpec } from '@devpilot/cines';

export const DPR = () => Math.min(window.devicePixelRatio || 1, 1.75);

/** A canvas the size of `el` in device pixels (capped), painted with `spec`. */
export function paintInto(el: HTMLElement, spec: SceneSpec, scale = DPR()) {
  const r = el.getBoundingClientRect();
  const w = Math.max(2, Math.round(r.width * scale));
  const h = Math.max(2, Math.round(r.height * scale));
  const c = makeCanvas(w, h);
  paintScene(c.getContext('2d')!, w, h, spec);
  c.setAttribute('aria-hidden', 'true');
  return c;
}

const queue: (() => void)[] = [];
let running = false;

function pump() {
  if (running) return;
  running = true;
  const next = () => {
    const job = queue.shift();
    if (!job) {
      running = false;
      return;
    }
    job();
    // one painting per idle moment, never two in one frame
    const ric = (window as Window & { requestIdleCallback?: (fn: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    if (ric) ric(next, { timeout: 120 });
    else setTimeout(next, 16);
  };
  requestAnimationFrame(next);
}

export function later(job: () => void) {
  queue.push(job);
  pump();
}

/** Paints every `[data-scene]` under `root` as it comes within reach. */
export function lazyScenes(root: ParentNode = document) {
  const els = [...root.querySelectorAll<HTMLElement>('[data-scene]')];
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        const el = e.target as HTMLElement;
        later(() => {
          const spec = variant(el.dataset.scene!, Number(el.dataset.seed ?? 1));
          const c = paintInto(el, spec);
          el.prepend(c);
          c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, easing: 'ease-out' });
        });
      }
    },
    { rootMargin: '700px 0px' },
  );
  els.forEach((el) => io.observe(el));
}
