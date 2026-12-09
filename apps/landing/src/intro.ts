/**
 * The intro film: you ask for the release page, three agents start, their cursors lay dithered
 * placeholders where the page will be, and the placeholders resolve into the hero. One `Film` on
 * cines' clock, so the same instants play live, scrub, and export frame by frame (`?film`).
 */
import { Film, clamp, ease, key, seg, type Key } from '@devpilot/cines';
import type { HeroArt } from './hero';
import { ICONS } from './icons';

export const INTRO_DUR = 8.2;
const PROMPT = 'Ship the release page';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const rel = (el: Element, root: DOMRect): Box => {
  const r = el.getBoundingClientRect();
  return { x: r.left - root.left, y: r.top - root.top, w: r.width, h: r.height };
};
const union = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
const pad = (b: Box, p: number): Box => ({ x: b.x - p, y: b.y - p, w: b.w + p * 2, h: b.h + p * 2 });

const html = (s: string) => {
  const t = document.createElement('template');
  t.innerHTML = s.trim();
  return t.content.firstElementChild as HTMLElement;
};

const CURSOR = `<svg viewBox="0 0 20 22" aria-hidden="true"><path d="M2.5 1.8v16.4l4.3-4 2.9 6.6 2.7-1.2-2.9-6.5h6.1z" fill="#141414" stroke="#fff" stroke-width="1.3" stroke-linejoin="round"/></svg>`;

interface Agent {
  id: 'claude' | 'codex' | 'opencode';
  name: string;
  subs: number;
  lines: string[];
}
const AGENTS: Agent[] = [
  { id: 'claude', name: 'Claude Code', subs: 4, lines: ['Reading the brief', 'Designing the hero', 'Placing the headline'] },
  { id: 'codex', name: 'Codex', subs: 3, lines: ['Planning the page', 'Building the page', 'Wiring the downloads'] },
  { id: 'opencode', name: 'OpenCode', subs: 2, lines: ['Reading the README', 'Writing the copy', 'Checking the words'] },
];

/** Builds the film over `hero`. Measure first: every placement is read from the real page. */
export function buildIntro(hero: HTMLElement, art: HeroArt, onSkip: () => void) {
  const stage = hero.querySelector<HTMLElement>('.intro')!;
  stage.replaceChildren();
  const root = hero.getBoundingClientRect();
  const W = root.width;
  const H = Math.min(root.height, window.innerHeight);
  const narrow = W < 760;
  const $ = (s: string) => document.querySelector(s) as HTMLElement;

  // what the agents will build, where it stands
  const navEl = $('.nav-pill');
  const h1a = $('[data-film="h1a"]');
  const h1b = $('[data-film="h1b"]');
  const sub = $('.hero-sub');
  const ctas = $('[data-film="ctas"]');
  const T = {
    nav: pad(rel(navEl, root), 4),
    head: pad(union(rel(h1a, root), rel(h1b, root)), 8),
    sub: pad(rel(sub, root), 6),
    ctas: pad(rel(ctas, root), 6),
  };

  const film = new Film(INTRO_DUR);

  // ── the composer ──
  const icTop = narrow ? H * 0.58 : H * 0.46;
  const ic = html(`<div class="ic" style="top:${icTop}px">
      <div class="ic-text"><span class="typed"></span><span class="ic-caret"></span><span class="ph">Ask your agents for anything</span></div>
      <div class="ic-status"><span class="shine">Starting 3 agents…</span></div>
      <div class="ic-bar">
        <span class="ic-chip"><span class="i claude">${ICONS.claude}</span>Claude Code</span>
        <span class="ic-chip"><span class="i">${ICONS.codex}</span>Codex</span>
        <span class="ic-chip"><span class="i">${ICONS.opencode}</span>OpenCode</span>
        <span class="ic-send"><span class="i">${ICONS.arrowUp}</span></span>
      </div>
    </div>`);
  stage.append(ic);
  const icCx = W / 2;
  const icCy = icTop + 59;
  const typed = ic.querySelector<HTMLElement>('.typed')!;
  const caret = ic.querySelector<HTMLElement>('.ic-caret')!;
  const ph = ic.querySelector<HTMLElement>('.ph')!;
  const text = ic.querySelector<HTMLElement>('.ic-text')!;
  const status = ic.querySelector<HTMLElement>('.ic-status')!;
  const statusWords = status.querySelector<HTMLElement>('.shine')!;
  const send = ic.querySelector<HTMLElement>('.ic-send')!;

  film.el(ic, {
    opacity: [[0.1, 0], [0.5, 1], [3.45, 1], [3.85, 0]],
    y: [[0.1, 22], [0.6, 0, 'settle'], [3.45, 0], [3.9, 14, 'inCubic']],
    scale: [[0.1, 0.96], [0.6, 1, 'settle'], [3.45, 1], [3.9, 0.96]],
  });
  film.on((t) => {
    const n = Math.round(seg(t, 0.62, 1.6) * PROMPT.length);
    typed.textContent = PROMPT.slice(0, n);
    ph.style.display = n === 0 ? '' : 'none';
    caret.style.visibility = t < 1.9 ? '' : 'hidden';
  });
  film.el(send, { scale: [[1.76, 1], [1.84, 0.86, 'outQuad'], [2.05, 1, 'outBack']] });
  film.el(text, { opacity: [[1.9, 1], [2.0, 0]] });
  film.el(status, { opacity: [[1.98, 0], [2.15, 1]], y: [[1.98, 6], [2.2, 0, 'settle']] });
  film.cue(2.95, (on) => (statusWords.textContent = on ? '3 agents working' : 'Starting 3 agents…'));

  // ── the agents and their wires ──
  const cardW = narrow ? 200 : 250;
  const spots: [number, number][] = narrow
    ? [
        [W / 2 - cardW / 2 - 20, H * 0.08],
        [W / 2 - cardW / 2 + 20, H * 0.22],
        [W / 2 - cardW / 2 - 8, H * 0.36],
      ]
    : [
        [icCx - cardW / 2 - 300, icTop - 230],
        [icCx - cardW / 2, icTop - 290],
        [icCx - cardW / 2 + 300, icTop - 230],
      ];
  const wires = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  wires.setAttribute('class', 'iw');
  stage.prepend(wires);
  const cardEls: HTMLElement[] = [];
  AGENTS.forEach((a, i) => {
    const [x, y] = spots[i];
    const card = html(`<div class="ia" style="left:${x}px;top:${y}px;width:${cardW}px">
        <div class="ia-head"><span class="ia-mark ${a.id}"><span class="i">${ICONS[a.id]}</span></span>${a.name}<small>${a.subs} sub-agents</small></div>
        <div class="ia-line"><span class="shine">${a.lines[0]}</span></div>
        <div class="ia-bar"><i></i></div>
        <div class="ia-subs">${'<i></i>'.repeat(a.subs)}</div>
      </div>`);
    stage.append(card);
    cardEls.push(card);
    const t0 = 2.1 + i * 0.12;
    const cx = x + cardW / 2;
    const cy = y + 50;
    film.el(card, {
      opacity: [[t0, 0], [t0 + 0.25, 1], [3.45 + i * 0.05, 1], [3.8 + i * 0.05, 0]],
      x: [[t0, (icCx - cx) * 0.7], [t0 + 0.6, 0, 'settle']],
      y: [[t0, (icCy - cy) * 0.7], [t0 + 0.6, 0, 'settle'], [3.45, 0], [3.85, -10, 'inCubic']],
      scale: [[t0, 0.8], [t0 + 0.6, 1, 'settle'], [3.45, 1], [3.85, 0.94]],
    });
    const bar = card.querySelector<HTMLElement>('.ia-bar i')!;
    film.el(bar, { vars: { '--p': [[2.45 + i * 0.1, 0], [3.35 + i * 0.04, 1, 'inOutSine']] } });
    const line = card.querySelector<HTMLElement>('.ia-line .shine')!;
    film.on((t) => {
      const k = t < 2.6 + i * 0.1 ? 0 : t < 3.05 + i * 0.08 ? 1 : 2;
      if (line.dataset.k !== String(k)) {
        line.dataset.k = String(k);
        line.textContent = a.lines[k];
      }
    });
    card.querySelectorAll<HTMLElement>('.ia-subs i').forEach((s, j) => {
      film.el(s, { vars: { '--on': [[2.5 + j * 0.12 + i * 0.05, 0.18], [2.56 + j * 0.12 + i * 0.05, 1]] } });
    });
    // a wire from the composer's top to the card
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const sx = icCx + (i - 1) * 60;
    const sy = icTop;
    const ex = cx;
    const ey = y + (narrow ? 96 : 104);
    p.setAttribute('d', `M${sx},${sy} C${sx},${sy - 50} ${ex},${ey + 50} ${ex},${ey}`);
    wires.append(p);
    film.el(p as unknown as SVGElement, { opacity: [[t0 + 0.1, 0], [t0 + 0.35, 1], [3.4, 1], [3.7, 0]] });
    film.on((t) => p.setAttribute('stroke-dashoffset', String((-t * 28).toFixed(1))));
  });

  // ── placeholders and the cursors that lay them ──
  const boxes: Record<string, HTMLElement> = {};
  const tags: Record<string, string> = {
    nav: 'Header · nav',
    head: 'Headline · Inter Display',
    sub: 'Subheading · 2 lines',
    ctas: 'Call to action · 2 buttons',
  };
  for (const k of Object.keys(tags) as (keyof typeof T)[]) {
    const b = T[k];
    const el = html(`<div class="ph-box${k === 'nav' ? ' below' : ''}" style="left:${b.x}px;top:${b.y}px;width:0;height:0"><span class="ph-tag">${tags[k]}</span><i class="ph-h tl"></i><i class="ph-h tr"></i><i class="ph-h bl"></i><i class="ph-h br"></i></div>`);
    stage.append(el);
    boxes[k] = el;
  }
  const sky = html(`<div class="ph-box sky" style="left:0;top:0;width:${W}px;height:${H}px"><span class="ph-tag">Sky · dawn over a cloud sea</span></div>`);
  stage.prepend(sky);

  interface Job {
    box: keyof typeof T;
    at: number; // arrives at the box's corner
    draw: number; // seconds to draw it
  }
  const plan: { agent: Agent['id']; label: string; from: number; jobs: Job[]; sky?: number; exit: [number, number] }[] = [
    { agent: 'codex', label: 'codex-01', from: 1, jobs: [{ box: 'nav', at: 4.0, draw: 0.38 }, { box: 'ctas', at: 4.85, draw: 0.34 }], exit: [W + 40, H * 0.75] },
    { agent: 'claude', label: 'claude-01', from: 0, jobs: [{ box: 'head', at: 4.15, draw: 0.5 }], sky: 5.05, exit: [W * 0.85, -40] },
    { agent: 'opencode', label: 'opencode-01', from: 2, jobs: [{ box: 'sub', at: 4.5, draw: 0.38 }], exit: [-60, H * 0.6] },
  ];
  const skyPoint: [number, number] = [W * 0.7, H * 0.62];

  for (const p of plan) {
    const cur = html(`<div class="icur ${p.agent}">${CURSOR}<span class="icur-tag"><span class="i">${ICONS[p.agent]}</span>${p.label}</span></div>`);
    stage.append(cur);
    const [sx, sy] = spots[p.from];
    const start: [number, number] = [sx + cardW * 0.6, sy + 60];
    const xs: Key[] = [[3.45, start[0]]];
    const ys: Key[] = [[3.45, start[1]]];
    let tPrev = 3.45;
    for (const j of p.jobs) {
      const b = T[j.box];
      // travel to the top-left corner, then drag to the bottom-right while the box grows
      xs.push([j.at, b.x, 'inOutCubic'], [j.at + j.draw, b.x + b.w, 'settle']);
      ys.push([j.at, b.y, 'inOutCubic'], [j.at + j.draw, b.y + b.h, 'settle']);
      const box = boxes[j.box];
      const t0 = j.at;
      const t1 = j.at + j.draw;
      film.on((t) => {
        const u = seg(t, t0, t1, 'settle');
        box.style.width = `${(b.w * u).toFixed(1)}px`;
        box.style.height = `${(b.h * u).toFixed(1)}px`;
        box.style.display = t < t0 ? 'none' : '';
      });
      film.cue(t0, (on) => box.classList.toggle('sel', on));
      film.el(box, { vars: { '--hs': [[t1 - 0.05, 0], [t1 + 0.1, 1], [t1 + 0.5, 1], [t1 + 0.7, 0]] } });
      tPrev = t1;
    }
    if (p.sky) {
      xs.push([p.sky, skyPoint[0], 'inOutCubic']);
      ys.push([p.sky, skyPoint[1], 'inOutCubic']);
      tPrev = p.sky;
    }
    const leave = 6.45 + p.from * 0.08;
    xs.push([Math.max(tPrev + 0.2, 6.1), xs[xs.length - 1][1] as number], [leave + 0.55, p.exit[0], 'inCubic']);
    ys.push([Math.max(tPrev + 0.2, 6.1), ys[ys.length - 1][1] as number], [leave + 0.55, p.exit[1], 'inCubic']);
    film.on((t) => {
      const x = key(t, xs);
      const y = key(t, ys);
      // a click is a small dip
      let s = 1;
      for (const j of p.jobs) s = Math.min(s, 1 - 0.14 * Math.sin(Math.PI * seg(t, j.at - 0.02, j.at + 0.12)));
      if (p.sky) s = Math.min(s, 1 - 0.14 * Math.sin(Math.PI * seg(t, p.sky - 0.02, p.sky + 0.12)));
      cur.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${s.toFixed(3)})`;
    });
    film.el(cur, { opacity: [[3.5, 0], [3.7, 1], [leave + 0.3, 1], [leave + 0.55, 0]] });
  }

  // the sky: an outline at the click, the etching spreads from it, then the colour from the sun
  film.el(sky, { opacity: [[5.05, 0], [5.12, 1], [6.0, 1], [6.3, 0]] });
  film.span(5.08, 5.85, (u) => art.dotsAt(u), 'outCubic');
  film.span(5.75, 7.0, (u) => art.colourAt(u), 'inOutSine');
  art.setDotsFrom(skyPoint[0] / W, skyPoint[1] / (H * 1.12) + 0.05);

  // ── the real page resolves out of its placeholders ──
  const resolve = (box: HTMLElement, a: number) =>
    film.el(box, { opacity: [[a - 0.05, 1], [a + 0.3, 0]], scale: [[a - 0.05, 1], [a + 0.35, 1.015]] });
  resolve(boxes.head, 5.6);
  resolve(boxes.sub, 5.82);
  resolve(boxes.ctas, 5.98);
  resolve(boxes.nav, 6.12);
  const rise = (el: HTMLElement | null, a: number, dy = 18, blur = 12) =>
    film.el(el, {
      opacity: [[a, 0], [a + 0.45, 1]],
      y: [[a, dy], [a + 0.7, 0, 'settle']],
      blur: [[a, blur], [a + 0.55, 0, 'outCubic']],
    });
  rise(h1a, 5.55, 24, 14);
  rise(h1b, 5.68, 24, 14);
  rise($('[data-film="sub1"]'), 5.82, 12, 8);
  rise($('[data-film="sub2"]'), 5.9, 12, 8);
  rise($('[data-film="cta1"]'), 6.0, 14, 6);
  rise($('[data-film="cta2"]'), 6.08, 14, 6);
  film.el($('[data-film="nav"]'), { opacity: [[6.15, 0], [6.5, 1]], y: [[6.15, -18], [6.75, 0, 'settle']] });

  // ── skip ──
  const skip = html(`<button class="intro-skip" type="button">Skip intro<kbd>Esc</kbd></button>`);
  skip.addEventListener('click', onSkip);
  stage.append(skip);
  film.el(skip, { opacity: [[0.4, 0], [0.8, 1], [6.6, 1], [7.0, 0]] });

  return film;
}

/** Clears what the film wrote inline, so hover and scroll own the elements again. */
export function clearFilm(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>('[data-film]').forEach((el) => {
    for (const p of ['opacity', 'visibility', 'transform', 'filter', 'clip-path']) el.style.removeProperty(p);
  });
}

/** The page's own beat when no film plays (a second visit): the colour dissolves in from the sun. */
export function quickReveal(art: HeroArt, done: () => void, ms = 950) {
  const t0 = performance.now();
  const tick = (now: number) => {
    const u = clamp((now - t0) / ms, 0, 1);
    art.colourAt(ease.inOutSine(u));
    if (u < 1) requestAnimationFrame(tick);
    else done();
  };
  requestAnimationFrame(tick);
}
