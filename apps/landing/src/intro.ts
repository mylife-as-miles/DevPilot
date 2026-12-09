/**
 * The intro film: you ask for the release page, three agents start, their cursors lay dithered
 * placeholders where the page will be, and the placeholders resolve into the hero. One `Film` on
 * cines' clock, so the same instants play live, scrub, and export frame by frame (`?film`).
 */
import { Film, clamp, dissolveOrder, ease, key, makeCanvas, maskedLayer, seg, type Key } from '@devpilot/cines';
import { FIELD_PALETTES, fieldCanvas } from './field';
import type { HeroArt } from './hero';
import { ICONS, markCellsSvg } from './icons';
import { sound } from './sound';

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

/**
 * The composer's outline, as the app draws it (composer.css, between cove:begin and cove:end): a
 * pane of radius 20 whose bottom-right corner is carved round the 40 px send key, a 6 px channel
 * all round it (the cove, radius 26). Glass, its rim, and two traces for the send: from the cove
 * both ways round the pane, meeting at the top.
 */
function coveSvg(w: number, h: number) {
  const outline = `M20,0 H${w - 20} A20,20 0 0 1 ${w},20 V${h - 66} A20,20 0 0 1 ${w - 20},${h - 46} A26,26 0 0 0 ${w - 46},${h - 20} A20,20 0 0 1 ${w - 66},${h} H20 A20,20 0 0 1 0,${h - 20} V20 A20,20 0 0 1 20,0 Z`;
  const px = (w - 20 - 26 * Math.SQRT1_2).toFixed(2);
  const py = (h - 20 - 26 * Math.SQRT1_2).toFixed(2);
  const up = `M${px},${py} A26,26 0 0 1 ${w - 20},${h - 46} A20,20 0 0 0 ${w},${h - 66} V20 A20,20 0 0 0 ${w - 20},0 H${w / 2}`;
  const round = `M${px},${py} A26,26 0 0 0 ${w - 46},${h - 20} A20,20 0 0 1 ${w - 66},${h} H20 A20,20 0 0 1 0,${h - 20} V20 A20,20 0 0 1 20,0 H${w / 2}`;
  return `<div class="cove-glass" style="clip-path:path('${outline}')"></div>
    <svg class="cove" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">
      <mask id="cove-out" maskUnits="userSpaceOnUse" x="-60" y="-60" width="${w + 120}" height="${h + 120}">
        <rect x="-60" y="-60" width="${w + 120}" height="${h + 120}" fill="#fff"/><path d="${outline}" fill="#000"/>
      </mask>
      <g mask="url(#cove-out)"><path class="cove-near" d="${outline}"/><path class="cove-far" d="${outline}"/></g>
      <path class="cove-rim" d="${outline}"/>
      <path class="cove-trace" pathLength="1" d="${up}"/>
      <path class="cove-trace" pathLength="1" d="${round}"/>
    </svg>`;
}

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

  // ── act one: Devpilot's own home, as the app opens on it ──
  // The dark stage, the dither field, the mark, the headline, the composer with its cove, and the
  // chips for the next chat's agent, folder and branch. Measures follow the app's home
  // (src/features/home, src/features/composer/composer.css): a column of the pane, 112 px tall.
  const home = html(`<div class="ih"><canvas class="ih-field"></canvas><div class="ih-shade"></div></div>`);
  stage.append(home);
  const field = home.querySelector<HTMLCanvasElement>('.ih-field')!;
  {
    const fw = Math.round(W / 2);
    const fh = Math.round(H / 2);
    const src = fieldCanvas(fw, fh, FIELD_PALETTES.moss, { cell: 3, seed: 11, ground: '#0c0c0e' });
    field.width = fw;
    field.height = fh;
    field.getContext('2d')!.drawImage(src, 0, 0);
  }

  const cw = Math.min(narrow ? W - 28 : 700, W - 28);
  const ch = 112;
  const titleSize = narrow ? 31 : 42;
  const mark = html(`<span class="ih-mark">${markCellsSvg()}<i class="ih-echo" data-tip="0"></i><i class="ih-echo" data-tip="1"></i></span>`);
  const title = html(`<p class="ih-title" style="font-size:${titleSize}px;width:${cw}px">What are we building?</p>`);
  home.append(mark, title);
  const titleH = title.getBoundingClientRect().height;
  const blockH = 36 + 20 + titleH + 28 + ch + 10 + 28;
  const blockTop = Math.max(56, (H - blockH) / 2 - H * 0.05);
  const icLeft = (W - cw) / 2;
  const icTop = blockTop + 36 + 20 + titleH + 28;
  mark.style.cssText = `left:${W / 2 - 18}px;top:${blockTop}px`;
  title.style.left = `${icLeft}px`;
  title.style.top = `${blockTop + 56}px`;

  const ic = html(`<div class="ic" style="left:${icLeft}px;top:${icTop}px;width:${cw}px;height:${ch}px">
      ${coveSvg(cw, ch)}
      <div class="ic-text"><span class="typed"></span><span class="ic-caret"></span><span class="ph">Describe a task or ask a question</span></div>
      <div class="ic-status"><span class="shine">Starting 3 agents…</span></div>
      <div class="ic-bar">
        <span class="ic-disc"><span class="i">${ICONS.plus}</span></span>
        <span class="ic-mode"><span class="i">${ICONS.hand}</span>Ask first</span>
        <span class="ic-right"><span class="ic-ultra"><span class="i">${ICONS.ultra}</span></span><span class="ic-phrase">Claude Code<b>·</b><em>High</em></span></span>
      </div>
      <span class="ic-key"><span class="i arrow">${ICONS.arrowUp}</span><span class="i stop">${ICONS.stop}</span></span>
    </div>`);
  const chips = html(`<div class="ih-chips" style="left:${icLeft}px;top:${icTop + ch + 10}px;width:${cw}px">
      <span class="hc"><span class="i claude">${ICONS.claude}</span>Claude Code<span class="i caret">${ICONS.caretDown}</span></span>
      <span class="hc"><span class="i">${ICONS.folder}</span>devpilot-site<span class="i caret">${ICONS.caretDown}</span></span>
      <span class="hc"><span class="i">${ICONS.branch}</span>main</span>
    </div>`);
  home.append(ic, chips);

  // after the send the composer stays; on a phone it moves down to make room for the agents
  const icTop2 = narrow ? Math.max(icTop, H * 0.6) : icTop;
  const icCx = W / 2;
  const icCy = icTop2 + ch / 2;
  const typed = ic.querySelector<HTMLElement>('.typed')!;
  const caret = ic.querySelector<HTMLElement>('.ic-caret')!;
  const ph = ic.querySelector<HTMLElement>('.ph')!;
  const text = ic.querySelector<HTMLElement>('.ic-text')!;
  const status = ic.querySelector<HTMLElement>('.ic-status')!;
  const statusWords = status.querySelector<HTMLElement>('.shine')!;
  const keyEl = ic.querySelector<HTMLElement>('.ic-key')!;
  const traces = [...ic.querySelectorAll<SVGPathElement>('.cove-trace')];
  const echoes = [...mark.querySelectorAll<HTMLElement>('.ih-echo')];

  // the stage comes up out of the dark, the mark builds from its cells in dither order (the app's
  // home, src/art/Logo.tsx buildMark), then the vector comes in under the cells and they go off it
  film.el(field, { opacity: [[0, 0], [0.9, 1, 'outCubic']], scale: [[0, 1.04], [3.9, 1, 'outCubic']] });
  mark.querySelectorAll<SVGPathElement>('.mk-cells path').forEach((p) => {
    const at = 0.14 + Number(p.dataset.rank) * 0.018;
    film.el(p as unknown as SVGElement, { opacity: [[at, 0], [at + 0.06, 1]] });
  });
  film.el(mark.querySelector<SVGGElement>('.mk-vec') as unknown as SVGElement, { opacity: [[0.47, 0], [0.5, 1]] });
  film.el(mark.querySelector<SVGGElement>('.mk-cells') as unknown as SVGElement, { opacity: [[0.5, 1], [0.53, 0]] });
  film.el(title, {
    opacity: [[0.38, 0], [0.75, 1], [1.92, 1], [2.12, 0]],
    y: [[0.38, 12], [0.9, 0, 'settle'], [1.92, 0], [2.12, -8, 'inCubic']],
  });
  film.el(mark, { opacity: [[1.92, 1], [2.1, 0]], y: [[1.92, 0], [2.12, -8, 'inCubic']] });
  film.el(ic, {
    opacity: [[0.3, 0], [0.7, 1]],
    y: [[0.3, 16], [0.85, 0, 'settle'], [1.98, 0], [2.5, icTop2 - icTop, 'settle']],
  });
  film.el(chips, { opacity: [[0.42, 0], [0.8, 1], [1.92, 1], [2.08, 0]], y: [[0.42, 10], [0.95, 0, 'settle']] });

  // the words go in, one key at a time; every third key an antenna tip lights and fades (left, then
  // right), the app's keystroke echo (src/art/Logo.tsx markEcho: 320 ms, a ring that widens as it goes)
  const T0 = 0.92;
  const T1 = 1.72;
  film.on((t) => {
    const n = Math.round(seg(t, T0, T1) * PROMPT.length);
    typed.textContent = PROMPT.slice(0, n);
    ph.style.display = n === 0 ? '' : 'none';
    caret.style.visibility = t < 1.9 ? '' : 'hidden';
    keyEl.dataset.k = t >= 1.95 ? 'stop' : n > 0 ? 'send' : 'empty';
    const per = (T1 - T0) / PROMPT.length;
    const last = [-1, -1];
    for (let k = 0, j = 0; k < PROMPT.length; k += 3, j++) if (T0 + (k + 0.5) * per <= t) last[j % 2] = T0 + (k + 0.5) * per;
    echoes.forEach((e, i) => {
      const age = last[i] < 0 ? 1 : (t - last[i]) / 0.32;
      if (age >= 1) return void (e.style.opacity = '0');
      const q = 1 - (1 - age) ** 3;
      e.style.opacity = (0.7 * (1 - q)).toFixed(3);
      e.style.transform = `translate(-50%, -50%) scale(${(0.72 + 0.46 * q).toFixed(3)})`;
    });
  });
  // Send: the key gives, a hairline leaves it and runs round the pane both ways, closing at the top
  film.el(keyEl, { scale: [[1.8, 1], [1.87, 0.9, 'outQuad'], [2.12, 1, 'outBack']] });
  for (const tr of traces) {
    film.el(tr as unknown as SVGElement, { opacity: [[1.9, 0], [1.92, 1], [2.36, 1], [2.62, 0]] });
    film.on((t) => tr.setAttribute('stroke-dasharray', `${seg(t, 1.9, 2.34, 'inOutCubic').toFixed(4)} 1`));
  }
  film.el(text, { opacity: [[1.92, 1], [2.02, 0]] });
  film.el(status, { opacity: [[2.02, 0], [2.2, 1]], y: [[2.02, 6], [2.3, 0, 'settle']] });
  film.cue(2.95, (on) => (statusWords.textContent = on ? '3 agents working' : 'Starting 3 agents…'));

  // ── the agents and their wires ──
  const cardW = narrow ? 226 : 250;
  const spots: [number, number][] = narrow
    ? [
        [W / 2 - cardW / 2 - 20, H * 0.08],
        [W / 2 - cardW / 2 + 20, H * 0.22],
        [W / 2 - cardW / 2 - 8, H * 0.36],
      ]
    : [
        [icCx - cardW / 2 - 300, icTop2 - 230],
        [icCx - cardW / 2, icTop2 - 290],
        [icCx - cardW / 2 + 300, icTop2 - 230],
      ];
  const wires = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  wires.setAttribute('class', 'iw');
  home.insertBefore(wires, mark);
  AGENTS.forEach((a, i) => {
    const [x, y] = spots[i];
    const card = html(`<div class="ia" style="left:${x}px;top:${y}px;width:${cardW}px">
        <div class="ia-head"><span class="ia-mark ${a.id}"><span class="i">${ICONS[a.id]}</span></span>${a.name}<small>${a.subs} sub-agents</small></div>
        <div class="ia-line"><span class="shine">${a.lines[0]}</span></div>
        <div class="ia-bar"><i></i></div>
        <div class="ia-subs">${'<i></i>'.repeat(a.subs)}</div>
      </div>`);
    home.append(card);
    const t0 = 2.1 + i * 0.12;
    const cx = x + cardW / 2;
    const cy = y + 50;
    film.el(card, {
      opacity: [[t0, 0], [t0 + 0.25, 1]],
      x: [[t0, (icCx - cx) * 0.7], [t0 + 0.6, 0, 'settle']],
      y: [[t0, (icCy - cy) * 0.7], [t0 + 0.6, 0, 'settle']],
      scale: [[t0, 0.8], [t0 + 0.6, 1, 'settle']],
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
    const sy = icTop2;
    const ex = cx;
    const ey = y + (narrow ? 96 : 104);
    p.setAttribute('d', `M${sx},${sy} C${sx},${sy - 50} ${ex},${ey + 50} ${ex},${ey}`);
    wires.append(p);
    film.el(p as unknown as SVGElement, { opacity: [[t0 + 0.1, 0], [t0 + 0.35, 1]] });
    film.on((t) => p.setAttribute('stroke-dashoffset', String((-t * 28).toFixed(1))));
  });

  // ── the veil: the dark home dissolves into the paper the page is built on, cell by cell ──
  const veil = html(`<canvas class="ih-veil"></canvas>`) as HTMLCanvasElement;
  veil.width = Math.ceil(W);
  veil.height = Math.ceil(root.height);
  home.append(veil);
  const paperSrc = makeCanvas(veil.width, veil.height);
  const pg = paperSrc.getContext('2d')!;
  pg.fillStyle = '#f4f4f1';
  pg.fillRect(0, 0, veil.width, veil.height);
  const veilLayer = maskedLayer(veil, paperSrc, 6);
  veilLayer.setOrder(dissolveOrder(veilLayer.cols, veilLayer.rows, { from: [icCx / W, icCy / root.height], seed: 23, noise: 0.32, spread: 0.3 }));
  film.span(3.42, 3.98, (u) => veilLayer.at(u), 'inOutSine');
  film.cue(3.99, (on) => (home.style.visibility = on ? 'hidden' : ''));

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

  // ── sound: the cues of audio/plan.json, when sound is on and the film plays at its own pace ──
  film.on((t) => sound.filmAt(t));

  // ── skip ──
  const skip = html(`<button class="intro-skip" type="button">Skip intro<kbd>Esc</kbd></button>`);
  skip.addEventListener('click', onSkip);
  stage.append(skip);
  film.cue(3.7, (on) => skip.classList.toggle('on-paper', on));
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
