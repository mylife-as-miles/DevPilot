# @devpilot/cines

The motion engine of the Devpilot website. It takes the way of working of
[cines-engine](https://github.com/mylife-as-miles/cines-engine) (the film engine of its
claude-film studio) to the page. Every moment is a pure function of a clock, randomness is seeded,
and anything that plays live can also be scrubbed and exported frame by frame.

It has no dependencies. The package ships TypeScript source (`exports` points at `src/index.ts`),
so a bundler such as Vite compiles it with the app that imports it.

## What is in it

| Module | What it does |
| --- | --- |
| `time` | `clamp`, `lerp`, `bezier`, the named eases (`ease.outExpo`, `ease.settle`, …), `seg(t, a, b, ease)` for the eased progress through a span, `key(t, keys)` for keyframes of any value (numbers, strings, arrays, objects), `stagger`, `bump`, and `ones` / `twos` for drawing on ones or twos. |
| `noise` | `rng(seed)` (mulberry32), `vnoise`, `fbm`, `ridged`, `wob`. Nothing in the engine calls `Math.random` or reads the date. |
| `film` | `Film`: a sequence of parts drawn at any instant. `on(part)`, `el(el, keys)` (opacity, x, y, scale, rot, blur, clip and custom properties keyed on the film's clock), `span(a, b, fn)`, `cue(at, fn)`; `renderAt(t)` draws one instant; `play()` runs it on the wall clock (`{ loop: true }` wraps the clock); `finish(ms)` hurries to the end; `stop()`. |
| `loop` | `loopGroup()`: endless motion for things that drift with no script per frame. `slide(el, period)` moves a strip that holds two copies of a tile by half its width, `swell(el, prop, values, period)` breathes a property back and forth; both are Web Animations on the compositor, so they cost nothing on the main thread. `play()`, `pause()`, `cancel()`. |
| `scroll` | `scrollClock(el, fn, range)`: how far an element has travelled through the viewport, as 0..1. One passive listener and at most one frame per scroll for every clock, and a clock only runs while its element is near. `inView(el, fn)` and `reducedMotion()`. |
| `dither` | Devpilot's own texture: the 4×4 and 8×8 Bayer matrices, `sampleCells` (a picture as a grid of cells), `drawDots` (cells as dots of ink or of their own colour), `dissolveOrder` (the order cells appear in, from a point, with noise), `maskedLayer` (a picture that dissolves in or out cell by cell, drawn through a one-pixel-per-cell mask) and `drawEdge` (the pixel edge where a dark section meets the paper). |
| `scenes` | Painted scenes drawn in code: sky, sun or moon, layered mountain ranges with lit and shaded faces, a sea of clouds, haze and stars. `paintScene(ctx, w, h, spec)`, `sceneCanvas`, `paintCumulus`, the specs `DAWN` and `NIGHT`, `PALETTES` (noon, dusk, amber, …) and `variant(name, seed)`. `sceneLayers(w, h, spec)` paints the same scene as separate layers (sky, glow, streaks, far ranges, clouds, near clouds, front ranges), the drifting ones as tiles that repeat without a seam; laid over each other they match `paintScene` to within about one level. `sceneLayersSoon` paints them one per idle moment. |

## A film in a few lines

```ts
import { Film } from '@devpilot/cines';

const film = new Film(3)
  // keys are [time, value, ease?]; an ease shapes the segment arriving at its key
  .el(title, { opacity: [[0, 0], [0.6, 1]], y: [[0, 24], [0.8, 0, 'outExpo']], blur: [[0, 8], [0.7, 0]] })
  .span(0.4, 2.2, (u) => meter.style.setProperty('--p', String(u)), 'inOutSine')
  .cue(2.4, (on) => button.toggleAttribute('data-on', on));

film.play({ onEnd: () => console.log('done') }); // live, on the wall clock
film.renderAt(1.25); // or any single instant: the same picture every time
```

The website's intro is such a film (`apps/landing/src/intro.ts`). In film mode the page skips
playback and exposes `window.FILM.renderAt`. `apps/landing/scripts/film.mjs` uses that to render
the intro to a video, one frame at a time.

## Rules it keeps

- Time is a parameter. A part reads `t` and nothing else. Two renders of the same instant are the
  same picture.
- Seeds, not chance. Each painting, dissolve and wobble takes a seed.
- Cheap at rest. Scroll clocks sleep when their element is far away. Paintings are drawn once into
  a canvas, and dissolves only redraw while they run.
- Reduced motion is honoured by the caller. `reducedMotion()` is there to ask.

Type-check it with `pnpm --filter @devpilot/cines typecheck`.
