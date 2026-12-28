/**
 * What the four feature scenes of the Relate part share: links drawn from a node of the graph into a capture,
 * and the caption timings that chain one line after the last (so a longer line in copy.json moves the next, never
 * cuts one short).
 *
 *   const L = links(s);
 *   L.add({ node: 'm1', card: save, region: 'list', at: 46.7, out: 48.2 });
 */
import { key, seg, type EaseLike, type Key } from '@devpilot/cines';
import type { SceneCtx } from '../stage';
import { stageCanvas } from './graph';
import { holdFor } from './relate-caption';
import { drawLink, type Card, type Rect, type ViewKey } from './relate-card';
import { nodeAt, T } from './relate-world';

export interface LinkSpec {
  node: string;
  card: Card;
  /** what the hairline reaches: a capture region, or the window itself (default) */
  region?: string | Rect;
  at: number;
  out: number;
  /** how long the hairline takes to reach the capture (0.5 s) */
  dur?: number;
}

export function links(s: SceneCtx) {
  const cv = stageCanvas(s.root, 1920, 1080, 'rel-links');
  const g = cv.getContext('2d')!;
  const list: LinkSpec[] = [];
  let drawn = false;
  s.film.on((t) => {
    const live = list.filter((l) => t >= l.at && t < l.out);
    if (!live.length && !drawn) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, cv.width, cv.height);
    drawn = live.length > 0;
    for (const l of live) {
      const u = seg(t, l.at, l.at + (l.dur ?? 0.5) / 0.7);
      const fade = (1 - seg(t, l.out - 0.25, l.out)) * Math.min(1, l.card.shown(t) * 1.5);
      const to = l.region ? l.card.regionOnStage(l.region, t) : key(t, l.card.spec.box);
      drawLink(g, nodeAt(l.node, t), to, u, 'ink', fade);
    }
  });
  return { add: (l: LinkSpec) => list.push(l) };
}

/**
 * A panel of the app shown across its whole width, so no line is ever cut: the window is 1020 px wide (the app's
 * 13 px words read 26 px at 1080p, the capture's own pixels: it was taken at 2x; 860 px and 22 px until 11 Dec, when
 * the card's words were named among the text that was hard to read) and as tall as the rows it shows, centred on `cy`. Keys are [t, y, h, ease?] in
 * the capture's CSS px; pick y and h in the gaps between rows (scratchpad tools/rows.py measures them). The scale
 * never changes: a new key only grows or shrinks the window and slides the panel in it.
 */
export const PANEL = { x: 905, w: 510, card: 1020 };
export function panelKeys(keys: readonly (readonly [number, number, number, EaseLike?])[], x: number, cy = 470) {
  const k = PANEL.card / PANEL.w;
  const view: ViewKey[] = keys.map(([t, y, h, e]) => (e ? [t, [PANEL.x, y, PANEL.w, h], e] : [t, [PANEL.x, y, PANEL.w, h]]) as ViewKey);
  const box: Key<Rect>[] = keys.map(([t, , h, e]) => {
    const r: Rect = [x, Math.round(cy - (h * k) / 2), PANEL.card, Math.round(h * k)];
    return (e ? [t, r, e] : [t, r]) as Key<Rect>;
  });
  // whole rows only, so the edges need no more than a soft margin
  const fade: [number, number, number, number] = [10, 10, 10, 10];
  return { view, box, fade };
}
/**
 * Any region of a capture at the panel's window width (the chat column, say): keys are [t, [x, y, w, h], ease?] in
 * the capture's CSS px, the window as tall as the view's shape at that width, centred on `cy`. Pick views that hold
 * whole rows and the column's full width, so nothing stands cut at the window's edge.
 */
export function regionKeys(keys: readonly (readonly [number, Rect, EaseLike?])[], x: number, cy = 470, width = PANEL.card) {
  const view: ViewKey[] = keys.map(([t, r, e]) => (e ? [t, r, e] : [t, r]) as ViewKey);
  const box: Key<Rect>[] = keys.map(([t, [, , w, h], e]) => {
    const r: Rect = [x, Math.round(cy - (h * width) / w / 2), width, Math.round((h * width) / w)];
    return (e ? [t, r, e] : [t, r]) as Key<Rect>;
  });
  const fade: [number, number, number, number] = [14, 14, 10, 10];
  return { view, box, fade };
}

/** the window's left edge for a panel on the right of the frame, and on the left */
export const RIGHT_X = 850;
export const LEFT_X = 50;

/** When a caption that starts at `at` has gone (its hold plus a breath). */
export const capEnd = (id: string, at: number) => at + holdFor(id) + 0.2;

/** relate.2's end (its hold, no breath after it: the first question slams in on the next eighth). */
export const relateEnd = () => T.relate.cap2 + holdFor('relate.2');

/** Where the feature captions stand: lower left, on the shade. */
export const CAP = { x: 110, y: 902 };
