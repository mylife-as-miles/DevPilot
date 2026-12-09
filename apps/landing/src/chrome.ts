/** What stays on screen: the nav pill, the release toast, the floating download key; and the reveals. */
import { clamp, ease, inView } from '@devpilot/cines';
import { markSvg } from './icons';
import { ago, OS_LABEL, type OS, type Release } from './release';

// ── the nav: a highlight that glides between links, and a tone that follows what lies under it ──

export function initNav() {
  const nav = document.querySelector<HTMLElement>('.nav')!;
  const pill = nav.querySelector<HTMLElement>('.nav-pill')!;
  const hl = document.createElement('i');
  hl.className = 'nav-hl';
  pill.prepend(hl);
  const targets = [...pill.querySelectorAll<HTMLElement>('.nav-links a, .nav-link-quiet')];
  const move = (a: HTMLElement | null) => {
    if (!a) return pill.removeAttribute('data-hl');
    const pr = pill.getBoundingClientRect();
    const r = a.getBoundingClientRect();
    if (!pill.hasAttribute('data-hl')) {
      // arriving: be there at once, then glide from link to link
      hl.style.transition = 'none';
      hl.style.setProperty('--hx', `${r.left - pr.left}px`);
      hl.style.setProperty('--hw', `${r.width}px`);
      void hl.offsetWidth;
      hl.style.transition = '';
    }
    hl.style.setProperty('--hx', `${r.left - pr.left}px`);
    hl.style.setProperty('--hw', `${r.width}px`);
    pill.setAttribute('data-hl', '');
  };
  targets.forEach((a) => {
    a.addEventListener('pointerenter', () => move(a));
    a.addEventListener('focus', () => move(a));
  });
  pill.addEventListener('pointerleave', () => move(null));
  pill.addEventListener('focusout', (e) => !pill.contains(e.relatedTarget as Node) && move(null));

  // the mark's cells blink in their own order on hover
  pill.querySelectorAll<SVGRectElement>('.nav-mark rect').forEach((r, i) => r.style.setProperty('--c', String(i)));

  // dark under the pill: the pill turns dark too
  const darks = [...document.querySelectorAll<HTMLElement>('.dark, .footer')];
  const sections = ['tour', 'changelog', 'download'].map((id) => document.getElementById(id)!);
  const links = [...pill.querySelectorAll<HTMLAnchorElement>('.nav-links a')];
  let raf = 0;
  const check = () => {
    raf = 0;
    const y = 38;
    const dark = darks.some((d) => {
      const r = d.getBoundingClientRect();
      return r.top <= y && r.bottom >= y;
    });
    nav.dataset.tone = dark ? 'dark' : 'light';
    const mid = window.innerHeight * 0.4;
    let cur = -1;
    sections.forEach((s, i) => {
      const r = s.getBoundingClientRect();
      if (r.top <= mid && r.bottom >= mid) cur = i;
    });
    links.forEach((a, i) => a.setAttribute('aria-current', String(i === cur)));
  };
  const schedule = () => (raf ||= requestAnimationFrame(check));
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  check();
}

// ── the toast: the release, then what is in it, rolling every few seconds ──

export function initToast(r: Release) {
  const el = document.querySelector<HTMLElement>('.toast')!;
  const sys = [r.win || r.zip ? 'Windows' : '', r.linux ? 'Linux' : '', r.mac ? 'macOS' : ''].filter(Boolean).join(' and ');
  const msgs = [
    [`Devpilot ${r.version} is out`, `${ago(r.published)} · ${sys}`],
    ['Built ahead', 'Rest on a chat and it opens in about 200 ms'],
    ['While you were away', 'One card for the hours you were gone'],
    ['Stop one agent', 'The rest of the turn runs on'],
  ];
  el.innerHTML = `<a class="toast-link" href="${r.page}" target="_blank" rel="noopener" aria-label="Release notes for Devpilot ${r.version}"></a>
    <div class="toast-in"><span class="toast-art">${markSvg()}</span><div class="toast-text">${msgs
      .map(([b, s], i) => `<div class="toast-msg" data-pos="${i ? 'next' : 'cur'}"><b>${b}</b><span>${s}</span></div>`)
      .join('')}</div></div>
    <button class="toast-x" type="button" aria-label="Dismiss"><span class="i"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></span></button>
    <span class="toast-bar"><i></i></span>`;
  const items = [...el.querySelectorAll<HTMLElement>('.toast-msg')];
  let k = 0;
  let timer = 0;
  const ms = 5200;
  el.style.setProperty('--toast-ms', `${ms}ms`);
  const roll = () => {
    if (el.matches(':hover') || document.hidden) return;
    const next = (k + 1) % items.length;
    items[k].dataset.pos = 'prev';
    items[next].dataset.pos = 'cur';
    const was = k;
    setTimeout(() => (items[was].dataset.pos = 'next'), 600);
    k = next;
  };
  const show = () => {
    el.setAttribute('data-on', '');
    timer = window.setInterval(roll, ms);
  };
  el.querySelector('.toast-x')!.addEventListener('click', () => {
    el.removeAttribute('data-on');
    clearInterval(timer);
    sessionStorage.setItem('dp-toast', 'off');
  });
  return () => {
    if (sessionStorage.getItem('dp-toast') !== 'off') setTimeout(show, 600);
  };
}

// ── the floating key: once the hero's buttons are gone, until the download section is in view ──

export function initFloat(os: OS) {
  const f = document.querySelector<HTMLElement>('.float-dl')!;
  f.setAttribute('aria-label', `Download Devpilot for ${OS_LABEL[os]}`);
  const hero = document.querySelector('.hero .cta-row')!;
  const blockers = ['#download', '#get', '.footer'].map((s) => document.querySelector(s)!);
  const toast = document.querySelector<HTMLElement>('.toast')!;
  let heroOut = false;
  const visible = new Set<Element>();
  const update = () => {
    const on = heroOut && visible.size === 0 && !document.documentElement.hasAttribute('data-intro');
    f.toggleAttribute('data-on', on);
    toast.toggleAttribute('data-away', on);
    // on a phone the toast belongs to the hero: past it, it would sit over the reading
    toast.toggleAttribute('data-past', heroOut);
  };
  new IntersectionObserver(([e]) => {
    heroOut = !e.isIntersecting && e.boundingClientRect.top < 0;
    update();
  }).observe(hero);
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) e.isIntersecting ? visible.add(e.target) : visible.delete(e.target);
    update();
  });
  blockers.forEach((b) => io.observe(b));
  return update;
}

// ── reveals: headings rise word by word, cards one after another ──

export function initReveals() {
  document.querySelectorAll<HTMLElement>('.h2, .h3:not(.qa *)').forEach((h) => {
    if (h.closest('.hero')) return;
    let n = 0;
    const walk = (node: Node) => {
      for (const child of [...node.childNodes]) {
        if (child.nodeType === Node.TEXT_NODE) {
          const parts = (child.textContent ?? '').split(/(\s+)/);
          const frag = document.createDocumentFragment();
          for (const p of parts) {
            if (!p) continue;
            if (/^\s+$/.test(p)) frag.append(p);
            else {
              const w = document.createElement('span');
              w.className = 'w';
              w.textContent = p;
              w.style.setProperty('--wi', String(n++));
              frag.append(w);
            }
          }
          child.replaceWith(frag);
        } else if (child.nodeType === Node.ELEMENT_NODE && (child as Element).tagName !== 'BR') walk(child);
      }
    };
    walk(h);
    h.setAttribute('data-words', '');
    inView(h, () => h.classList.add('in'), { threshold: 0.35 });
  });

  const groups: [string, string][] = [
    ['.steps3', '.step3'],
    ['.speed-panel', '.stat'],
    ['.plans', '.plan'],
    ['.tiles', '.tile'],
    ['.faq-list', '.qa'],
    ['.open', '.open-card'],
    ['.setup .cta-row', 'a'],
    ['.final-inner', '.cta-row'],
  ];
  for (const [holder, item] of groups) {
    document.querySelectorAll(holder).forEach((hEl) => {
      const els = [...hEl.querySelectorAll<HTMLElement>(item)];
      els.forEach((el, i) => {
        el.setAttribute('data-reveal', '');
        if (!el.style.getPropertyValue('--ri')) el.style.setProperty('--ri', String(i % 6));
        inView(el, () => el.classList.add('in'), { threshold: 0.12 });
      });
    });
  }
  document.querySelectorAll<HTMLElement>('.lede, .fleet-cap, .works, .dl-panel > .seg, .unlocked .sub').forEach((el) => {
    el.setAttribute('data-reveal', '');
    inView(el, () => el.classList.add('in'), { threshold: 0.2 });
  });
}

// ── speed: the figures count up and the bars fill as the panel comes into view ──

export function initSpeed() {
  const panel = document.querySelector<HTMLElement>('.speed-panel')!;
  panel.querySelectorAll<HTMLElement>('.checks li .ok').forEach((el, i) => el.style.setProperty('--ci', String(i)));
  const counters = [...panel.querySelectorAll<HTMLElement>('[data-count]')];
  counters.forEach((c) => (c.textContent = '0'));
  inView(
    panel,
    () => {
      panel.classList.add('in');
      const t0 = performance.now();
      const tick = (now: number) => {
        const u = clamp((now - t0) / 1500, 0, 1);
        const k = ease.outExpo(u);
        counters.forEach((c) => (c.textContent = String(Math.round(Number(c.dataset.count) * k))));
        if (u < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    { threshold: 0.25 },
  );
}
