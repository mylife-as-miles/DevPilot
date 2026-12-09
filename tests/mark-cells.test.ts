import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BAYER4, cellMask, cellsByRank, cellsByRankAt, cellsPath, MARK_16, MARK_32 } from '../src/art/mark-cells';
import { MARK_CODE_PATH, MARK_EARS_PATH, MARK_HEAD_PATH, markAntennaePath, markCoverage, markInk, MARK_WEIGHT, MARK_WEIGHT_SMALL } from '../src/art/mark-shape';

/** How much of each cell of an n x n grid over the 100-unit box the vector mark covers. */
function coverage(n: number): Float64Array {
  const s = 100 / n;
  const out = new Float64Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) out[r * n + c] = markCoverage(c * s, r * s, s, MARK_WEIGHT, 8);
  return out;
}

const GRIDS = [
  ['32', MARK_32, 0.78],
  ['16', MARK_16, 0.62],
] as const;

describe('the mark as cells', () => {
  for (const [name, rows, iou] of GRIDS) {
    describe(`${name} x ${name}`, () => {
      const n = rows.length;
      const mask = cellMask(rows);
      const cover = coverage(n);

      it('is square', () => {
        for (const row of rows) expect(row).toHaveLength(n);
      });

      it('stands where the vector stands', () => {
        let inter = 0;
        let union = 0;
        for (let i = 0; i < n * n; i++) {
          if (mask[i]) {
            inter += cover[i];
            union += 1;
          } else union += cover[i];
        }
        expect(inter / union).toBeGreaterThan(iou);
        // As much ink as the vector has, within a few percent.
        const ink = mask.reduce((a, v) => a + v, 0);
        const area = cover.reduce((a, v) => a + v, 0);
        expect(Math.abs(ink - area) / area).toBeLessThan(0.05);
      });

      it('lights no cell the vector leaves empty, and leaves no cell the vector fills', () => {
        for (let i = 0; i < n * n; i++) {
          if (mask[i]) expect(cover[i], `cell ${i % n},${Math.floor(i / n)}`).toBeGreaterThan(0.1);
          else expect(cover[i], `cell ${i % n},${Math.floor(i / n)}`).toBeLessThan(0.9);
        }
      });

      it('is symmetric but for the code', () => {
        for (let r = 0; r < n; r++) {
          for (let c = 0; c < n; c++) {
            // The `</>`: its slash is the one thing that leans.
            const code = name === '32' && r >= 14 && r <= 19 && c >= 10 && c <= 21;
            if (!code) expect(rows[r][c], `cell ${c},${r}`).toBe(rows[r][n - 1 - c]);
          }
        }
      });

      it('keeps the ears apart from the head', () => {
        // Through the middle of the ear, from the outside in: blank, ear, blank, head.
        const r = Math.floor((53.25 / 100) * n);
        const row = rows[r];
        const ear = row.indexOf('#');
        expect(ear).toBeGreaterThan(0);
        expect(markInk(((ear + 0.5) * 100) / n, 53.25, MARK_WEIGHT)).toBe(true);
        let c = ear;
        while (row[c] === '#') c++;
        expect(row[c]).toBe('.');
        expect(row[c + 1]).toBe('#');
      });

      it('opens the visor', () => {
        // The middle of the visor, left of the code, is ink in no grid.
        const c = Math.floor((27 / 100) * n);
        const r = Math.floor((53.25 / 100) * n);
        expect(markInk(27, 53.25, MARK_WEIGHT)).toBe(false);
        expect(rows[r][c]).toBe('.');
      });

      it('splits into sixteen ranks that together are the whole grid', () => {
        const ranks = cellsByRank(rows);
        expect(ranks).toHaveLength(16);
        const cells = ranks.join('').match(/M\d+ \d+h1v1h-1z/g) ?? [];
        expect(cells).toHaveLength(mask.reduce((a, v) => a + v, 0));
        expect(cellsPath(rows)).toBe(ranks.join(''));
        // Each cell sits in the rank of its place in the 4 x 4 tile.
        for (let rank = 0; rank < 16; rank++) {
          for (const m of ranks[rank].matchAll(/M(\d+) (\d+)/g)) expect(BAYER4[+m[2] & 3][+m[1] & 3]).toBe(rank);
        }
      });
    });
  }

  it('stands on whole device pixels in any box, edge to edge', () => {
    for (const [size, scale] of [[36, 1], [36, 1.25], [36, 1.5], [64, 2], [20, 2.75]] as const) {
      const ranks = cellsByRankAt(MARK_16, size, scale);
      expect(ranks).toHaveLength(16);
      const xs = new Set<number>();
      for (const d of ranks) for (const v of d.match(/[\d.]+/g) ?? []) xs.add(+v);
      for (const v of xs) expect(Math.abs(v * scale - Math.round(v * scale)), `${size} @${scale}: ${v}`).toBeLessThan(1e-3);
      expect(Math.max(...xs)).toBeLessThanOrEqual(size);
    }
  });

  it('is the same mark in the scripts and on the website as in the app', () => {
    // The icon scripts and the website draw the mark from copies of these paths.
    const scripts = readFileSync('scripts/mark-paths.mjs', 'utf8');
    const site = readFileSync('apps/landing/src/icons.ts', 'utf8');
    for (const path of [MARK_HEAD_PATH, MARK_EARS_PATH, MARK_CODE_PATH]) {
      expect(scripts).toContain(path);
      expect(site).toContain(path);
    }
    expect(scripts).toContain(markAntennaePath(MARK_WEIGHT));
    expect(scripts).toContain(markAntennaePath(MARK_WEIGHT_SMALL));
    // The website's 16 x 16 cells are the app's.
    for (const row of MARK_16) expect(site).toContain(`'${row}'`);
  });

  it('is the ordered dither: every rank once in each tile', () => {
    expect([...BAYER4.flat()].sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, i) => i));
  });
});
