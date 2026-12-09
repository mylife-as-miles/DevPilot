/**
 * What the four feature scenes of the Relate part share: links drawn from a node of the graph into a capture,
 * and the caption timings that chain one line after the last (so a longer line in copy.json moves the next, never
 * cuts one short).
 *
 *   const L = links(s);
 *   L.add({ node: 'm1', card: save, region: 'list', at: 46.7, out: 48.2 });
 */
import { seg } from '@devpilot/cines';
import type { SceneCtx } from '../stage';
import { stageCanvas } from './graph';
import { holdFor } from './relate-caption';
import { drawLink, type Card, type Rect } from './relate-card';
import { nodeAt, T } from './relate-world';

export interface LinkSpec {
  node: string;
  card: Card;
  region: string | Rect;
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
      drawLink(g, nodeAt(l.node, t), l.card.regionOnStage(l.region, t), u, 'ink', fade);
    }
  });
  return { add: (l: LinkSpec) => list.push(l) };
}

/** When a caption that starts at `at` has gone (its hold plus a breath). */
export const capEnd = (id: string, at: number) => at + holdFor(id) + 0.2;

/** relate.2's end: the first feature line waits for it. */
export const relateEnd = () => capEnd('relate.2', T.relate.cap2);

/** Where the feature captions stand: lower left, on the shade. */
export const CAP = { x: 120, y: 916 };
