/**
 * montage (90–108 s), owned by scenes-story.
 *
 * Everything else in Devpilot, on the beat. A ring of seventeen pixel icons (the website's line
 * icons drawn as dither cells) orbits round a card that holds one real capture, framed to its
 * feature's own rectangle. On every cut the ring steps one place, the feature's icon comes to the
 * front and lights, its capture resolves into the card in dither order and its name stands under
 * it. The long names come first, three beats each; then two beats each; a burst of one beat each at
 * the peak; then one calm last card. At 107.55 the ring folds into the centre, where the end card's
 * mark lights on 108.0.
 */
import { clamp, ease, lerp, seg } from '@devpilot/cines';
import { clip, type Clip } from '../clip';
import { el, type SceneCtx } from '../stage';
import { MONTAGE } from '../kit/story-plan';
import { FEATURE_ICON, pixelIcon } from '../kit/story-icons';
import { capKeys, storyCap } from '../kit/story-text';
import { dither } from '../kit/story-dither';
import { fieldLayer, fieldShade } from '../kit/story-field';
import { grain } from '../kit/story-grain';
import { regionOr, seqTime, type Rect } from '../kit/story-cam';
import { END } from '../kit/story-plan';
import '../css/story.css';

const CARD_C: [number, number] = [960, 446];
const CARD_MAX: [number, number] = [1040, 580];
const RING_C: [number, number] = [960, 466];
const RX = 830;
const RY = 352;
const ICON = 88;
const CAP_Y = 928;

export async function build(s: SceneCtx) {
  const { film } = s;
  const slots = MONTAGE.slots;
  const n = slots.length;
  el('div', 's-ink', s.root);
  const field = fieldLayer(s.root, { seed: 5 });
  fieldShade(s.root);
  film.el(field, { opacity: [[s.t0, 0], [s.t0 + 0.6, 0.62], [MONTAGE.fold[0], 0.62], [s.t1, 0.4]] });

  const back = el('div', 'layer', s.root);
  const cards = el('div', 'layer', s.root);
  const front = el('div', 'layer', s.root);

  // ── the ring's icons ──
  const icons = await Promise.all(slots.map((sl) => pixelIcon(FEATURE_ICON[sl.id] ?? 'bolt', { cells: 22, cell: 4 })));
  icons.forEach((c) => {
    c.className = 'm-icon';
    back.append(c);
  });

  // the ring's phase: one place per cut, settled on the cut's own clock
  const phase = (t: number) => {
    let p = 0;
    for (let i = 1; i < n; i++) {
      const a = slots[i].at;
      const d = Math.min(0.42, (slots[i].end - a) * 0.75);
      p += seg(t, a - 0.04, a - 0.04 + d, ease.settle);
    }
    return p;
  };

  film.on((t) => {
    const p = phase(t);
    const open = seg(t, s.t0, s.t0 + 0.7, ease.unfold);
    const fold = seg(t, MONTAGE.fold[0], MONTAGE.fold[1], ease.inCubic);
    const cur = Math.round(p);
    icons.forEach((c, j) => {
      const th = Math.PI / 2 + ((j - p) * 2 * Math.PI) / n - fold * 1.1;
      const sin = Math.sin(th);
      const depth = (sin + 1) / 2;
      const r = open * (1 - fold);
      let x = RING_C[0] + Math.cos(th) * RX * r;
      let y = RING_C[1] + sin * RY * r;
      // folds to where the end card's mark lights
      x = lerp(x, END.centre[0], fold);
      y = lerp(y, END.centre[1], fold);
      const lit = j === cur ? 1 - Math.abs(p - cur) * 2 : 0;
      const sc = (0.42 + 0.58 * depth ** 1.2) * (1 + 0.08 * clamp(lit, 0, 1)) * lerp(1, 0.2, fold);
      const o = (0.14 + 0.5 * depth ** 2 + 0.36 * clamp(lit, 0, 1)) * open * (1 - seg(t, MONTAGE.fold[1] - 0.12, MONTAGE.fold[1]));
      c.style.transform = `translate3d(${(x - ICON / 2).toFixed(1)}px, ${(y - ICON / 2).toFixed(1)}px, 0) scale(${sc.toFixed(3)})`;
      c.style.opacity = o.toFixed(3);
      const want = depth > 0.5 ? front : back;
      if (c.parentElement !== want) want.append(c);
    });
  });

  // ── the cards: one capture each, framed to its feature ──
  slots.forEach((sl, i) => {
    const c: Clip = clip(`app-m-${sl.id}`);
    const r: Rect = regionOr(c, 'focus', [0, 0, 1440, 900]);
    const pad = Math.min(r[2], r[3]) * 0.06;
    const fr: Rect = [Math.max(0, r[0] - pad), Math.max(0, r[1] - pad), Math.min(1440, r[2] + pad * 2), Math.min(900, r[3] + pad * 2)];
    const k = Math.min(CARD_MAX[0] / fr[2], CARD_MAX[1] / fr[3]);
    const w = Math.round(fr[2] * k);
    const h = Math.round(fr[3] * k);
    const card = el('div', 'm-card', cards);
    card.style.width = `${w}px`;
    card.style.height = `${h}px`;
    card.append(c.el);
    c.el.style.transform = `translate3d(${(-fr[0] * k).toFixed(1)}px, ${(-fr[1] * k).toFixed(1)}px, 0) scale(${k.toFixed(4)})`;
    const x0 = Math.round(CARD_C[0] - w / 2);
    const y0 = Math.round(CARD_C[1] - h / 2);
    const last = i === n - 1;
    const gone = last ? MONTAGE.fold[0] + 0.25 : slots[i + 1].at + 0.14;
    let shown = false;
    film.on((t) => {
      const on = t >= sl.at - 0.01 && t < gone;
      if (on !== shown) {
        shown = on;
        card.style.display = on ? '' : 'none';
      }
      if (!on) return;
      c.at(seqTime(c, t, sl.at, sl.end - sl.at, { max: 2 }));
      const u = last && t >= MONTAGE.fold[0] ? 1 - seg(t, MONTAGE.fold[0], MONTAGE.fold[0] + 0.22) : seg(t, sl.at, sl.at + 0.12);
      dither(card, u, 8);
      // arrives a hair large and settles, then a slow push for the rest of its slot
      const arrive = 1 + 0.03 * (1 - seg(t, sl.at, sl.at + 0.38, ease.settle));
      const push = 1 + 0.02 * seg(t, sl.at, sl.end + 0.14);
      card.style.transform = `translate3d(${x0}px, ${y0}px, 0) scale(${(arrive * push).toFixed(4)})`;
    });
    card.style.transformOrigin = '50% 50%';

    // its name under the ring's front
    const cap = storyCap(`montage.${sl.id}`, s.root, 960, CAP_Y, { cls: 'mont' });
    capKeys(film, cap, sl.at, (last ? MONTAGE.fold[0] : sl.end) - 0.1, { stagger: sl.beats > 1 ? 0.05 : 0.03, resolve: 0.12, rise: 10, outStagger: 0.012 });
  });

  grain(film, s.root, 'ink', 0.08, 17);
}
