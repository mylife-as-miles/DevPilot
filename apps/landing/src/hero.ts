/**
 * The hero's picture: dawn over a sea of cloud, painted once. For the intro it also exists as a
 * dither etching (ink dots of the same scene), and two masked layers let either one appear cell by
 * cell in a dissolve order, the way Devpilot's own veil resolves a view.
 */
import { DAWN, clamp, dissolveOrder, drawDots, makeCanvas, maskedLayer, sampleCells, scrollClock, type SceneSpec, paintScene } from '@devpilot/cines';

export interface HeroArt {
  /** Dots appear from `from` (0..1 of the frame) as u goes 0..1. */
  dotsAt(u: number): void;
  /** Colour appears over the dots as u goes 0..1. */
  colourAt(u: number): void;
  /** Shows the finished painting and drops the layers. */
  settle(): void;
  setDotsFrom(fx: number, fy: number): void;
}

export function heroArt(hero: HTMLElement, spec: SceneSpec = DAWN): HeroArt {
  const bg = hero.querySelector<HTMLElement>('.hero-bg')!;
  const paint = bg.querySelector<HTMLCanvasElement>('.hero-paint')!;
  const dots = bg.querySelector<HTMLCanvasElement>('.hero-dots')!;
  const reveal = bg.querySelector<HTMLCanvasElement>('.hero-reveal')!;
  const scale = Math.min(window.devicePixelRatio || 1, 1.5);
  const box = paint.getBoundingClientRect();
  const W = Math.max(2, Math.round(box.width * scale));
  const H = Math.max(2, Math.round(box.height * scale));
  for (const c of [paint, dots, reveal]) {
    c.width = W;
    c.height = H;
  }
  paintScene(paint.getContext('2d')!, W, H, spec);

  // the etching: ink dots where the picture is dark, on 5 px cells
  const cell = Math.max(3, Math.round(5 * scale));
  const etched = makeCanvas(W, H);
  const eg = etched.getContext('2d')!;
  const img = eg.createImageData(W, H);
  drawDots(img, sampleCells(paint, cell), {
    ink: '#141414',
    dot: cell - Math.max(1, Math.round(scale)),
    alpha: 215,
    tone: (l, _x, y) => clamp((1 - l) * 1.55 - 0.08 + (y / (H / cell)) * 0.08, 0, 1),
  });
  eg.putImageData(img, 0, 0);

  const dotLayer = maskedLayer(dots, etched, cell);
  const colourLayer = maskedLayer(reveal, paint, cell);
  const sun = spec.light ? ([spec.light.x, spec.light.y] as [number, number]) : ([0.5, 0.5] as [number, number]);
  colourLayer.setOrder(dissolveOrder(colourLayer.cols, colourLayer.rows, { from: sun, seed: 19, noise: 0.3, spread: 0.3 }));
  dotLayer.setOrder(dissolveOrder(dotLayer.cols, dotLayer.rows, { from: sun, seed: 4, noise: 0.35, spread: 0.4 }));

  return {
    setDotsFrom(fx, fy) {
      dotLayer.setOrder(dissolveOrder(dotLayer.cols, dotLayer.rows, { from: [fx, fy], seed: 4, noise: 0.35, spread: 0.4 }));
    },
    dotsAt(u) {
      dots.style.opacity = u > 0 ? '1' : '0';
      dotLayer.at(u);
    },
    colourAt(u) {
      reveal.style.opacity = u > 0 ? '1' : '0';
      colourLayer.at(u);
    },
    settle() {
      hero.dataset.stage = 'done';
      dots.style.opacity = '0';
      reveal.style.opacity = '0';
      dots.width = dots.height = reveal.width = reveal.height = 1;
    },
  };
}

/** The picture drifts slower than the page, and the words lift away a little faster. */
export function heroParallax(hero: HTMLElement) {
  const layers = [...hero.querySelectorAll<HTMLCanvasElement>('.hero-bg canvas')];
  const inner = hero.querySelector<HTMLElement>('.hero-inner')!;
  return scrollClock(
    hero,
    (p, { height }) => {
      const y = p * height * 0.16;
      for (const c of layers) c.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`;
      inner.style.transform = `translate3d(0, ${(p * -height * 0.12).toFixed(1)}px, 0)`;
      inner.style.opacity = String(clamp(1 - p * 1.6, 0, 1).toFixed(3));
    },
    { start: [0, 0], end: [1, 0] },
  );
}
