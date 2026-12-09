/**
 * The page's entry: fonts, icons, the release, then each section. The hero decides between the
 * intro film (a first visit), a short dissolve (a second visit in the same session) and nothing
 * (reduced motion). `?film` builds the film and hands its clock to scripts/film.mjs instead.
 */
import '@fontsource-variable/inter/opsz.css';
import '@fontsource-variable/geist-mono';
import './css/base.css';
import './css/hero.css';
import './css/tour.css';
import './css/sections.css';

import { reducedMotion } from '@devpilot/cines';
import { initFloat, initNav, initReveals, initSpeed, initToast } from './chrome';
import { initEdges, initFinal, initFleet, initPhone } from './dark';
import { heroArt, heroLive, heroParallax } from './hero';
import { fillIcons } from './icons';
import { buildIntro, clearFilm, INTRO_DUR, quickReveal } from './intro';
import { initSound } from './sound';
import { lazyScenes } from './paint';
import { applyRelease, BUILT_WITH, detectOS, latestRelease, OS_ICON, OS_LABEL, type Release } from './release';
import { initCards, initChangelog, initDownload, initFaq, initSetup } from './sections';
import { initTour } from './tour';
import { ICONS } from './icons';

declare global {
  interface Window {
    FILM?: { dur: number; renderAt(t: number): void; ready: boolean };
  }
}

const q = new URLSearchParams(location.search);
const filmMode = q.has('film');
const os = detectOS();
let release: Release = BUILT_WITH;

// the visitor's system on every download button
document.querySelectorAll<HTMLElement>('[data-os-label]').forEach((el) => (el.textContent = OS_LABEL[os]));
document.querySelectorAll<HTMLElement>('[data-os-icon]').forEach((el) => (el.innerHTML = ICONS[OS_ICON[os]]));
if (os === 'mac') document.querySelectorAll<HTMLElement>('.btn-dl small').forEach((el) => (el.textContent = 'Experimental · see the options'));

fillIcons();
initCards(document.querySelector('#features')!);
initChangelog(document.querySelector('#changelog')!);
initDownload(document.querySelector('#download')!, () => release);
initFaq(document.querySelector('#faq')!);
initSetup(document.querySelector('#setup')!);
fillIcons();
applyRelease(release, os);

initNav();
initSound();
initTour(document.querySelector('#tour')!);
initFleet(document.querySelector('#fleet')!);
initPhone(document.querySelector('#phone')!);
initFinal(document.querySelector('#get')!);
initEdges();
initSpeed();
initReveals();
lazyScenes();
const showToast = initToast(release);
const floatUpdate = initFloat(os);

// a newer release than the one this page was built with brings its own links
if (!filmMode)
  latestRelease().then((r) => {
    if (r && r.version !== release.version) {
      release = r;
      applyRelease(r, os);
    }
  });

// ── the hero ──
const hero = document.querySelector<HTMLElement>('.hero')!;
const root = document.documentElement;
const wantsFilm = filmMode || (location.hash !== '#project-memory' && !reducedMotion() && (q.has('intro') || !sessionStorage.getItem('dp-intro')) && !q.has('nointro'));

const start = () => {
  const art = heroArt(hero);
  const done = () => {
    art.settle();
    clearFilm();
    root.removeAttribute('data-intro');
    document.body.removeAttribute('data-intro');
    hero.querySelector('.intro')!.replaceChildren();
    heroParallax(hero);
    // the layers are painted in quiet moments, then fade in over the still picture
    heroLive(hero);
    floatUpdate();
    if (!filmMode) showToast();
  };

  if (!wantsFilm) {
    root.removeAttribute('data-intro');
    if (reducedMotion()) return done();
    hero.dataset.stage = 'film';
    art.colourAt(0);
    quickReveal(art, done);
    return;
  }

  window.scrollTo(0, 0);
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  hero.dataset.stage = 'film';
  document.body.setAttribute('data-intro', '');
  let film: ReturnType<typeof buildIntro>;
  const skip = () => film.finish(420);
  film = buildIntro(hero, art, skip);
  film.renderAt(0);
  root.removeAttribute('data-intro');

  if (filmMode) {
    // a recording has no one to skip it
    hero.querySelector<HTMLElement>('.intro-skip')?.remove();
    window.FILM = { dur: INTRO_DUR, renderAt: (t) => film.renderAt(t), ready: true };
    return;
  }
  const end = () => {
    sessionStorage.setItem('dp-intro', '1');
    for (const [ev, fn] of listeners) window.removeEventListener(ev, fn);
    done();
  };
  const hurry = () => film.isPlaying && film.finish(420);
  const onKey = (e: Event) => {
    const k = (e as KeyboardEvent).key;
    if (['Escape', ' ', 'Enter', 'ArrowDown', 'PageDown', 'End'].includes(k)) hurry();
  };
  const listeners: [string, EventListener][] = [
    ['wheel', hurry],
    ['touchmove', hurry],
    ['keydown', onKey],
  ];
  for (const [ev, fn] of listeners) window.addEventListener(ev, fn, { passive: true });
  film.play({ onEnd: end });
};

// paint after the fonts are in, so every placement the film measures is final
const fontsReady = document.fonts?.ready ?? Promise.resolve();
Promise.race([fontsReady, new Promise((r) => setTimeout(r, 1500))]).then(() => requestAnimationFrame(start));
