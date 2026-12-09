/** The dark sections: their pixel edges, the fleet, the phone, and the last word under a dithered sky. */
import { NIGHT, clamp, dissolveOrder, drawDots, drawEdge, ease, inView, makeCanvas, maskedLayer, paintCumulus, reducedMotion, sampleCells, scrollClock, seg } from '@devpilot/cines';
import { fieldCanvas, FIELD_PALETTES } from './field';
import { ICONS, markSvg } from './icons';
import { DPR, later, paintInto } from './paint';

const ic = (name: string, cls = '') => `<span class="i ${cls}">${ICONS[name] ?? ''}</span>`;

// ── edges: the dark cut out of the paper in whole cells, drifting a little with the scroll ──

export function initEdges() {
  document.querySelectorAll<HTMLCanvasElement>('canvas.edge').forEach((c, n) => {
    const top = c.classList.contains('edge-top');
    const g = c.getContext('2d')!;
    const cell = 8;
    let phase = -1;
    const draw = (p: number) => {
      const w = Math.ceil(c.clientWidth / cell) * cell;
      const h = c.clientHeight;
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
        phase = -1;
      }
      const ph = Math.round(p * 18);
      if (ph === phase) return;
      phase = ph;
      drawEdge(g, w, h, { cell, ink: '#0e0e0f', solid: top ? 'bottom' : 'top', seed: 11 + n * 7, phase: ph });
    };
    draw(0);
    scrollClock(c, (p) => draw(p));
    new ResizeObserver(() => {
      phase = -1;
      draw(0);
    }).observe(c);
  });
}

// ── the fleet ──

export function initFleet(section: HTMLElement) {
  const stage = section.querySelector<HTMLElement>('.fleet-stage')!;
  const row = (state: 'work' | 'done' | 'fail', title: string, time: string) =>
    `<div class="frow ${state}" data-state="${state}"><span class="st">${state === 'work' ? '<span class="tw-spin"></span>' : state === 'fail' ? ic('x') : ic('check')}</span><span class="t">${title}</span><small>${time}</small></div>`;
  stage.innerHTML = `
    <svg class="fwires" aria-hidden="true"></svg>
    <div class="fgroup" style="left:0;top:20px">
      <div class="fgroup-h"><span class="av"><span>${ic('claude', 'claude')}</span><span>${ic('claude')}</span><span>${ic('claude')}</span></span>Release page<small>4 sub-agents</small></div>
      ${row('done', 'Profile the first paint', '1m 12s')}${row('work', 'Defer the hero picture', '2m 40s')}${row('work', 'Preload the fonts', '58s')}${row('done', 'Measure again', '24s')}
    </div>
    <div class="fgroup" style="left:20px;top:250px">
      <div class="fgroup-h"><span class="av"><span>${ic('codex')}</span><span>${ic('codex')}</span></span>Migrate the store<small>3 sub-agents</small></div>
      ${row('done', 'Read the old schema', '3m 02s')}${row('fail', 'Run migration step 3', '41s')}${row('work', 'Write the rollback', '1m 30s')}
    </div>
    <div class="fgroup" style="left:60px;top:430px">
      <div class="fgroup-h"><span class="av"><span>${ic('opencode')}</span><span>${ic('opencode')}</span></span>Docs pass<small>2 sub-agents</small></div>
      ${row('work', 'Rewrite the install guide', '6m 18s')}
    </div>
    <div class="away" style="right:0;top:60px">
      <div class="away-h">While you were away<small class="num">7h 20m</small><span class="x">Dismiss</span></div>
      <div class="away-row wait">${ic('codex')}<div><b>Fix flaky tests</b><span>Waiting for you · 1 permission</span></div></div>
      <div class="away-row fail">${ic('codex')}<div><b>Migrate the store</b><span>Step 3 failed · moved to Work</span></div></div>
      <div class="away-row">${ic('claude', 'claude')}<div><b>Release page</b><span>3 turns finished · 6 files changed</span></div></div>
      <div class="away-row">${ic('opencode')}<div><b>Docs pass</b><span>Still working · 2 reports</span></div></div>
    </div>
    <div class="fphone" style="right:70px;top:400px">
      <div class="note-head"><span class="app" style="background:#141414;color:#fff;width:18px;height:18px;border-radius:5px;display:grid;place-items:center"><span style="width:10px;height:10px;display:block">${markSvg()}</span></span>Devpilot<small>now</small></div>
      <b>Migrate the store</b><p>Codex: migration step 3 failed. The rollback is written; tests are next.</p>
    </div>`;
  // wires from each group to the card
  const svg = stage.querySelector<SVGSVGElement>('.fwires')!;
  const wire = () => {
    const sr = stage.getBoundingClientRect();
    const away = stage.querySelector('.away')!.getBoundingClientRect();
    svg.innerHTML = [...stage.querySelectorAll('.fgroup')]
      .map((gEl, i) => {
        const r = gEl.getBoundingClientRect();
        const x0 = r.right - sr.left;
        const y0 = r.top - sr.top + 26;
        const x1 = away.left - sr.left;
        const y1 = away.top - sr.top + 60 + i * 56;
        const mx = (x0 + x1) / 2;
        return `<path d="M${x0},${y0} C${mx},${y0} ${mx},${y1} ${x1},${y1}"/>`;
      })
      .join('');
  };
  new ResizeObserver(wire).observe(stage);

  // the scroll moves the cards apart a little, and the work moves on
  const groups = [...stage.querySelectorAll<HTMLElement>('.fgroup')];
  const away = stage.querySelector<HTMLElement>('.away')!;
  const phone = stage.querySelector<HTMLElement>('.fphone')!;
  const rows = [...stage.querySelectorAll<HTMLElement>('.frow[data-state="work"]')];
  const awayRows = [...away.querySelectorAll<HTMLElement>('.away-row')];
  const narrow = () => window.innerWidth < 900;
  scrollClock(
    section,
    (p) => {
      if (narrow()) return;
      groups.forEach((g, i) => (g.style.transform = `translate3d(${((0.5 - p) * (20 + i * 14)).toFixed(1)}px, ${((0.5 - p) * (40 - i * 22)).toFixed(1)}px, 0)`));
      away.style.transform = `translate3d(0, ${((0.5 - p) * -50).toFixed(1)}px, 0)`;
      const f = ease.settle(seg(p, 0.42, 0.56));
      phone.style.opacity = String(f);
      phone.style.transform = `translate3d(0, ${((1 - f) * 26 + (0.5 - p) * -80).toFixed(1)}px, 0) rotate(${((1 - f) * 3).toFixed(2)}deg)`;
      rows.forEach((r, i) => {
        const done = p > 0.38 + i * 0.05;
        if (r.dataset.done === String(done)) return;
        r.dataset.done = String(done);
        r.classList.toggle('work', !done);
        r.classList.toggle('done', done);
        r.querySelector('.st')!.innerHTML = done ? ic('check') : '<span class="tw-spin"></span>';
      });
      awayRows.forEach((r, i) => {
        const f2 = ease.settle(seg(p, 0.22 + i * 0.05, 0.36 + i * 0.05));
        r.style.opacity = String(f2);
        r.style.transform = `translateY(${((1 - f2) * 10).toFixed(1)}px)`;
      });
    },
    { start: [0, 1], end: [1, 0] },
  );

  // the ground: the app's dither field, cool and low
  const ground = section.querySelector<HTMLCanvasElement>('.fleet-ground')!;
  inView(
    section,
    () =>
      later(() => {
        const r = section.getBoundingClientRect();
        const w = Math.round(r.width);
        const h = Math.round(r.height);
        const c = fieldCanvas(w, h, FIELD_PALETTES.tide, { cell: 5, seed: 21 });
        ground.width = w;
        ground.height = h;
        ground.getContext('2d')!.drawImage(c, 0, 0);
        ground.animate([{ opacity: 0 }, { opacity: 0.9 }], { duration: 900, easing: 'ease-out' });
      }),
    { margin: '600px 0px' },
  );
}

// ── the phone ──

export function initPhone(section: HTMLElement) {
  const holder = section.querySelector<HTMLElement>('.phone-holder')!;
  holder.innerHTML = `<div class="tw-phone"><div class="phone-screen app-screen">
      <div class="phone-island"></div>
      <div class="app-top"><b>Chats</b>${ic('search')}</div>
      <div class="app-live">
        <div class="h">${ic('claude', 'claude')}<b style="font-weight:560">Release page</b><small style="margin-left:auto;color:#75746f" class="num">4:12</small></div>
        <div style="margin-top:6px;color:#a9a8a3;font-size:12px"><span class="shine">Editing 3 files</span> · 23 steps</div>
        <div class="cells"><i class="on"></i><i class="on"></i><i class="on"></i><i class="now"></i><i></i><i></i></div>
      </div>
      <div class="app-list">
        <div class="app-row wait">${ic('codex')}<div><b>Fix flaky tests</b><span>Waiting: run pnpm test?</span></div><small>now</small></div>
        <div class="app-row">${ic('claude', 'claude')}<div><b>Migrate the store</b><span>Moved to Work, carried on</span></div><small>2m</small></div>
        <div class="app-row">${ic('opencode')}<div><b>Docs pass</b><span>2 sub-agents working</span></div><small>14m</small></div>
        <div class="app-row">${ic('codex')}<div><b>Review PR 412</b><span>Done · 2 findings</span></div><small>Mon</small></div>
      </div>
      <div class="app-bar">New chat<span class="k">${ic('arrowUp')}</span></div>
    </div></div>`;
  const ph = holder.querySelector<HTMLElement>('.tw-phone')!;
  if (!reducedMotion()) {
    holder.addEventListener('pointermove', (e) => {
      const r = holder.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      ph.style.setProperty('--ry', `${(x * 16).toFixed(2)}deg`);
      ph.style.setProperty('--rx', `${(-y * 12).toFixed(2)}deg`);
    });
    holder.addEventListener('pointerleave', () => {
      ph.style.setProperty('--ry', '0deg');
      ph.style.setProperty('--rx', '0deg');
    });
    scrollClock(section, (p) => {
      if (holder.matches(':hover')) return;
      ph.style.setProperty('--rx', `${((0.5 - p) * 14).toFixed(2)}deg`);
      ph.style.setProperty('--ry', `${((p - 0.5) * -10).toFixed(2)}deg`);
    });
  }
  // night over the mountains, painted when it comes near
  const canvas = section.querySelector<HTMLCanvasElement>('.phone-paint')!;
  inView(
    section,
    () =>
      later(() => {
        // on a narrow screen the words stand where the moon would: it rises at the far side instead
        const spec = section.clientWidth < 720 && NIGHT.light ? { ...NIGHT, light: { ...NIGHT.light, x: 0.86, y: 0.08 } } : NIGHT;
        const c = paintInto(section, spec, Math.min(DPR(), 1.25));
        canvas.width = c.width;
        canvas.height = c.height;
        canvas.getContext('2d')!.drawImage(c, 0, 0);
        canvas.animate([{ opacity: 0 }, { opacity: 0.95 }], { duration: 900, easing: 'ease-out' });
      }),
    { margin: '800px 0px' },
  );
}

// ── the last word: cumulus in ivory dots that resolve as it comes into view ──

/** The box the words and buttons of `el` really cover (a block is as wide as its column, its text is not). */
function inkBox(el: HTMLElement) {
  let l = Infinity, t = Infinity, rr = -Infinity, b = -Infinity;
  for (const child of el.children) {
    const range = document.createRange();
    range.selectNodeContents(child);
    for (const q of range.getClientRects()) {
      if (!q.width || !q.height) continue;
      l = Math.min(l, q.left);
      t = Math.min(t, q.top);
      rr = Math.max(rr, q.right);
      b = Math.max(b, q.bottom);
    }
  }
  if (!isFinite(l)) return el.getBoundingClientRect();
  return { left: l, top: t, width: rr - l, height: b - t };
}

export function initFinal(section: HTMLElement) {
  const canvas = section.querySelector<HTMLCanvasElement>('.final-clouds')!;
  inView(
    section,
    () =>
      later(() => {
        const scale = Math.min(DPR(), 1.5);
        const r = section.getBoundingClientRect();
        const W = Math.round(r.width * scale);
        const H = Math.round(r.height * scale);
        const cell = Math.max(3, Math.round(4 * scale));
        const src = makeCanvas(W, H);
        paintCumulus(src.getContext('2d')!, W, H, 7, { base: 0.92, ink: '#000', light: '#ffffff' });
        const grid = sampleCells(src, cell);
        canvas.width = W;
        canvas.height = H;
        const g = canvas.getContext('2d')!;
        // the words stay on dark ink: an ellipse round the title, the buttons and the small print
        const inner = inkBox(section.querySelector<HTMLElement>('.final-inner')!);
        const cx = (inner.left + inner.width / 2 - r.left) / r.width;
        const cy = (inner.top + inner.height / 2 - r.top) / r.height;
        const rx = Math.min(0.62, (inner.width / 2) / r.width + 0.1);
        const ry = (inner.height / 2) / r.height + 0.12;
        const tone = (l: number, x: number, y: number) => {
          const dx = (x / grid.cols - cx) / rx;
          const dy = (y / grid.rows - cy) / ry;
          const d = Math.sqrt(dx * dx + dy * dy);
          const hole = clamp((1.4 - d) / 0.5, 0, 1);
          return l * (1 - hole) * 1.15;
        };
        const dots = makeCanvas(W, H);
        const dg = dots.getContext('2d')!;
        dg.putImageData(drawDots(dg.createImageData(W, H), grid, { ink: '#f2f1ee', dot: cell - 1, tone, alpha: 190 }), 0, 0);
        if (reducedMotion()) {
          g.drawImage(dots, 0, 0);
          return;
        }
        const layer = maskedLayer(canvas, dots, cell);
        layer.setOrder(dissolveOrder(layer.cols, layer.rows, { from: [0.5, 1], seed: 13, spread: 0.45 }));
        const t0 = performance.now();
        const step = (now: number) => {
          const u = clamp((now - t0) / 1600, 0, 1);
          layer.at(ease.inOutSine(u));
          if (u < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    { threshold: 0.15 },
  );
  scrollClock(section, (p) => (canvas.style.transform = `translate3d(0, ${((p - 0.5) * 60).toFixed(1)}px, 0) scaleY(1.06)`));
}
