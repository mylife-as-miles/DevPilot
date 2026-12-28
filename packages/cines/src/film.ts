/**
 * A film is code: `renderAt(t)` draws any instant (the contract of cines-engine's FILM, see
 * claude-film/autopilot/film/FILM.md). Parts register what they draw at time t; the clock that
 * calls them is separate, so the same film plays live in the page, scrubs, and exports frame by
 * frame (apps/landing/scripts/film.mjs steps it at 30 fps and pipes the frames to ffmpeg).
 */
import { clamp, key, type Key, type EaseLike, seg } from './time';

export type Part = (t: number) => void;

/** Properties a film can key on an element. Lengths are px, rot degrees, clip 0..1 (revealed from the left). */
export interface ElKeys {
  opacity?: readonly Key[];
  x?: readonly Key[];
  y?: readonly Key[];
  scale?: readonly Key[];
  rot?: readonly Key[];
  blur?: readonly Key[];
  clip?: readonly Key[];
  /** Any custom property, written as a unitless number: { '--p': [[0, 0], [1, 1]] }. */
  vars?: Record<string, readonly Key[]>;
}

const fmt = (n: number) => (Math.abs(n) < 1e-4 ? 0 : Math.round(n * 1000) / 1000);

/** Writes keyed properties at t, touching only what changed since the last frame. */
export function applyKeys(el: HTMLElement | SVGElement, k: ElKeys, t: number, memo: Record<string, string>) {
  const set = (prop: string, v: string) => {
    if (memo[prop] === v) return;
    memo[prop] = v;
    if (prop.startsWith('--')) el.style.setProperty(prop, v);
    else (el.style as unknown as Record<string, string>)[prop] = v;
  };
  if (k.opacity) {
    const o = clamp(key(t, k.opacity), 0, 1);
    set('opacity', String(fmt(o)));
    set('visibility', o <= 0.001 ? 'hidden' : '');
  }
  if (k.x || k.y || k.scale || k.rot) {
    const x = k.x ? key(t, k.x) : 0;
    const y = k.y ? key(t, k.y) : 0;
    const s = k.scale ? key(t, k.scale) : 1;
    const r = k.rot ? key(t, k.rot) : 0;
    set('transform', `translate3d(${fmt(x)}px, ${fmt(y)}px, 0) scale(${fmt(s)}) rotate(${fmt(r)}deg)`);
  }
  if (k.blur) {
    const b = key(t, k.blur);
    set('filter', b > 0.05 ? `blur(${fmt(b)}px)` : '');
  }
  if (k.clip) {
    const c = clamp(key(t, k.clip), 0, 1);
    set('clipPath', c >= 0.999 ? '' : `inset(0 ${fmt((1 - c) * 100)}% 0 0)`);
  }
  if (k.vars) for (const name in k.vars) set(name, String(fmt(key(t, k.vars[name]))));
}

export interface PlayOptions {
  from?: number;
  speed?: number;
  /** Plays round and round: t runs on past the end from 0 again, and the film never ends. */
  loop?: boolean;
  onEnd?: () => void;
}

export class Film {
  readonly dur: number;
  private parts: Part[] = [];
  private raf = 0;
  private playing = false;
  private start = 0;
  private from = 0;
  private speed = 1;
  private loop = false;
  private onEnd?: () => void;
  /** The last instant drawn. */
  t = 0;

  constructor(dur: number) {
    this.dur = dur;
  }

  /** Draws something at every instant. */
  on(part: Part) {
    this.parts.push(part);
    return this;
  }

  /** Keys an element's style on the film's clock. */
  el(el: HTMLElement | SVGElement | null | undefined, k: ElKeys) {
    if (!el) return this;
    const memo: Record<string, string> = {};
    return this.on((t) => applyKeys(el, k, t, memo));
  }

  /** Runs `fn(u)` with the eased progress through [a, b]; once before and once after, so the ends are always drawn. */
  span(a: number, b: number, fn: (u: number) => void, e?: EaseLike) {
    let last = -1;
    return this.on((t) => {
      const u = seg(t, a, b, e);
      if (u === last) return;
      last = u;
      fn(u);
    });
  }

  /** Calls `fn(on)` when t crosses `at` in either direction. */
  cue(at: number, fn: (on: boolean) => void) {
    let state: boolean | null = null;
    return this.on((t) => {
      const on = t >= at;
      if (on === state) return;
      state = on;
      fn(on);
    });
  }

  renderAt(t: number) {
    this.t = clamp(t, 0, this.dur);
    for (const p of this.parts) {
      try {
        p(this.t);
      } catch (err) {
        console.warn('[cines] part failed at', this.t.toFixed(3), err);
      }
    }
  }

  play(opts: PlayOptions = {}) {
    this.stop();
    this.from = opts.from ?? 0;
    this.speed = opts.speed ?? 1;
    this.loop = opts.loop ?? false;
    this.onEnd = opts.onEnd;
    this.playing = true;
    this.start = performance.now();
    const tick = (now: number) => {
      if (!this.playing) return;
      let t = this.from + ((now - this.start) / 1000) * this.speed;
      if (this.loop) t %= this.dur;
      this.renderAt(t);
      if (t >= this.dur) {
        this.playing = false;
        this.onEnd?.();
        return;
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.renderAt(this.from);
    this.raf = requestAnimationFrame(tick);
    return this;
  }

  /** Hurries from where it stands to the end in `ms`, then ends as if it had played through. */
  finish(ms = 450) {
    this.loop = false;
    if (!this.playing) {
      this.renderAt(this.dur);
      return;
    }
    const at = this.t;
    this.from = at;
    this.start = performance.now();
    this.speed = Math.max(1, ((this.dur - at) * 1000) / Math.max(1, ms));
  }

  stop() {
    this.playing = false;
    cancelAnimationFrame(this.raf);
  }

  get isPlaying() {
    return this.playing;
  }
}

/** Seconds as a frame count at the export rate. */
export const frames = (dur: number, fps = 30) => Math.round(dur * fps);
