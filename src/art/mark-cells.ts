/**
 * The mark (mark-shape.ts) as cells, for the motions that build it out of the app's ordered dither:
 * the launch's light (launch-light.ts, 32 x 32) and home's and the welcome's mark (Logo.tsx, 16 x 16).
 * Both grids cover the mark's whole 100-unit box, so a grid drawn in a box stands exactly where the
 * vector mark drawn in the same box stands. Hinted by hand from the master geometry (brand/README.md):
 * symmetric but for the `/`, the ear plates apart from the head, the `</>` one cell wide where the grid
 * holds it. `tests/mark-cells.test.ts` holds them to the geometry. Pure data: the boot script's light
 * imports it before the app has loaded.
 */

/** 32 x 32, a cell of 3.125 units: the launch's mark, each cell one pixel of its light. */
export const MARK_32 = [
  '................................',
  '................................',
  '................................',
  '.......###............###.......',
  '.......###............###.......',
  '.......###............###.......',
  '........#..............#........',
  '........#..............#........',
  '........################........',
  '.......##################.......',
  '......####################......',
  '......####################......',
  '.....#####............#####.....',
  '...#.####..............####.#...',
  '..##.###........#.......###.##..',
  '..##.##.....#...#..#.....##.##..',
  '..##.##....#....#...#....##.##..',
  '..##.##...#....#.....#...##.##..',
  '..##.##....#...#....#....##.##..',
  '..##.##.....#..#...#.....##.##..',
  '...#.###................###.#...',
  '.....####..............####.....',
  '.....#####............#####.....',
  '.....######################.....',
  '......####################......',
  '......####################......',
  '.......##################.......',
  '.........##############.........',
  '................................',
  '................................',
  '................................',
  '................................',
] as const;

/**
 * 16 x 16, a cell of 6.25 units: home's mark (36 px, a cell of about 2 px) and the welcome's while they
 * build. Too coarse for the `</>` (three strokes and two gaps need more than the visor's eight cells), so
 * the visor is plain here: the code arrives with the vector mark that takes over from the cells.
 */
export const MARK_16 = [
  '................',
  '...##......##...',
  '...##......##...',
  '....#......#....',
  '....########....',
  '...##########...',
  '...##......##...',
  '.#.#........#.#.',
  '.#.#........#.#.',
  '.#.#........#.#.',
  '...##......##...',
  '...##########...',
  '...##########...',
  '....########....',
  '................',
  '................',
] as const;

/** The 4 x 4 ordered dither: the rank (0..15) at which a cell switches on, by its place in its tile. */
export const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
] as const;

/** A grid's ink as a bitmap, row by row (1: ink). */
export function cellMask(rows: readonly string[]): Uint8Array {
  const n = rows.length;
  const m = new Uint8Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) m[r * n + c] = rows[r][c] === '#' ? 1 : 0;
  return m;
}

/**
 * The grid's cells as 16 path strings in cell units (`M c r h1 v1 h-1 z`), one per dither rank: drawn
 * rank by rank, the mark fills in as an ordered-dither ramp from a scatter to solid.
 */
export function cellsByRank(rows: readonly string[]): string[] {
  const out = Array.from({ length: 16 }, () => '');
  rows.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) if (row[c] === '#') out[BAYER4[r & 3][c & 3]] += `M${c} ${r}h1v1h-1z`;
  });
  return out;
}

/** All of a grid's cells as one path string in cell units. */
export function cellsPath(rows: readonly string[]): string {
  return cellsByRank(rows).join('');
}

/**
 * The grid drawn `size` px wide as `cellsByRank` gives it, in px, each cell's edges on whole device
 * pixels (`scale` device pixels to a px): the cells of a row are as wide as the device allows, never
 * a seam or an overlap between them, and the grid's outer edges are the box's.
 */
export function cellsByRankAt(rows: readonly string[], size: number, scale = 1): string[] {
  const n = rows.length;
  const k = scale > 0 ? scale : 1;
  const edge = (i: number) => +(Math.round((i * size * k) / n) / k).toFixed(4);
  return cellsByRank(rows).map((d) =>
    d.replace(/M(\d+) (\d+)h1v1h-1z/g, (_, c: string, r: string) => {
      const x0 = edge(+c);
      const y0 = edge(+r);
      return `M${x0} ${y0}H${edge(+c + 1)}V${edge(+r + 1)}H${x0}Z`;
    }),
  );
}
