/**
 * Motion that never ends, run by the compositor: a layer that drifts by one tile and round again,
 * a glow that swells and settles. Built on the Web Animations API with transforms and opacity only,
 * so no frame of the page's own is spent on it; a group pauses and plays together (off screen, a
 * hidden tab). Each loop starts at its rest pose, so a still picture can hand over to it unseen.
 */
export interface LoopGroup {
  /** Slides `el` by `by` (its own width's share: a strip two tiles wide slides by -50%) every `period` seconds. */
  slide(el: Element | null | undefined, period: number, by?: string): LoopGroup;
  /** Eases one property through `values` and back every `period` seconds (`opacity`, `translate`, `scale`). */
  swell(el: Element | null | undefined, property: 'opacity' | 'translate' | 'scale', values: readonly string[], period: number): LoopGroup;
  play(): void;
  pause(): void;
  cancel(): void;
}

export function loopGroup(): LoopGroup {
  const all: Animation[] = [];
  const g: LoopGroup = {
    slide(el, period, by = '-50%') {
      if (el) all.push(el.animate([{ transform: 'translate3d(0, 0, 0)' }, { transform: `translate3d(${by}, 0, 0)` }], { duration: period * 1000, iterations: Infinity, easing: 'linear' }));
      return g;
    },
    swell(el, property, values, period) {
      if (!el) return g;
      const frames = [...values, ...values.slice(0, -1).reverse()].map((v) => ({ [property]: v }));
      all.push(el.animate(frames, { duration: period * 1000, iterations: Infinity, easing: 'ease-in-out' }));
      return g;
    },
    play() {
      for (const a of all) a.play();
    },
    pause() {
      for (const a of all) a.pause();
    },
    cancel() {
      for (const a of all) a.cancel();
      all.length = 0;
    },
  };
  return g;
}
