/**
 * The tour: a Devpilot window, drawn in HTML at its own size and scaled to fit, that plays seven
 * moments of the app as the page scrolls through it. The scroll is the clock: each step reads its
 * own progress u in 0..1, and a change of step goes through the app's dither veil.
 */
import { bayer4, clamp, ease, reducedMotion, scrollClock, seg } from '@devpilot/cines';
import { FIELD_PALETTES, fieldCanvas } from './field';
import { ICONS, markSvg } from './icons';
import { projectMemory } from './memory-scene';

const ic = (name: string, cls = '') => `<span class="i ${cls}">${ICONS[name] ?? ''}</span>`;
const h = (s: string) => {
  const t = document.createElement('template');
  t.innerHTML = s.trim();
  return t.content.firstElementChild as HTMLElement;
};

const WIN_W = 1120;
const WIN_H = 700;
const SIDE_W = 232;
const VIEW_W = 660;

interface Scene {
  el: HTMLElement;
  extras?: HTMLElement[];
  render(u: number): void;
  /** Is a turn running at u (the send key becomes Stop)? */
  busy?(u: number): boolean;
  palette?(u: number): string;
}

function chrome() {
  return `
  <div class="tw-top">
    <span class="tw-logo">${markSvg()}</span>
    <div class="tw-crumbs"><span>devpilot-site</span><span class="sep">/</span><b class="tw-title">Release page</b></div>
    <div class="tw-top-end">
      <span class="tw-ctx">${ic('stack')}Context 12%</span>
      <span class="tw-wc min"><i></i></span><span class="tw-wc"><i></i></span><span class="tw-wc x"><i></i></span>
    </div>
  </div>
  <aside class="tw-side">
    <div class="tw-new">${ic('plus')}New chat</div>
    <div class="tw-new" style="color:var(--w-text-2)">${ic('search')}Search</div>
    <div class="tw-sec">${ic('folder')}devpilot-site</div>
    <div class="tw-row sel" data-row="0">${ic('claude', 'm claude')}<span class="t">Release page</span><span class="tw-spin"></span></div>
    <div class="tw-row wait" data-row="1">${ic('codex', 'm')}<span class="t">Fix flaky tests</span><span class="when">Waiting</span></div>
    <div class="tw-row">${ic('claude', 'm claude')}<span class="t">Migrate the store</span><span class="when">2h</span></div>
    <div class="tw-row">${ic('opencode', 'm')}<span class="t">Docs pass</span><span class="when">5h</span></div>
    <div class="tw-sec">${ic('chat')}Chats</div>
    <div class="tw-row">${ic('codex', 'm')}<span class="t">Review PR 412</span><span class="when">Mon</span></div>
    <div class="tw-row">${ic('claude', 'm claude')}<span class="t">Phone pairing</span><span class="when">Sun</span></div>
    <div class="tw-acct">${ic('claude', 'm')}<span>Main</span><span class="meter"><i style="--p:.62"></i></span><span class="fig num">62%</span></div>
  </aside>
  <main class="tw-stage">
    <div class="tw-field"></div>
    <div class="tw-scenes"></div>
    <div class="tw-composer">
      <span class="ph">Queue a follow-up</span>
      <div class="bar">
        <span class="tw-chip fill" style="width:28px;padding:0;justify-content:center">${ic('plus')}</span>
        <span class="tw-chip fill">${ic('check')}Ask</span>
        <span class="tw-chip">${ic('claude', 'claude')}Claude Code <span class="lv">· High</span></span>
        <span class="tw-send">${ic('arrowUp')}</span>
      </div>
    </div>
    <canvas class="tw-veil"></canvas>
  </main>`;
}

const step = (icon: string, body: string) => `<li>${ic(icon)}${body}</li>`;

function conversation(): Scene {
  const el = h(`<section class="tw-scene"><div class="tw-col">
      <div class="m-user">Make the release page load faster. Keep the design as it is.</div>
      <div class="m-text">I'll profile the page first, then cut what blocks the first paint.</div>
      <div class="live-part">
        <div class="m-live"><span class="tw-spin"></span><span class="shine lt">Reading the page</span><span class="t num lc">0:12 · 1 step</span></div>
        <ul class="m-steps">
          ${step('file', 'Read <code>index.html</code>, <code>hero.ts</code> and 2 more')}
          ${step('search', 'Searched for <code>preload</code>')}
          ${step('terminal', 'Ran <code>pnpm build</code>')}
          ${step('file', 'Edited <code>vite.config.ts</code> <span class="add">+12</span> <span class="del">−3</span>')}
          ${step('file', 'Edited <code>hero.ts</code> <span class="add">+28</span> <span class="del">−9</span>')}
        </ul>
      </div>
      <div class="done-part">
        <div class="m-worked">${ic('check')}Worked <b class="num">4m 12s</b> · 23 steps <span class="files"><span>vite.config.ts</span><span>hero.ts</span><span>+4</span></span></div>
        <div class="m-text">The hero picture now loads after the first paint, and the two fonts are preloaded. <b>Largest paint went from 2.8 s to 1.1 s</b> on the throttled profile; the design is unchanged.</div>
        <div class="m-acts"><span>${ic('copy')}</span><span>${ic('fork')}</span><span class="chk">${ic('codex')}Check with Codex</span></div>
      </div>
    </div></section>`);
  const live = el.querySelector<HTMLElement>('.live-part')!;
  const done = el.querySelector<HTMLElement>('.done-part')!;
  const lis = [...el.querySelectorAll<HTMLElement>('.m-steps li')];
  const lt = el.querySelector<HTMLElement>('.lt')!;
  const lc = el.querySelector<HTMLElement>('.lc')!;
  const titles = ['Reading the page', 'Searching', 'Running the build', 'Editing vite.config.ts', 'Editing hero.ts'];
  return {
    el,
    busy: (u) => u < 0.66,
    render(u) {
      const n = clamp(Math.floor(seg(u, 0.04, 0.6) * 5) + 1, 1, 5);
      lis.forEach((li, i) => {
        li.style.opacity = i < n ? '1' : '0';
        li.style.transform = i < n ? '' : 'translateY(4px)';
        li.style.transition = 'opacity .25s ease, transform .35s cubic-bezier(.22,1,.36,1)';
      });
      if (lt.textContent !== titles[n - 1]) lt.textContent = titles[n - 1];
      const secs = Math.round(12 + seg(u, 0, 0.62) * 240);
      lc.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')} · ${n + Math.floor(seg(u, 0, 0.62) * 17)} steps`;
      const f = seg(u, 0.62, 0.74, 'outCubic');
      live.style.opacity = String(1 - f);
      live.style.display = f >= 1 ? 'none' : '';
      done.style.display = f > 0 ? '' : 'none';
      done.style.opacity = String(f);
      done.style.transform = `translateY(${((1 - f) * 8).toFixed(1)}px)`;
    },
  };
}

function race(): Scene {
  const lane = (agent: string, name: string, cls: string, steps: string[], add: number, del: number) => `
    <div class="lane" data-lane="${agent}">
      <div class="lane-head">${ic(agent, cls)}${name}<small class="lane-t num">0:00</small></div>
      <div class="lane-bar"><i></i></div>
      <ul class="m-steps">${steps.map((s) => step('file', s)).join('')}</ul>
      <div class="lane-foot"><span class="add num">+${add}</span><span class="del num">−${del}</span><span>lane/${agent}-speed</span><span class="keep">Keep this one</span></div>
    </div>`;
  const el = h(`<section class="tw-scene"><div class="race">
      <div class="race-head">${ic('flag')}<b>Race</b> · Make the release page load faster</div>
      ${lane('claude', 'Claude Code', 'claude', ['Profiled the first paint', 'Deferred the hero picture', 'Preloaded both fonts', 'Ran the build', 'Measured again: 1.1 s'], 184, 52)}
      ${lane('codex', 'Codex', '', ['Read the page and its assets', 'Split the hero script', 'Inlined the critical styles', 'Ran the build', 'Measured again: 1.3 s'], 236, 71)}
    </div></section>`);
  const lanes = [...el.querySelectorAll<HTMLElement>('.lane')];
  const speeds = [1.32, 1.08];
  return {
    el,
    busy: (u) => u < 0.78,
    render(u) {
      lanes.forEach((ln, k) => {
        const p = clamp(seg(u, 0.02, 0.8) * speeds[k], 0, 1);
        ln.querySelector<HTMLElement>('.lane-bar i')!.style.setProperty('--p', p.toFixed(3));
        const n = Math.ceil(p * 5);
        ln.querySelectorAll<HTMLElement>('.m-steps li').forEach((li, i) => (li.style.opacity = i < n ? '1' : '0.0'));
        const secs = Math.round(p * (k ? 260 : 212));
        ln.querySelector('.lane-t')!.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
        ln.querySelector<HTMLElement>('.keep')!.toggleAttribute('data-on', p >= 1);
      });
    },
  };
}

function widget(): Scene {
  const rows: [string, number][] = [
    ['/api/chats', 412],
    ['/api/files', 268],
    ['/api/limits', 190],
    ['/api/search', 144],
    ['/api/hello', 31],
  ];
  const el = h(`<section class="tw-scene"><div class="tw-col">
      <div class="m-user">Which endpoints got slower this week?</div>
      <div class="m-text">Five endpoints, by p95 latency over the last seven days:</div>
      <div class="widget">
        <div class="widget-head">p95 latency by endpoint <span class="seg-mini"><span>24 h</span><span class="on">7 days</span></span></div>
        <div class="wbars">${rows
          .map(([n, v]) => `<div class="wbar"><code>${n}</code><span class="track"><i style="--v:${(v / 440).toFixed(3)}"></i></span><span class="v num" data-v="${v}">0 ms</span></div>`)
          .join('')}</div>
      </div>
      <div class="m-text dim after">The chats endpoint doubled after Tuesday's change to paging. I can look at that next.</div>
    </div></section>`);
  const bars = [...el.querySelectorAll<HTMLElement>('.wbar')];
  const after = el.querySelector<HTMLElement>('.after')!;
  return {
    el,
    busy: (u) => u < 0.6,
    render(u) {
      bars.forEach((b, i) => {
        const g = ease.settle(seg(u, 0.08 + i * 0.05, 0.5 + i * 0.05));
        b.querySelector<HTMLElement>('.track i')!.style.setProperty('--g', g.toFixed(3));
        const v = b.querySelector<HTMLElement>('.v')!;
        v.textContent = `${Math.round(Number(v.dataset.v) * g)} ms`;
      });
      const f = seg(u, 0.62, 0.75);
      after.style.opacity = String(f);
    },
  };
}

function phone(): Scene {
  const el = h(`<section class="tw-scene"><div class="tw-col" style="opacity:.42">
      <div class="m-user">Make the release page load faster. Keep the design as it is.</div>
      <div class="m-worked">${ic('check')}Worked <b class="num">4m 12s</b> · 23 steps</div>
      <div class="m-text">The hero picture now loads after the first paint, and the two fonts are preloaded.</div>
    </div></section>`);
  const ph = h(`<div class="tw-phone"><div class="phone-screen">
      <div class="phone-island"></div>
      <div class="phone-time num">7:42</div>
      <div class="phone-date">Saturday, 12 December</div>
      <div class="notes">
        <div class="note"><div class="note-head"><span class="app">${markSvg()}</span>Devpilot<small>now</small></div><b>Release page</b>Done · Worked 4m 12s · 6 files changed</div>
        <div class="note wait"><div class="note-head"><span class="app">${markSvg()}</span>Devpilot<small>now</small></div><b>Fix flaky tests</b>Codex wants to run <span style="font-family:var(--mono);font-size:11px">pnpm test</span><div class="acts"><span>Allow once</span><span>Deny</span></div></div>
        <div class="note"><div class="note-head"><span class="app">${markSvg()}</span>Devpilot<small>2m ago</small></div><b>Migrate the store</b>Moved to Work at the 5-hour limit, and carried on</div>
      </div>
    </div></div>`);
  const notes = [...ph.querySelectorAll<HTMLElement>('.note')].reverse();
  return {
    el,
    extras: [ph],
    render(u) {
      const r = ease.settle(seg(u, 0.0, 0.35));
      ph.style.transform = `translateY(${((1 - r) * 110).toFixed(2)}%) rotate(${((1 - r) * 4).toFixed(2)}deg)`;
      notes.forEach((n, i) => {
        const f = ease.settle(seg(u, 0.3 + i * 0.16, 0.46 + i * 0.16));
        n.style.opacity = String(f);
        n.style.transform = `translateY(${((1 - f) * -14).toFixed(1)}px) scale(${(0.96 + f * 0.04).toFixed(3)})`;
      });
    },
  };
}

function accounts(): Scene {
  const el = h(`<section class="tw-scene"><div class="tw-col">
      <div class="m-user">Carry on with the migration while I'm out.</div>
      <div class="m-worked">${ic('check')}Worked <b class="num">1h 52m</b> · 140 steps</div>
      <div class="limit-card">${ic('flag', 'mk')}<span class="t">5-hour limit reached on Main<small class="lc">Choose where this chat goes on</small></span><span class="go">Continue with Work</span></div>
      <div class="m-text dim cont">Moved to Work. Context 696k → 19.6k. The migration goes on from step 14.</div>
    </div></section>`);
  const row = (name: string, plan: string, a: number, b: number, cur = false) => `
    <div class="acs-row${cur ? ' cur' : ''}" data-acct="${name}"><span class="n">${name}<small>${plan}</small></span>
      <span class="col"><span class="num" data-f="${a}">0%</span><span class="meter"><i style="--p:0" data-p="${a}"></i></span></span>
      <span class="col"><span class="num" data-f="${b}">0%</span><span class="meter"><i style="--p:0" data-p="${b}"></i></span></span>
      <span class="chk i">${ICONS.check}</span></div>`;
  const menu = h(`<div class="acs">
      <div class="acs-head"><span></span><span>5 hours</span><span>Week</span><span></span></div>
      <div class="acs-sec">${ic('claude')}Claude Code</div>
      ${row('Main', 'Max', 100, 61, true)}
      ${row('Work', 'Max', 12, 34)}
      ${row('Side', 'Pro', 48, 88)}
      <div class="acs-sec">${ic('codex')}Codex</div>
      ${row('Personal', 'Plus', 30, 20)}
    </div>`);
  const fills = [...menu.querySelectorAll<HTMLElement>('.meter i')];
  const figs = [...menu.querySelectorAll<HTMLElement>('[data-f]')];
  const rows = [...menu.querySelectorAll<HTMLElement>('.acs-row')];
  const cont = el.querySelector<HTMLElement>('.cont')!;
  const lc = el.querySelector<HTMLElement>('.lc')!;
  const go = el.querySelector<HTMLElement>('.go')!;
  return {
    el,
    extras: [menu],
    render(u) {
      const o = ease.settle(seg(u, 0.02, 0.2));
      menu.style.opacity = String(o);
      menu.style.transform = `translateY(${((1 - o) * 10).toFixed(1)}px) scale(${(0.96 + o * 0.04).toFixed(3)})`;
      const g = ease.settle(seg(u, 0.1, 0.5));
      fills.forEach((f) => {
        const p = (Number(f.dataset.p) / 100) * g;
        f.style.setProperty('--p', p.toFixed(3));
        const m = f.parentElement!;
        m.dataset.level = p >= 0.999 ? 'full' : p > 0.8 ? 'high' : '';
      });
      figs.forEach((f) => (f.textContent = `${Math.round(Number(f.dataset.f) * g)}%`));
      const moved = u > 0.64;
      rows[0].classList.toggle('cur', !moved);
      rows[1].classList.toggle('cur', moved);
      rows[1].classList.toggle('hl', u > 0.52 && u < 0.7);
      lc.textContent = moved ? 'Continuing with Work' : 'Choose where this chat goes on';
      go.style.opacity = moved ? '0' : '1';
      cont.style.opacity = String(seg(u, 0.68, 0.8));
    },
  };
}

function appearance(): Scene {
  const names = ['ember', 'tide', 'moss', 'dusk', 'ink'];
  const el = h(`<section class="tw-scene"><div class="tw-col" style="opacity:.5">
      <div class="m-user">Make the sidebar a little warmer, and the code blocks quieter.</div>
      <div class="m-worked">${ic('check')}Worked <b class="num">38s</b> · 4 steps · <span>styles.css</span></div>
      <div class="m-text">Your stylesheet is applied. It stays across updates; start with --original for Devpilot's own look.</div>
    </div></section>`);
  const panel = h(`<div class="appear">
      <h4>Appearance</h4>
      <div class="swatches">${names.map((n) => `<span class="swatch" data-p="${n}"></span>`).join('')}</div>
      <div class="slider"><div class="row"><span>Amount</span><span class="num va">70%</span></div><div class="tr" style="--p:.7"><i></i><b></b></div></div>
      <div class="slider"><div class="row"><span>Speed</span><span class="num vs">40%</span></div><div class="tr" style="--p:.4"><i></i><b></b></div></div>
      <div class="slider"><div class="row"><span>Reacts to sends</span><span>On</span></div></div>
    </div>`);
  el.append(panel);
  const sw = [...panel.querySelectorAll<HTMLElement>('.swatch')];
  for (const s of sw) {
    const c = fieldCanvas(48, 48, FIELD_PALETTES[s.dataset.p!], { cell: 3, seed: 5, lift: 0.5, reach: 1.3 });
    s.append(c);
  }
  const at = (u: number) => (u < 0.25 ? 0 : u < 0.5 ? 1 : u < 0.75 ? 2 : 3);
  const trA = panel.querySelectorAll<HTMLElement>('.tr')[0];
  const trS = panel.querySelectorAll<HTMLElement>('.tr')[1];
  const va = panel.querySelector<HTMLElement>('.va')!;
  const vs = panel.querySelector<HTMLElement>('.vs')!;
  return {
    el,
    palette: (u) => names[at(u)],
    render(u) {
      const k = at(u);
      sw.forEach((s, i) => s.classList.toggle('on', i === k));
      const a = 0.55 + 0.3 * Math.sin(u * Math.PI);
      const sp = 0.3 + 0.35 * seg(u, 0.4, 0.9, 'inOutSine');
      trA.style.setProperty('--p', a.toFixed(3));
      trS.style.setProperty('--p', sp.toFixed(3));
      va.textContent = `${Math.round(a * 100)}%`;
      vs.textContent = `${Math.round(sp * 100)}%`;
    },
  };
}

/** The dither veil over the stage: cells of the sheet's colour cover in Bayer order, then lift. */
function veil(canvas: HTMLCanvasElement, color = '#19191c', cell = 8) {
  const g = canvas.getContext('2d')!;
  let w = 0;
  let hh = 0;
  const size = () => {
    w = canvas.width = Math.ceil(canvas.clientWidth / cell);
    hh = canvas.height = Math.ceil(canvas.clientHeight / cell);
  };
  const draw = (cover: number) => {
    if (!w) size();
    g.clearRect(0, 0, w, hh);
    if (cover <= 0) return;
    g.fillStyle = color;
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) if (bayer4(x, y) < cover) g.fillRect(x, y, 1, 1);
  };
  let raf = 0;
  return (swap: () => void) => {
    cancelAnimationFrame(raf);
    const t0 = performance.now();
    let swapped = false;
    const tick = (now: number) => {
      const t = now - t0;
      if (t < 90) draw(t / 90);
      else {
        if (!swapped) {
          swapped = true;
          swap();
        }
        draw(1 - clamp((t - 110) / 150, 0, 1));
      }
      if (t < 270) raf = requestAnimationFrame(tick);
      else draw(0);
    };
    raf = requestAnimationFrame(tick);
  };
}

export function initTour(section: HTMLElement) {
  const win = section.querySelector<HTMLElement>('.tour-window')!;
  const stageBox = section.querySelector<HTMLElement>('.tour-stage')!;
  const items = [...section.querySelectorAll<HTMLElement>('.tour-steps li')];
  win.innerHTML = chrome();
  const holder = win.querySelector<HTMLElement>('.tw-scenes')!;
  const memory = projectMemory();
  const phoneScene = phone();
  const scenes: Scene[] = [conversation(), race(), memory, widget(), phoneScene, accounts(), appearance()];
  for (const s of scenes) {
    holder.append(s.el);
    for (const x of s.extras ?? []) {
      x.style.visibility = 'hidden';
      win.append(x);
    }
  }
  const send = win.querySelector<HTMLElement>('.tw-send')!;
  const ph = win.querySelector<HTMLElement>('.tw-composer .ph')!;
  const spin = win.querySelector<HTMLElement>('[data-row="0"] .tw-spin')!;
  const title = win.querySelector<HTMLElement>('.tw-title')!;
  const titles = ['Release page', 'Race · release page', 'Checkout', 'Slow endpoints', 'Release page', 'Migrate the store', 'Customize Devpilot'];

  // the field under the composer, one canvas per palette, crossfaded
  const field = win.querySelector<HTMLElement>('.tw-field')!;
  const fw = 880;
  const fh = 404;
  const layers: Record<string, HTMLCanvasElement> = {};
  const addLayer = (name: string) => {
    if (layers[name]) return layers[name];
    const c = fieldCanvas(fw, fh, FIELD_PALETTES[name], { cell: 4, seed: 9, lift: 0.12 });
    c.style.opacity = '0';
    field.append(c);
    return (layers[name] = c);
  };
  let shownPalette = '';
  const showPalette = (name: string) => {
    if (name === shownPalette) return;
    shownPalette = name;
    addLayer(name);
    for (const [n, c] of Object.entries(layers)) c.style.opacity = n === name ? '1' : '0';
  };
  showPalette('ember');

  // fit the window to the stage
  const fit = () => {
    const r = stageBox.getBoundingClientRect();
    // a narrow screen shows only the conversation's column (the sidebar and the margins go), so
    // its words stay readable; VIEW_W of the window around the stage's centre fills the width
    const crop = r.width < 720;
    const viewW = crop ? VIEW_W : WIN_W;
    const centre = crop ? SIDE_W + (WIN_W - SIDE_W) / 2 : WIN_W / 2;
    const s = Math.min(r.width / viewW, r.height / WIN_H, 1.2);
    win.style.setProperty('--s', s.toFixed(4));
    win.style.setProperty('--dx', `${(-(centre - WIN_W / 2) * s).toFixed(1)}px`);
    win.toggleAttribute('data-crop', crop);
  };
  new ResizeObserver(fit).observe(stageBox);
  fit();

  const swap = veil(win.querySelector<HTMLCanvasElement>('.tw-veil')!);
  let cur = -1;
  const show = (i: number) => {
    scenes.forEach((s, k) => {
      s.el.classList.toggle('on', k === i);
      for (const x of s.extras ?? []) x.style.visibility = k === i ? 'visible' : 'hidden';
    });
    win.toggleAttribute('data-memory', scenes[i] === memory);
    title.textContent = titles[i];
  };

  let wasBusy: boolean | null = null;
  const render = (p: number) => {
    const f = clamp(p, 0, 0.9999) * scenes.length;
    const i = Math.floor(f);
    const u = clamp((f - i) * 1.08, 0, 1);
    if (i !== cur) {
      const first = cur < 0;
      cur = i;
      items.forEach((li, k) => li.classList.toggle('on', k === i));
      if (first || reducedMotion()) show(i);
      else swap(() => show(i));
    }
    items[i].style.setProperty('--u', u.toFixed(3));
    const s = scenes[i];
    s.render(u);
    const busy = s.busy?.(u) ?? false;
    if (busy !== wasBusy) {
      wasBusy = busy;
      send.classList.toggle('stop', busy);
      send.innerHTML = `<span class="i">${busy ? ICONS.stop : ICONS.arrowUp}</span>`;
      ph.textContent = busy ? 'Queue a follow-up' : 'Ask for a follow-up';
    }
    spin.style.visibility = busy || s === phoneScene ? 'visible' : 'hidden';
    showPalette(s.palette?.(u) ?? 'ember');
  };
  scrollClock(section, render, { start: [0, 0], end: [1, 1] });

  // the step titles jump to their step
  items.forEach((li, k) =>
    li.querySelector('button')!.addEventListener('click', () => {
      const top = section.getBoundingClientRect().top + window.scrollY;
      const run = section.offsetHeight - window.innerHeight;
      window.scrollTo({ top: top + ((k + 0.25) / scenes.length) * run, behavior: reducedMotion() ? 'instant' : 'smooth' });
    }),
  );
  // warm the other palettes when the page is idle
  setTimeout(() => ['tide', 'moss', 'dusk'].forEach((n, i) => setTimeout(() => addLayer(n), 400 * i)), 2500);
}
