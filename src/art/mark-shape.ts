/**
 * Devpilot's mark, a robot's head (brand/README.md): antennae, ear plates and a visor holding `</>`,
 * flat in one colour with the visor cut out so the ground shows through. One geometry in a 100-unit
 * box, shared by everything that draws it: the vector mark (`LogoMark` in Logo.tsx, the phone's
 * marks.tsx), its cells (the launch's light, home's mark and the welcome's, which build out of
 * ordered dither), the web client's icons (mobile/web-icons.ts). Pure: no DOM, safe in a worker.
 *
 * Two weights: the mark for 24 px and up, and the small mark (heavier antennae, a bolder `</>`) for
 * less, which is also the weight the cell grids are cut from (a cell is a coarse pixel).
 */

export interface MarkWeight {
  /** The antenna balls' radius. */
  ball: number;
  /** The antenna stalks' width. */
  stalk: number;
  /** The `</>` strokes' width. */
  stroke: number;
}

export const MARK_WEIGHT: MarkWeight = { ball: 4.4, stalk: 2.4, stroke: 3.6 };
export const MARK_WEIGHT_SMALL: MarkWeight = { ball: 5.2, stalk: 3.6, stroke: 5 };

/** The head: x, y, width, height, radius. */
const HEAD = [15.7, 25.8, 68.6, 61.4, 20] as const;
/** The visor, cut out of the head. */
const VISOR = [22.3, 37.1, 55.4, 33.7, 16.4] as const;
/** The antenna balls' centres, and the stalks' span (top, bottom). */
const BALLS = [26.5, 73.5] as const;
const BALL_Y = 13.6;
const STALK = [16, 28] as const;
/** The ear plates: inner edge, outer edge, top, bottom, the outer corners' radius. */
const EARS = [
  [14.2, 7.4],
  [85.8, 92.6],
] as const;
const EAR_Y = [40.6, 65.9] as const;
const EAR_R = 3.4;
/** `</>` as three polylines. */
const CODE: readonly (readonly (readonly [number, number])[])[] = [
  [
    [39.9, 47],
    [32.3, 53.4],
    [39.9, 59.8],
  ],
  [
    [53.8, 46.3],
    [47, 61.4],
  ],
  [
    [60.1, 47],
    [67.7, 53.4],
    [60.1, 59.8],
  ],
];

const n1 = (v: number) => +v.toFixed(2);

function roundRectPath(x: number, y: number, w: number, h: number, r: number) {
  return `M${n1(x + r)} ${n1(y)}H${n1(x + w - r)}A${r} ${r} 0 0 1 ${n1(x + w)} ${n1(y + r)}V${n1(y + h - r)}A${r} ${r} 0 0 1 ${n1(x + w - r)} ${n1(y + h)}H${n1(x + r)}A${r} ${r} 0 0 1 ${n1(x)} ${n1(y + h - r)}V${n1(y + r)}A${r} ${r} 0 0 1 ${n1(x + r)} ${n1(y)}Z`;
}

/** The head with its visor cut out, as one path (fill-rule evenodd: no mask, no id). */
export const MARK_HEAD_PATH = `${roundRectPath(...HEAD)}${roundRectPath(...VISOR)}`;

/** Both ear plates, rounded on their outer side. */
export const MARK_EARS_PATH =
  `M14.2 40.6H10.8A3.4 3.4 0 0 0 7.4 44V62.5A3.4 3.4 0 0 0 10.8 65.9H14.2Z` + `M85.8 40.6H89.2A3.4 3.4 0 0 1 92.6 44V62.5A3.4 3.4 0 0 1 89.2 65.9H85.8Z`;

/** The `</>` in the visor, stroked with round caps and joins. */
export const MARK_CODE_PATH = CODE.map((line) => line.map(([x, y], i) => `${i ? '' : 'M'}${x} ${y}`).join(' ')).join('');

/** The antennae (balls and stalks) as one filled path. */
export function markAntennaePath(w: MarkWeight = MARK_WEIGHT) {
  const r = w.ball;
  const half = w.stalk / 2;
  return BALLS.map(
    (cx) =>
      `M${n1(cx - half)} ${STALK[0]}H${n1(cx + half)}V${STALK[1]}H${n1(cx - half)}Z` +
      // Clockwise, as the stalk is: under the nonzero rule their overlap stays ink.
      `M${n1(cx - r)} ${BALL_Y}A${r} ${r} 0 1 1 ${n1(cx + r)} ${BALL_Y}A${r} ${r} 0 1 1 ${n1(cx - r)} ${BALL_Y}Z`,
  ).join('');
}

/**
 * The mark as SVG markup for a `0 0 100 100` box, in `colour` (`currentColor` by default). For pages
 * and files that are not React (the web client's favicon); Logo.tsx draws the same paths as elements.
 */
export function markSvgBody(small = false, colour = 'currentColor') {
  const w = small ? MARK_WEIGHT_SMALL : MARK_WEIGHT;
  return (
    `<path fill="${colour}" d="${markAntennaePath(w)}${MARK_EARS_PATH}"/>` +
    `<path fill="${colour}" fill-rule="evenodd" d="${MARK_HEAD_PATH}"/>` +
    `<path fill="none" stroke="${colour}" stroke-width="${w.stroke}" stroke-linecap="round" stroke-linejoin="round" d="${MARK_CODE_PATH}"/>`
  );
}

// ── inside or out, for the cell grids ──

function inRoundRect(x: number, y: number, [rx, ry, w, h, r]: readonly [number, number, number, number, number]) {
  if (x < rx || y < ry || x > rx + w || y > ry + h) return false;
  const cx = Math.min(Math.max(x, rx + r), rx + w - r);
  const cy = Math.min(Math.max(y, ry + r), ry + h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

function nearSegment(x: number, y: number, [ax, ay]: readonly [number, number], [bx, by]: readonly [number, number], r: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2 <= r * r;
}

/** Whether the point (in the 100-unit box) is ink. */
export function markInk(x: number, y: number, w: MarkWeight = MARK_WEIGHT): boolean {
  for (const cx of BALLS) {
    if ((x - cx) ** 2 + (y - BALL_Y) ** 2 <= w.ball * w.ball) return true;
    if (Math.abs(x - cx) <= w.stalk / 2 && y >= STALK[0] && y <= STALK[1]) return true;
  }
  if (y >= EAR_Y[0] && y <= EAR_Y[1]) {
    for (const [inner, outer] of EARS) {
      const lo = Math.min(inner, outer);
      const hi = Math.max(inner, outer);
      if (x < lo || x > hi) continue;
      // Rounded on the outer side only.
      const ox = outer < inner ? lo + EAR_R : hi - EAR_R;
      const beyond = outer < inner ? x < ox : x > ox;
      const cy = Math.min(Math.max(y, EAR_Y[0] + EAR_R), EAR_Y[1] - EAR_R);
      if (!beyond || (x - ox) ** 2 + (y - cy) ** 2 <= EAR_R * EAR_R) return true;
    }
  }
  if (inRoundRect(x, y, HEAD) && !inRoundRect(x, y, VISOR)) return true;
  const r = w.stroke / 2;
  for (const line of CODE) for (let i = 1; i < line.length; i++) if (nearSegment(x, y, line[i - 1], line[i], r)) return true;
  return false;
}

/** How much of the square [x0, x0 + s] x [y0, y0 + s] is ink, from a `k` x `k` grid of samples. */
export function markCoverage(x0: number, y0: number, s: number, w: MarkWeight = MARK_WEIGHT, k = 8): number {
  let hit = 0;
  for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) if (markInk(x0 + ((i + 0.5) * s) / k, y0 + ((j + 0.5) * s) / k, w)) hit++;
  return hit / (k * k);
}
