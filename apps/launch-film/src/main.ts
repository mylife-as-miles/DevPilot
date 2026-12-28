/**
 * Devpilot's launch film. Every frame is drawn by code from t (cines `Film`) over real captures of the app.
 *
 *   http://localhost:5192/          watch, with a scrub bar (space plays and pauses, arrows step a frame, shift+arrows a bar)
 *   http://localhost:5192/?t=44     open at 44 s
 *   http://localhost:5192/?film     film mode for scripts/render.mjs: nothing plays, `await FILM.frame(t)` draws t
 *                                   and resolves once every picture of the frame is decoded and painted
 */
import '@fontsource-variable/inter/opsz.css';
import '@fontsource-variable/geist-mono';
import './css/film.css';
import { Film } from '@devpilot/cines';
import { loadFootage, pending } from './clip';
import { sections, type SceneCtx } from './stage';
import timeline from './timeline.json';
import { scenes } from './scenes';
import { stageCamera } from './kit/kinetic-stage';

declare global {
  interface Window {
    FILM?: { dur: number; fps: number; ready: boolean; frame: (t: number) => Promise<void>; renderAt: (t: number) => void };
  }
}

const params = new URLSearchParams(location.search);
const filmMode = params.has('film');
if (filmMode) document.documentElement.dataset.film = '';

const stage = document.querySelector<HTMLElement>('.stage')!;
const fit = () => stage.style.setProperty('--fit', String(Math.min(innerWidth / timeline.width, innerHeight / timeline.height)));
if (!filmMode) {
  fit();
  addEventListener('resize', fit);
}

const film = new Film(timeline.dur);

async function boot() {
  await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 2000))]);
  await loadFootage();

  // every section paints into one camera that kicks and punches on the film's cuts and hits (kit/kinetic-stage.ts)
  const cam = document.createElement('div');
  cam.className = 'kstage';
  stage.append(cam);
  stageCamera(film, cam);

  // one container per section, in timeline order (later sections paint over earlier ones)
  const ctxs: SceneCtx[] = [];
  for (const s of sections) {
    const root = document.createElement('div');
    root.className = 'sec';
    root.dataset.sec = s.id;
    root.hidden = true;
    cam.append(root);
    const ctx: SceneCtx = { film, root, id: s.id, t0: s.t0, t1: s.t1, local: (t) => t - s.t0, pad: { pre: 0, post: 0 } };
    const build = scenes[s.id];
    if (build) await build(ctx);
    ctxs.push(ctx);
  }
  // visibility first, so a section's parts never draw into a hidden tree's stale layout
  film.on((t) => {
    for (const c of ctxs) {
      const show = t >= c.t0 - c.pad.pre && t < c.t1 + c.pad.post;
      if (c.root.hidden === show) c.root.hidden = !show;
    }
  });

  const frame = async (t: number) => {
    film.renderAt(t);
    // pictures set during this frame, then two frames so canvases and layout are on screen
    while (pending.size) await Promise.all([...pending]);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  };
  window.FILM = { dur: timeline.dur, fps: timeline.fps, ready: true, frame, renderAt: (t) => film.renderAt(t) };

  if (filmMode) {
    await frame(Number(params.get('t') ?? 0));
    return;
  }
  scrubber(Number(params.get('t') ?? 0));
}

function scrubber(start: number) {
  const bar = document.createElement('div');
  bar.className = 'scrub';
  bar.innerHTML = `<button type="button">Play</button><input type="range" min="0" max="${timeline.dur}" step="${1 / timeline.fps}"><span></span>`;
  document.body.append(bar);
  const [btn, range, label] = [bar.querySelector('button')!, bar.querySelector('input')!, bar.querySelector('span')!];
  const show = (t: number) => {
    range.value = String(t);
    const sec = sections.find((s) => t >= s.t0 && t < s.t1);
    label.textContent = `${t.toFixed(2)} s · bar ${Math.floor(t / 2)} · ${sec?.id ?? ''}`;
  };
  film.on(show);
  const go = (t: number) => {
    film.stop();
    btn.textContent = 'Play';
    film.renderAt(Math.max(0, Math.min(timeline.dur, t)));
  };
  const toggle = () => {
    if (film.isPlaying) go(film.t);
    else {
      btn.textContent = 'Pause';
      film.play({ from: film.t >= timeline.dur ? 0 : film.t, onEnd: () => (btn.textContent = 'Play') });
    }
  };
  btn.addEventListener('click', toggle);
  range.addEventListener('input', () => go(Number(range.value)));
  addEventListener('keydown', (e) => {
    if (e.key === ' ') {
      e.preventDefault();
      toggle();
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const step = e.shiftKey ? 2 : 1 / timeline.fps;
      go(film.t + (e.key === 'ArrowRight' ? step : -step));
    }
  });
  go(start);
}

boot();
