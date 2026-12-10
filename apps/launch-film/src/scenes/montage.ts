/**
 * montage (90–108 s), owned by scenes-story.
 *
 * The whole app, as the website tells it: its chapters as the running caption at the lower left (where the Relate
 * part's captions stand: "Everything is included." and the three after it), and over it its features as two large
 * windows side by side, each named above its upper left corner. A window lands on a beat in the other lane, over the
 * one it replaces, so a lane is never empty and every name holds a second or more; the windows of a chapter that
 * has ended step back a little. At 106.5 every feature stands on one wall (the last two windows glide into it, the
 * rest resolve in dither order from the centre), and at 107.6 the wall folds into the centre, where the end card's
 * mark lights on 108.0.
 */
import { clamp, ease, lerp, seg } from '@devpilot/cines';
import { clip, type Clip } from '../clip';
import { el, type SceneCtx } from '../stage';
import { END, MONTAGE, MONTAGE_LANES } from '../kit/story-plan';
import { capKeys, storyCap } from '../kit/story-text';
import { dither } from '../kit/story-dither';
import { fieldLayer, fieldShade } from '../kit/story-field';
import { grain } from '../kit/story-grain';
import { regionOr, seqTime } from '../kit/story-cam';
import { CAP } from '../kit/relate-scene';
import '../css/story.css';

/** a window: 16:10, as the captures; two side by side between the captions' left edge and its mirror */
const WIN = [820, 512] as const;
const LANE_X = [CAP.x + WIN[0] / 2, 1920 - CAP.x - WIN[0] / 2];
const WIN_Y = 480;
/** a feature's name: above its window, on the window's left edge */
const TAG_Y = WIN_Y - WIN[1] / 2 - 60;
/** the wall: thumbnails at this scale of a window */
const THUMB = 0.2;
const WALL_CY = 470;
const WALL_GAP = 16;
/** how long a window takes to resolve over the one it replaces */
const IN = 0.14;
/** captures that are mostly a light page: a little ink over them, and a slower arrival, so they never flash */
const LIGHT: Record<string, number> = { compare: 0.16 };

/** the part of a capture a window shows: its `focus` region with a margin, grown to the window's shape */
/**
 * Exact frames (x, y, width; the height is the window's aspect) for captures whose manifest focus is too wide to read
 * at a window's size: the panel that carries the feature, and the conversation beside it as far as it fits, its cut
 * edge fading into the capture's own ground (`fade`). The race is framed below its lane lines and the lanes on their
 * landing row: `sable/...` is the upstream's branch name.
 */
const FRAME: Record<string, { x: number; y: number; w: number; fade?: boolean }> = {
  'app-m-race': { x: 304, y: 210, w: 1104 },
  'app-m-lanes': { x: 905, y: 566, w: 535 },
  'app-m-subagents': { x: 560, y: 0, w: 880, fade: true },
  'app-m-tracked': { x: 560, y: 0, w: 880, fade: true },
  'app-m-browser': { x: 560, y: 0, w: 880, fade: true },
  'app-m-terminal': { x: 560, y: 0, w: 880, fade: true },
  'app-m-review': { x: 560, y: 0, w: 880, fade: true },
  'app-m-navigator': { x: 640, y: 40, w: 800, fade: true },
  'app-m-phone': { x: 262, y: 112, w: 920 },
  'app-m-customize': { x: 262, y: 112, w: 920 },
  'app-m-stopall': { x: 390, y: 110, w: 652 },
  'app-m-steer': { x: 520, y: 100, w: 740, fade: true },
  // the switcher's menu and the limits beside it, both whole (the region's framing cut the limits pane mid-word)
  'app-m-accounts': { x: 2, y: 484, w: 660 },
};

function framing(c: Clip, name = '') {
  const f = FRAME[name];
  if (f) return { x: f.x, y: f.y, k: WIN[0] / f.w };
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

  const cards = el('div', 'layer', s.root);
  const words = el('div', 'layer', s.root);

  // ── the wall's places: the last windows take those nearest their lanes, the rest in order ──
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
    if (FRAME[`app-m-${sl.id}`]?.fade) el('div', 'm-fade', card);
    const light = LIGHT[sl.id] ?? 0;
    if (light) el('div', 'm-dim', card).style.opacity = String(light);
    const inDur = light ? 0.32 : IN;
    const glides = sl.gone >= wall[0];
    const [px, py] = places[placeOf[i]];
    const wallIn = wall[0] + 0.05 + (Math.hypot(px - 960, (py - WALL_CY) * 2) / far) * 0.32;
    const next = chapters[sl.ch + 1];
    // the window that replaces this one resolves over it: this one stays whole until that is done
    const nextIn = slots[i + MONTAGE_LANES] && LIGHT[slots[i + MONTAGE_LANES].id] ? 0 : IN;
    const leaves = glides ? wall[0] : sl.gone + nextIn + 0.02;
    let shown = false;
    film.on((t) => {
      const inLane = t >= sl.at - 0.01 && t < leaves;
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
        sc = (1 + 0.03 * (1 - seg(t, sl.at, sl.at + 0.38, ease.settle))) * (1 + 0.012 * seg(t, sl.at, sl.gone));
        u = seg(t, sl.at, sl.at + inDur);
      } else {
        const g = glides ? seg(t, wall[0], wall[0] + 0.5, ease.inOutCubic) : 1;
        cx = lerp(LANE_X[sl.lane], px, g);
        cy = lerp(WIN_Y, py, g);
        sc = lerp(1.012, THUMB, g);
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
      // a light page: the window lands dark at once, then the page fades in, as a page loads (its dither cells
      // would read as a checkerboard on the ink, and a fade of the whole window shows the one under it through it)
      if (light && inLane) {
        dither(card, 1, 8);
        c.el.style.opacity = u.toFixed(3);
      } else dither(card, u, inLane ? 8 : 12);
      card.style.opacity = o.toFixed(3);
      card.style.transform = `translate3d(${Math.round(cx - WIN[0] / 2)}px, ${Math.round(cy - WIN[1] / 2)}px, 0) scale(${sc.toFixed(4)})`;
    });

    // its name above its window's left edge
    const tag = storyCap(`montage.${sl.id}`, words, LANE_X[sl.lane] - WIN[0] / 2, TAG_Y, { align: 'left', cls: 'tag' });
    capKeys(film, tag, sl.at, sl.gone - 0.2, { stagger: 0.045, resolve: 0.12, rise: 10, outStagger: 0.01 });
    if (next) film.on((t) => (tag.el.style.opacity = (1 - 0.3 * seg(t, next.in, next.in + 0.25)).toFixed(3)));
  });

  // ── the chapters' lines: the running caption, where the Relate part's stand ──
  for (const ch of chapters) {
    const cap = storyCap(ch.id, words, CAP.x, CAP.y, { align: 'left', cls: 'run' });
    capKeys(film, cap, ch.in, ch.out, { stagger: 0.05, resolve: 0.16, rise: 12, outStagger: 0.012 });
  }

  grain(film, s.root, 'ink', 0.08, 17);
}
