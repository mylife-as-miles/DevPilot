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
import { applyRelease, BUILT_WITH, detectOS, isMobileBrowser, latestRelease, OS_ICON, OS_LABEL, type Release } from './release';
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
const mobile = isMobileBrowser();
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
const wantsFilm = root.hasAttribute('data-intro');
const title = hero.querySelector<HTMLElement>('[data-film="h1a"]')!;

const revealPage = () => {
  clearFilm();
  root.removeAttribute('data-intro');
  document.body.removeAttribute('data-intro');
  hero.dataset.stage = 'done';
  hero.querySelector('.intro')!.replaceChildren();
  floatUpdate();
};

const start = () => {
  // Once CSS has revealed the landing page, leave it visible and preserve the scroll position.
  const playIntro = filmMode || (wantsFilm && scrollY <= 1 && !location.hash && getComputedStyle(title).opacity === '0');
  const art = heroArt(hero);
  const done = () => {
    art.settle();
    revealPage();
    heroParallax(hero);
    // the layers are painted in quiet moments, then fade in over the still picture
    void heroLive(hero).catch((error) => console.warn('Hero motion unavailable', error));
    if (!filmMode) showToast();
  };

  if (!playIntro) {
    root.removeAttribute('data-intro');
    if (mobile || wantsFilm || reducedMotion()) return done();
    hero.dataset.stage = 'film';
    art.colourAt(0);
    quickReveal(art, done);
    return;
  }

  hero.dataset.stage = 'film';
  let film: ReturnType<typeof buildIntro>;
  const skip = () => film.finish(420);
  film = buildIntro(hero, art, skip);
  film.renderAt(0);
  document.body.setAttribute('data-intro', '');
  root.removeAttribute('data-intro');

  if (filmMode) {
    // a recording has no one to skip it
    hero.querySelector<HTMLElement>('.intro-skip')?.remove();
    window.FILM = { dur: INTRO_DUR, renderAt: (t) => film.renderAt(t), ready: true };
    return;
  }
  const end = () => {
    for (const [ev, fn] of listeners) window.removeEventListener(ev, fn);
    done();
    try { sessionStorage.setItem('dp-intro', '1'); } catch { /* page remains usable without storage */ }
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

const startWhenReady = () => requestAnimationFrame(() => {
  try {
    start();
  } catch (error) {
    revealPage();
    console.warn('Intro unavailable', error);
  }
});

// Placements use the loaded fonts where possible, with a shorter deadline on phones.
if (wantsFilm) {
  const fontsReady = document.fonts?.ready ?? Promise.resolve();
  Promise.race([fontsReady, new Promise((resolve) => setTimeout(resolve, mobile && !filmMode ? 350 : 1500))]).then(startWhenReady);
} else {
  startWhenReady();
}
