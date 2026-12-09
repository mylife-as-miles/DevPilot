/**
 * montage (90–108 s), owned by scenes-story.
 *
 * The whole app, as the website tells it: its chapters as titles at the top ("Everything the CLIs can
 * do, finally in view." and the three after it), and under each its features as floating windows in
 * three lanes. A window lands on a beat in the next lane, replacing the oldest, so three stand at once
 * and every label holds at least two seconds; the windows of a chapter that has ended step back a
 * little. Below, a ring of pixel tiles (the website's own set, and the same grid for the features it has
 * none for) orbits in perspective and steps one place on every cut, so the newest feature's tile stands
 * at its front; a tile lights while its feature is up, and every tile while the wall stands. At 106.5 every feature stands on one wall (the last
 * three windows glide into it, the rest resolve in dither order from the centre), and at 107.6 the wall
 * and the ring fold into the centre, where the end card's mark lights on 108.0.
 */
import { clamp, ease, lerp, seg } from '@devpilot/cines';
import { clip, type Clip } from '../clip';
import { el, type SceneCtx } from '../stage';
import { END, MONTAGE } from '../kit/story-plan';
import { featureTile, IVORY_INKS, tileCanvas } from '../kit/story-icons';
import { capKeys, storyCap } from '../kit/story-text';
import { dither } from '../kit/story-dither';
import { fieldLayer, fieldShade } from '../kit/story-field';
import { grain } from '../kit/story-grain';
import { regionOr, seqTime } from '../kit/story-cam';
import '../css/story.css';

/** a window: 16:10, as the captures */
const WIN = [560, 350] as const;
const LANE_X = [352, 960, 1568];
const WIN_Y = 452;
const LABEL_Y = WIN_Y + WIN[1] / 2 + 26;
const HEAD_Y = 112;
/** the wall: thumbnails at this scale of a window */
const THUMB = 0.3;
const WALL_CY = 470;
const WALL_GAP = 16;
/** the ring, seen from above its front: a wide flat ellipse under the windows */
const RING = { cx: 960, cy: 905, rx: 1000, ry: 95 };
const TILE = 80;

/** the part of a capture a window shows: its `focus` region with a margin, grown to the window's shape */
/**
 * Exact frames (x, y, width; the height is the window's aspect) where the manifest's focus would show a lane's
 * branch name: `sable/...` is the upstream's name, so the race and the lanes are framed below their lane lines.
 */
const FRAME: Record<string, [number, number, number]> = {
  'app-m-race': [304, 210, 1104],
  'app-m-lanes': [290, 175, 1150],
};

function framing(c: Clip, name = '') {
  const f = FRAME[name];
  if (f) return { x: f[0], y: f[1], k: WIN[0] / f[2] };
  const r = regionOr(c, 'focus', [0, 0, 1440, 900]);
  const pad = Math.min(r[2], r[3]) * 0.06;
  const asp = WIN[0] / WIN[1];
  let fw = r[2] + pad * 2;
  let fh = r[3] + pad * 2;
  if (fw / fh < asp) fw = fh * asp;
  else fh = fw / asp;
  if (fw > 1440) [fw, fh] = [1440, 1440 / asp];
  if (fh > 900) [fw, fh] = [900 * asp, 900];
  const x = clamp(r[0] + r[2] / 2 - fw / 2, 0, 1440 - fw);
  const y = clamp(r[1] + r[3] / 2 - fh / 2, 0, 900 - fh);
  return { x, y, k: WIN[0] / fw };
}

/** the wall's places: rows as even as they go (the longest first), centred, each row offset by half */
function wallPlaces(n: number): [number, number][] {
  const rows = n > 14 ? 3 : 2;
  const out: [number, number][] = [];
  const tw = WIN[0] * THUMB;
  const th = WIN[1] * THUMB;
  for (let r = 0, left = n; r < rows; r++) {
    const k = Math.ceil(left / (rows - r));
    for (let j = 0; j < k; j++) out.push([960 + (j - (k - 1) / 2) * (tw + WALL_GAP), WALL_CY + (r - (rows - 1) / 2) * (th + WALL_GAP)]);
    left -= k;
  }
  return out;
}

export function build(s: SceneCtx) {
  const { film } = s;
  const { slots, chapters, wall, fold } = MONTAGE;
  const n = slots.length;
  el('div', 's-ink', s.root);
  const field = fieldLayer(s.root, { seed: 5 });
  fieldShade(s.root);
  film.el(field, { opacity: [[s.t0, 0], [s.t0 + 0.6, 0.62], [fold[0], 0.62], [s.t1, 0.4]] });

  const ringLayer = el('div', 'layer', s.root);
  const cards = el('div', 'layer', s.root);
  const words = el('div', 'layer', s.root);

  // ── the ring: one pixel tile per feature, in the order they come (the site's own where it has one) ──
  const tiles = slots.map((sl) => {
    // monochrome: the app's rule, no tinted tiles (the site's pairs are the site's)
    const c = tileCanvas(featureTile(sl.id), 10, 1, IVORY_INKS);
    c.className = 'm-tile';
    ringLayer.append(c);
    return c;
  });
  const m = tiles.length;
  /** one place per cut, settled on the cut's own clock */
  const phase = (t: number) => {
    let p = 0;
    for (let i = 1; i < n; i++) {
      const a = slots[i].at;
      p += seg(t, a - 0.04, a - 0.04 + Math.min(0.42, (a - slots[i - 1].at) * 0.75), ease.settle);
    }
    return p;
  };
  /** how lit a tile is: while its feature stands in a lane, and all of them on the wall */
  const lit = (j: number, t: number) => {
    const sl = slots[j];
    return Math.max(seg(t, sl.at, sl.at + 0.24) * (1 - seg(t, sl.gone - 0.2, sl.gone)), seg(t, wall[0], wall[0] + 0.4));
  };
  film.on((t) => {
    const p = phase(t);
    const open = seg(t, s.t0, s.t0 + 0.8, ease.unfold);
    const f = seg(t, fold[0], fold[1], ease.inCubic);
    tiles.forEach((c, j) => {
      const th = Math.PI / 2 + ((j - p) * 2 * Math.PI) / m - f * 0.9;
      const sin = Math.sin(th);
      const depth = (sin + 1) / 2;
      const r = lerp(0.35, 1, open);
      const x = lerp(RING.cx + Math.cos(th) * RING.rx * r, END.centre[0], f);
      const y = lerp(RING.cy + sin * RING.ry * r, END.centre[1], f);
      const l = lit(j, t);
      const sc = (0.42 + 0.58 * depth ** 1.3) * (1 + 0.14 * l) * (1 - 0.8 * f);
      const o = Math.min(1, 0.22 + 0.5 * depth ** 2 + 0.6 * l) * open * (1 - seg(t, fold[1] - 0.14, fold[1]));
      c.style.transform = `translate3d(${(x - TILE / 2).toFixed(1)}px, ${(y - TILE / 2).toFixed(1)}px, 0) scale(${sc.toFixed(3)})`;
      c.style.opacity = o.toFixed(3);
      c.style.zIndex = String(Math.round(depth * 100));
    });
  });

  // ── the wall's places: the last three windows take those nearest their lanes, the rest in order ──
  const places = wallPlaces(n);
  const placeOf: number[] = new Array(n).fill(-1);
  const free = new Set(places.map((_, i) => i));
  slots.forEach((sl, i) => {
    if (sl.gone < wall[0]) return;
    let best = -1;
    let bd = Infinity;
    for (const k of free) {
      const d = Math.hypot(places[k][0] - LANE_X[sl.lane], (places[k][1] - WALL_CY) * 3);
      if (d < bd) [bd, best] = [d, k];
    }
    placeOf[i] = best;
    free.delete(best);
  });
  const rest = [...free].sort((a, b) => a - b);
  slots.forEach((_, i) => {
    if (placeOf[i] < 0) placeOf[i] = rest.shift()!;
  });
  const far = Math.max(...places.map(([x, y]) => Math.hypot(x - 960, (y - WALL_CY) * 2)));

  // ── the windows ──
  slots.forEach((sl, i) => {
    const c = clip(`app-m-${sl.id}`);
    const fr = framing(c, `app-m-${sl.id}`);
    const card = el('div', 'm-card', cards);
    card.style.width = `${WIN[0]}px`;
    card.style.height = `${WIN[1]}px`;
    card.style.transformOrigin = '50% 50%';
    card.style.display = 'none';
    card.append(c.el);
    c.el.style.transform = `translate3d(${(-fr.x * fr.k).toFixed(1)}px, ${(-fr.y * fr.k).toFixed(1)}px, 0) scale(${fr.k.toFixed(4)})`;
    const glides = sl.gone >= wall[0];
    const [px, py] = places[placeOf[i]];
    const wallIn = wall[0] + 0.05 + (Math.hypot(px - 960, (py - WALL_CY) * 2) / far) * 0.32;
    const next = chapters[sl.ch + 1];
    let shown = false;
    film.on((t) => {
      const inLane = t >= sl.at - 0.01 && t < (glides ? wall[0] : sl.gone);
      const inWall = t >= (glides ? wall[0] : wallIn) && t < fold[1];
      const on = inLane || inWall;
      if (on !== shown) {
        shown = on;
        card.style.display = on ? '' : 'none';
      }
      if (!on) return;
      c.at(seqTime(c, t, sl.at, sl.gone - sl.at, { max: 2 }));
      // a chapter that has ended steps back
      const back = next ? seg(t, next.in, next.in + 0.25) : 0;
      let cx: number;
      let cy: number;
      let sc: number;
      let u: number;
      let o = 1 - 0.42 * back;
      if (inLane) {
        cx = LANE_X[sl.lane];
        cy = WIN_Y;
        sc = (1 + 0.035 * (1 - seg(t, sl.at, sl.at + 0.38, ease.settle))) * (1 + 0.015 * seg(t, sl.at, sl.gone));
        u = seg(t, sl.at, sl.at + 0.14) * (glides ? 1 : 1 - seg(t, sl.gone - 0.12, sl.gone));
      } else {
        const g = glides ? seg(t, wall[0], wall[0] + 0.5, ease.inOutCubic) : 1;
        cx = lerp(LANE_X[sl.lane], px, g);
        cy = lerp(WIN_Y, py, g);
        sc = lerp(1.015, THUMB, g);
        u = glides ? 1 : seg(t, wallIn, wallIn + 0.1);
        o = lerp(o, 1, g);
        // the wall comes a little closer while it stands
        const push = 1 + 0.03 * seg(t, wall[0] + 0.3, fold[0]);
        cx = 960 + (cx - 960) * push;
        cy = WALL_CY + (cy - WALL_CY) * push;
        sc *= push;
        // then folds into the mark
        const f = seg(t, fold[0], fold[1], ease.inCubic);
        cx = lerp(cx, END.centre[0], f);
        cy = lerp(cy, END.centre[1], f);
        sc *= 1 - 0.92 * f;
        u *= 1 - seg(t, fold[0] + 0.1, fold[1] - 0.04);
      }
      dither(card, u, inLane ? 8 : 12);
      card.style.opacity = o.toFixed(3);
      card.style.transform = `translate3d(${Math.round(cx - WIN[0] / 2)}px, ${Math.round(cy - WIN[1] / 2)}px, 0) scale(${sc.toFixed(4)})`;
    });

    // its name under its window
    const cap = storyCap(`montage.${sl.id}`, words, LANE_X[sl.lane], LABEL_Y, { cls: 'lane' });
    capKeys(film, cap, sl.at, sl.gone - 0.2, { stagger: 0.045, resolve: 0.12, rise: 10, outStagger: 0.01 });
    if (next) film.on((t) => (cap.el.style.opacity = (1 - 0.3 * seg(t, next.in, next.in + 0.25)).toFixed(3)));
  });

  // ── the chapters' titles ──
  for (const ch of chapters) {
    const cap = storyCap(ch.id, words, 960, HEAD_Y, { cls: 'head' });
    capKeys(film, cap, ch.in, ch.out, { stagger: 0.05, resolve: 0.16, rise: 12, outStagger: 0.012 });
  }

  grain(film, s.root, 'ink', 0.08, 17);
}
