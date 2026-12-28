/** The light sections after the tour: the cards you drag, the changelog, the download panel, the questions. */
import { bayer4, hexRgb, inView } from '@devpilot/cines';
import { CHANGELOG, FAQ, FEATURES, TILES, type Feature } from './content';
import { ICONS } from './icons';
import { sound } from './sound';
import { mb, type Release } from './release';

const ic = (name: string, cls = '') => `<span class="i ${cls}">${ICONS[name] ?? ''}</span>`;

// ── the cards ──

function mock(kind: Feature['mock']) {
  switch (kind) {
    case 'nav':
      return `<div class="mini navm"><div class="mini-h">${ic('search')}Messages<small>Ctrl+G</small></div><div class="mini-rows">
        <div class="mini-row"><span>Make the release page load…</span><small>9:12</small></div>
        <div class="mini-row on"><span>Keep the design as it is</span><small>9:14</small></div>
        <div class="mini-row"><span>Now the fonts</span><small>9:31</small></div>
        <div class="mini-row"><span>Run the tests again</span><small>10:02</small></div>
        <div class="mini-row"><span>Ship it</span><small>10:40</small></div></div>
        <div class="nav-rail"><i></i><i></i><i class="on"></i><i></i><i></i><i class="amber"></i><i></i><i></i></div></div>`;
    case 'until':
      return `<div class="mini"><div class="mini-h">${ic('loop')}/until pnpm test<small>3 of 8 rounds</small></div><div class="mini-rows">
        <div class="until-round"><span>Round 1</span><span class="dots"><i></i><i></i><i class="x"></i><i class="x"></i><i class="x"></i></span><small style="color:var(--red)">3 failed</small></div>
        <div class="until-round"><span>Round 2</span><span class="dots"><i></i><i></i><i></i><i></i><i class="x"></i></span><small style="color:var(--red)">1 failed</small></div>
        <div class="until-round"><span>Round 3</span><span class="dots"><i></i><i></i><i></i><i></i><i></i></span><small style="color:var(--green)">Passed</small></div></div></div>`;
    case 'race':
      return `<div class="mini"><div class="mini-h">${ic('flag')}Race<small>Speed up the page</small></div><div class="mini-rows">
        <div class="mini-lane">${ic('claude', 'claude')}<span class="tr"><i style="--p:.72;--q:1"></i></span><small>3:32</small></div>
        <div class="mini-lane">${ic('codex')}<span class="tr"><i style="--p:.58;--q:.86"></i></span><small>4:20</small></div></div>
        <div class="keys" style="margin-top:6px"><span>Keep this one</span><span>Compare</span></div></div>`;
    case 'lanes':
      return `<div class="mini"><div class="mini-h">${ic('branch')}Lanes<small>Lands cleanly</small></div>
        <svg class="branches" viewBox="0 0 230 110" aria-hidden="true">
          <path d="M14 100 V10" stroke="#a9a8a3"/><path d="M14 78 C14 62 60 62 60 46 V20" stroke="#7fe3e0"/><path d="M14 56 C14 40 110 40 110 24 V14" stroke="#ffb36b"/>
          <circle cx="14" cy="100" r="3.5" fill="#19191c" stroke="#a9a8a3"/><circle cx="60" cy="20" r="3.5" fill="#19191c" stroke="#7fe3e0"/><circle cx="110" cy="14" r="3.5" fill="#19191c" stroke="#ffb36b"/>
          <text x="70" y="24" fill="#ecebe6">lane/fix-tests</text><text x="120" y="18" fill="#ecebe6" dy="14">lane/docs</text><text x="24" y="104" fill="#a9a8a3">main</text>
        </svg></div>`;
    case 'deck':
      return `<div class="deck">
        <div class="mini"><div class="mini-h">${ic('codex')}Docs pass<small>Question</small></div></div>
        <div class="mini"><div class="mini-h">${ic('claude', 'claude')}Migrate the store<small>Plan</small></div></div>
        <div class="mini"><div class="mini-h">${ic('codex')}Fix flaky tests<small>1 of 3</small></div>
          <div class="mini-rows"><div class="mini-row on"><span>Run <code style="background:none;color:inherit;padding:0">pnpm test --run</code></span></div></div>
          <div class="keys"><span>Allow once<kbd>A</kbd></span><span>Deny<kbd>D</kbd></span></div></div></div>`;
    case 'ba':
      return `<div class="ba"><div class="ba-page"><i style="height:10px;width:40%"></i><i class="hero" style="height:46px"></i><i style="height:8px;width:70%"></i><i style="height:8px;width:55%"></i><i class="box" style="height:30px;width:46%;display:inline-block;margin-right:6px"></i><i style="height:30px;width:46%;display:inline-block"></i></div>
        <div class="ba-page after"><i style="height:10px;width:40%"></i><i class="hero" style="height:46px"></i><i style="height:8px;width:70%"></i><i style="height:8px;width:55%"></i><i class="box" style="height:30px;width:46%;display:inline-block;margin-right:6px"></i><i style="height:30px;width:46%;display:inline-block"></i></div>
        <div class="ba-handle"></div></div>`;
    case 'review':
      return `<div class="mini"><div class="mini-h">${ic('comment')}hero.ts<small>2 comments</small></div>
        <div class="diff"><div>  const art = heroArt(hero);</div><div class="d">- paint(hero, DAWN);</div><div class="a">+ later(() =&gt; paint(hero, DAWN));</div>
        <div class="comment">Keep this sync on a first visit.</div><div class="a">+ parallax(hero);</div><div class="comment later">And skip it under reduced motion.</div></div></div>`;
    case 'spare':
      return `<div class="mini"><div class="mini-h">${ic('battery')}Spare<small>1 message held</small></div><div class="mini-rows">
        <div class="mini-row on"><span>Write the changelog</span><small>held</small></div></div>
        <div style="margin-top:10px;display:grid;gap:6px;font-size:11px;color:#a9a8a3">
          <div style="display:flex;justify-content:space-between"><span>Work · week</span><span class="num">41% used · resets in 9h</span></div>
          <span class="meter"><i style="--p:.41"></i></span>
          <span>Sends when the unused week would expire</span></div></div>`;
  }
  return '';
}

export function initCards(section: HTMLElement) {
  const track = section.querySelector<HTMLElement>('.cards-track')!;
  track.innerHTML = FEATURES.map(
    (f) => `<article class="fcard"><div class="fcard-art" data-scene="${f.scene}" data-seed="${f.seed}">${mock(f.mock)}</div>
      <div class="fcard-body"><h3>${f.title}</h3><p>${f.text}</p></div></article>`,
  ).join('');
  const prev = section.querySelector<HTMLButtonElement>('.arrow[data-dir="-1"]')!;
  const next = section.querySelector<HTMLButtonElement>('.arrow[data-dir="1"]')!;
  const step = () => {
    const c = track.querySelector<HTMLElement>('.fcard')!;
    return c.getBoundingClientRect().width + 16;
  };
  const update = () => {
    prev.disabled = track.scrollLeft < 4;
    next.disabled = track.scrollLeft > track.scrollWidth - track.clientWidth - 4;
  };
  prev.addEventListener('click', () => track.scrollBy({ left: -step(), behavior: 'smooth' }));
  next.addEventListener('click', () => track.scrollBy({ left: step(), behavior: 'smooth' }));
  track.addEventListener('scroll', update, { passive: true });
  track.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') track.scrollBy({ left: step(), behavior: 'smooth' });
    if (e.key === 'ArrowLeft') track.scrollBy({ left: -step(), behavior: 'smooth' });
  });
  update();

  // drag with a mouse (touch scrolls natively); a throw carries on and settles on a card
  let down = false;
  let moved = 0;
  let x0 = 0;
  let s0 = 0;
  let v = 0;
  let lastX = 0;
  let lastT = 0;
  track.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    down = true;
    moved = 0;
    x0 = lastX = e.clientX;
    s0 = track.scrollLeft;
    lastT = performance.now();
    v = 0;
  });
  window.addEventListener('pointermove', (e) => {
    if (!down) return;
    const dx = e.clientX - x0;
    moved = Math.max(moved, Math.abs(dx));
    if (moved > 4) {
      track.classList.add('drag');
      track.scrollLeft = s0 - dx;
      const now = performance.now();
      v = (e.clientX - lastX) / Math.max(1, now - lastT);
      lastX = e.clientX;
      lastT = now;
    }
  });
  window.addEventListener('pointerup', () => {
    if (!down) return;
    down = false;
    if (moved > 4) {
      const w = step();
      const target = Math.round((track.scrollLeft - v * 260) / w) * w;
      track.classList.remove('drag');
      track.scrollTo({ left: target, behavior: 'smooth' });
    }
  });
  track.addEventListener('click', (e) => moved > 4 && e.preventDefault(), true);

  // the navigator card's lit mark walks the rail
  const rail = [...track.querySelectorAll<HTMLElement>('.nav-rail i')];
  const rows = [...track.querySelectorAll<HTMLElement>('.navm .mini-row')];
  let k = 2;
  inView(track, () => {
    setInterval(() => {
      if (document.hidden) return;
      k = (k + 1) % rows.length;
      rail.forEach((r, i) => r.classList.toggle('on', i === k));
      rows.forEach((r, i) => r.classList.toggle('on', i === k));
    }, 1600);
  });
}

// ── the changelog ──

export function initChangelog(section: HTMLElement) {
  const card = (e: (typeof CHANGELOG)[number]) => `<article class="logc"><div class="logc-head"><span class="logc-ico">${ic(e.icon)}</span><b>${e.title}</b><span class="v">${e.v}</span></div><p>${e.text}</p></article>`;
  const half = Math.ceil(CHANGELOG.length / 2);
  const rows = [CHANGELOG.slice(0, half), CHANGELOG.slice(half)];
  section.querySelectorAll<HTMLElement>('.marquee').forEach((m, i) => {
    const html = rows[i].map(card).join('');
    m.innerHTML = html + html.replace(/<article class="logc">/g, '<article class="logc" aria-hidden="true">');
    m.style.setProperty('--dur', `${rows[i].length * 9}s`);
  });
}

// ── download ──

function pixelIcon(t: (typeof TILES)[number]) {
  const [a, b] = t.colors.map(hexRgb);
  let rects = '';
  let n = 0;
  t.px.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (c !== '#') return;
      const f = y / 7;
      const useB = bayer4(x, y) < f;
      const [r, g, bl] = useB ? b : a;
      rects += `<rect x="${x}" y="${y}" width="1" height="1" fill="rgb(${r},${g},${bl})" style="--k:${n++}"/>`;
    }),
  );
  return `<svg viewBox="-0.5 -0.5 9 9" aria-hidden="true">${rects}</svg>`;
}

export function initDownload(section: HTMLElement, getRelease: () => Release) {
  const tiles = section.querySelector<HTMLElement>('.tiles')!;
  tiles.innerHTML = TILES.map((t) => `<div class="tile">${pixelIcon(t)}<b>${t.label}</b></div>`).join('');
  // hover: the pixels go out and come back in dither order
  tiles.querySelectorAll<HTMLElement>('.tile').forEach((tile) => {
    const rects = [...tile.querySelectorAll<SVGRectElement>('rect')];
    let busy = false;
    tile.addEventListener('pointerenter', () => {
      if (busy) return;
      busy = true;
      const order = rects.map((r) => {
        const x = Number(r.getAttribute('x'));
        const y = Number(r.getAttribute('y'));
        return bayer4(x, y);
      });
      rects.forEach((r, i) => setTimeout(() => r.style.setProperty('opacity', '0.15'), order[i] * 160));
      rects.forEach((r, i) => setTimeout(() => r.style.removeProperty('opacity'), 200 + order[i] * 200));
      setTimeout(() => (busy = false), 460);
    });
  });

  // installer or portable
  const seg = section.querySelector<HTMLElement>('.seg')!;
  const pill = seg.querySelector<HTMLElement>('.seg-pill')!;
  const btns = [...seg.querySelectorAll<HTMLButtonElement>('button')];
  const plan = section.querySelector<HTMLElement>('.plan')!;
  const place = (b: HTMLElement) => {
    pill.style.setProperty('--px', `${b.offsetLeft}px`);
    pill.style.setProperty('--pw', `${b.offsetWidth}px`);
  };
  const LISTS = {
    installer: ['Installs in one click, no admin prompt', 'Updates itself in the background', 'Keeps the PC awake while agents work'],
    portable: ['Unzip anywhere and run', 'Nothing installed, nothing in the registry', 'Keeps the PC awake while agents work'],
  };
  const set = (kind: 'installer' | 'portable', animate = true) => {
    btns.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.kind === kind)));
    place(btns.find((b) => b.dataset.kind === kind)!);
    const write = () => {
      const r = getRelease();
      const a = kind === 'installer' ? r.win : r.zip;
      plan.querySelector('.win-kind')!.textContent = kind === 'installer' ? 'one-click installer' : 'portable .zip';
      plan.querySelector('.win-btn')!.textContent = kind === 'installer' ? 'Download .exe' : 'Download .zip';
      const size = plan.querySelector<HTMLElement>('[data-size]')!;
      size.dataset.size = kind === 'installer' ? 'win' : 'zip';
      if (a) size.textContent = mb(a.size);
      const link = plan.querySelector<HTMLAnchorElement>('.btn-plan')!;
      link.dataset.dl = kind === 'installer' ? 'win' : 'zip';
      link.href = a?.url ?? r.page;
      plan.querySelector('.win-list')!.innerHTML = LISTS[kind].map((t) => `<li>${ic('check')}${t}</li>`).join('');
      plan.classList.remove('swap');
    };
    if (!animate) return write();
    plan.classList.add('swap');
    setTimeout(write, 180);
  };
  btns.forEach((b) => b.addEventListener('click', () => set(b.dataset.kind as 'installer' | 'portable')));
  seg.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const i = btns.findIndex((b) => b.getAttribute('aria-selected') === 'true');
    const n = btns[(i + (e.key === 'ArrowRight' ? 1 : btns.length - 1)) % btns.length];
    n.focus();
    set(n.dataset.kind as 'installer' | 'portable');
  });
  requestAnimationFrame(() => set('installer', false));
  new ResizeObserver(() => place(btns.find((b) => b.getAttribute('aria-selected') === 'true') ?? btns[0])).observe(seg);
}

// ── questions ──

export function initFaq(section: HTMLElement) {
  const list = section.querySelector<HTMLElement>('.faq-list')!;
  const link = (s: string) => s.replace(/release page/g, '<a href="https://github.com/mylife-as-miles/DevPilot/releases" target="_blank" rel="noopener">release page</a>');
  list.innerHTML = FAQ.map(
    (q, i) => `<div class="qa" data-reveal style="--ri:${i % 4}">
      <button class="qa-q" type="button" aria-expanded="false" aria-controls="qa-${i}" id="qq-${i}"><span class="n">Q.${String(i + 1).padStart(2, '0')}</span><span>${q.q}</span><span class="pm" aria-hidden="true"></span></button>
      <div class="qa-a" id="qa-${i}" role="region" aria-labelledby="qq-${i}"><div><p>${link(q.a)}</p></div></div></div>`,
  ).join('');
  list.querySelectorAll<HTMLElement>('.qa').forEach((qa, i) => {
    const b = qa.querySelector<HTMLButtonElement>('.qa-q')!;
    const a = qa.querySelector<HTMLElement>('.qa-a')!;
    const set = (open: boolean) => {
      qa.toggleAttribute('data-open', open);
      b.setAttribute('aria-expanded', String(open));
      a.inert = !open;
    };
    set(i === 0);
    b.addEventListener('click', () => set(!qa.hasAttribute('data-open')));
  });
}

// ── set up ──

/** The three small windows over the set-up paintings: sign-ins that check and land, a folder picker, a send. */
export function initSetup(section: HTMLElement) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const agents = section.querySelector<HTMLElement>('.ui-agents');
  const folder = section.querySelector<HTMLElement>('.ui-folder');
  const send = section.querySelector<HTMLElement>('.ui-send');

  if (agents) {
    const rows: [string, string, string][] = [
      ['claude', 'Claude Code', 'Signed in'],
      ['codex', 'Codex', 'Signed in'],
      ['opencode', 'OpenCode', 'Installed'],
    ];
    agents.innerHTML = `<div class="sglass signin">${rows
      .map(
        ([icon, name, word], i) => `<div class="signin-row" style="--si:${i}">${ic(icon, icon)}<span>${name}</span>
          <small><span class="chk">Checking</span><span class="done"><i class="ok"></i>${word}</span></small></div>`,
      )
      .join('')}</div>`;
    const card = agents.querySelector<HTMLElement>('.signin')!;
    const land = () => card.setAttribute('data-in', '');
    if (calm) land();
    else inView(agents, () => setTimeout(land, 350), { once: true, threshold: 0.6 });
  }

  if (folder) {
    const names = ['devpilot', 'site', 'api-server', 'notes'];
    folder.innerHTML = `<div class="sglass picker">
      <div class="picker-h">${ic('folder')}<span>Open folder</span><kbd>Ctrl O</kbd></div>
      <div class="picker-rows"><i class="picker-pill"></i>${names
        .map((n, i) => `<div class="picker-row" style="--pi:${i}"><span class="dir">~/code/</span><span>${n}</span></div>`)
        .join('')}</div>
      <div class="picker-foot">${ic('branch')}<span class="br"><b>main</b><b>lane/release-page</b></span></div></div>`;
    const pick = folder.querySelector<HTMLElement>('.picker')!;
    const step = folder.closest<HTMLElement>('.step3')!;
    // the pill walks to the row under the pointer, and leaves for the first one when it goes
    folder.querySelectorAll<HTMLElement>('.picker-row').forEach((row, i) =>
      row.addEventListener('pointerenter', () => pick.style.setProperty('--row', String(i))),
    );
    step.addEventListener('pointerleave', () => pick.style.setProperty('--row', '0'));
    step.addEventListener('pointerenter', () => pick.setAttribute('data-lane', ''));
    step.addEventListener('pointerleave', () => pick.removeAttribute('data-lane'));
  }

  if (send) {
    const words = 'Ship the release page';
    send.innerHTML = `<div class="send-demo"><span class="txt"></span><span class="caret"></span>
      <span class="k">${ic('arrowUp')}</span></div>
      <div class="sglass done-note">${ic('phone')}<span><b>Release page</b><small>Done · 23 steps · 3 files</small></span></div>`;
    const box = send.querySelector<HTMLElement>('.send-demo')!;
    const txt = box.querySelector<HTMLElement>('.txt')!;
    const note = send.querySelector<HTMLElement>('.done-note')!;
    let timers: number[] = [];
    let running = false;
    const at = (ms: number, f: () => void) => timers.push(window.setTimeout(f, ms));
    const play = () => {
      if (running) return;
      running = true;
      timers.forEach(clearTimeout);
      timers = [];
      note.removeAttribute('data-in');
      box.removeAttribute('data-sent');
      txt.textContent = '';
      [...words].forEach((_, i) => at(80 + i * 42, () => (txt.textContent = words.slice(0, i + 1))));
      const typed = 80 + words.length * 42 + 260;
      at(typed, () => box.setAttribute('data-press', ''));
      at(typed + 140, () => {
        box.removeAttribute('data-press');
        box.setAttribute('data-sent', '');
        sound.play('send');
      });
      at(typed + 1300, () => note.setAttribute('data-in', ''));
      at(typed + 1700, () => (running = false));
    };
    if (calm) {
      txt.textContent = words;
      note.setAttribute('data-in', '');
    } else {
      inView(send, play, { once: true, threshold: 0.6 });
      send.closest<HTMLElement>('.step3')!.addEventListener('pointerenter', () => {
        if (note.hasAttribute('data-in')) play();
      });
    }
  }
}
