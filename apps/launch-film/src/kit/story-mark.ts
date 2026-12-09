/**
 * Devpilot's mark as the app's launch builds it: a 4 x 4 block of cells whose last corner is
 * missing, lit one cell after another in dither order (MARK_CELLS, the website's own list), each
 * cell itself resolving out of the ink in the 4x4 pattern over a few frames. The missing corner
 * cell can glint for a moment.
 */
import type { Film } from '@devpilot/cines';
import { ease, seg } from '@devpilot/cines';
import { MARK_CELLS } from '../../../landing/src/icons';
import { el } from '../stage';
import { dither } from './story-dither';

export interface Mark {
  el: HTMLDivElement;
  cells: HTMLElement[];
  glint: HTMLElement;
  cell: number;
}

/** A mark of `cell` px cells, its top-left at 0,0 of `parent` (move it with its transform). */
export function markEl(parent: HTMLElement, cell: number, cls = ''): Mark {
  const m = el('div', `smark ${cls}`, parent);
  m.style.width = m.style.height = `${cell * 4}px`;
  const cells = MARK_CELLS.map(([c, r]) => {
    const d = el('i', '', m);
    d.style.cssText = `left:${c * cell}px;top:${r * cell}px;width:${cell}px;height:${cell}px`;
    return d;
  });
  // the corner the mark leaves out (column 3, row 2), lit for a glint
  const glint = el('i', 'glint', m);
  glint.style.cssText = `left:${3 * cell}px;top:${2 * cell}px;width:${cell}px;height:${cell}px`;
  glint.style.visibility = 'hidden';
  return { el: m, cells, glint, cell };
}

/**
 * Lights the cells from `t0`, one every `step` seconds, each resolving in `resolve` seconds with a
 * small give in scale. Cells stay lit after; `out` (optional) dissolves them all from that moment.
 */
export function buildMark(film: Film, m: Mark, t0: number, step: number, opts: { resolve?: number; sub?: number; out?: number } = {}) {
  const resolve = opts.resolve ?? 0.14;
  const sub = opts.sub ?? Math.max(2, Math.round(m.cell / 8));
  const out = opts.out ?? Infinity;
  m.cells.forEach((c, i) => {
    const a = t0 + i * step;
    let last = '';
    film.on((t) => {
      const u = t < out ? seg(t, a, a + resolve) : 1 - seg(t, out + i * 0.012, out + i * 0.012 + 0.16);
      dither(c, u, sub);
      const s = t < out ? 1 + 0.22 * (1 - seg(t, a, a + 0.32, ease.settle)) * (t >= a ? 1 : 0) : 1;
      const v = s.toFixed(3);
      if (v !== last) {
        last = v;
        c.style.transform = s !== 1 ? `scale(${v})` : '';
      }
    });
  });
  return t0 + (m.cells.length - 1) * step + resolve;
}

/** The missing corner cell lights and fades over `dur`. */
export function glintMark(film: Film, m: Mark, at: number, dur = 0.45) {
  film.on((t) => {
    const u = t < at ? 0 : t < at + 0.06 ? seg(t, at, at + 0.06) : 1 - seg(t, at + 0.06, at + dur, ease.outQuad);
    dither(m.glint, u * 0.75, Math.max(2, Math.round(m.cell / 8)));
  });
}
