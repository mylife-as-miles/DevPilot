/**
 * The graph vocabulary the open shares with the Relate scenes: a node is a small square of dither
 * cells (4 x 4 cells of 6 px) with its label beside it in Inter 500; an edge is a 1.2 px hairline,
 * drawn on by a bold head whose tail thins in dither steps (the website's send trace). On paper the
 * ink is ink; agents are marked only by a colour dot (Claude Code #d97757, Codex ink on paper).
 */
import type { Film } from '@devpilot/cines';
import { bayer4, clamp, seg } from '@devpilot/cines';
import { el } from '../stage';
import { dither } from './story-dither';

export const NODE_CELL = 6;
export const AGENT_DOT = { claude: '#d97757', codex: '#141414', codexInk: '#f2f1ee' } as const;

export interface NodeSpec {
  id: string;
  kind: string;
  name: string;
  x: number;
  y: number;
  side: 'above' | 'below' | 'left' | 'right';
  agent?: 'claude' | 'codex';
  at: number;
}

export interface GNode {
  spec: NodeSpec;
  /** a zero-size anchor at the node's centre: move it with its transform */
  el: HTMLDivElement;
  sq: HTMLDivElement;
  cells: HTMLElement[];
  label: HTMLDivElement;
}

/** A node at its anchor; the square's 16 cells light in Bayer order, the label follows. */
export function graphNode(parent: HTMLElement, spec: NodeSpec, cls = 'paper'): GNode {
  const n = el('div', `gnode ${cls}`, parent);
  const sq = el('div', 'gsq', n);
  const cells: HTMLElement[] = [];
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++) {
      const c = el('i', '', sq);
      c.style.left = `${x * NODE_CELL}px`;
      c.style.top = `${y * NODE_CELL}px`;
      c.dataset.b = String(bayer4(x, y));
      cells.push(c);
    }
  const label = el('div', `glabel ${spec.side}`, n);
  const dot = spec.agent ? `<span class="gdot" style="background:${spec.agent === 'claude' ? AGENT_DOT.claude : cls === 'paper' ? AGENT_DOT.codex : AGENT_DOT.codexInk}"></span>` : '';
  label.innerHTML = `${dot}<span class="k">${spec.kind}</span>${spec.name}`;
  return { spec, el: n, sq, cells, label };
}

/** Keys the node's build at `spec.at` and its label's dissolve at `labelOut`. */
export function nodeKeys(film: Film, n: GNode, labelOut: number) {
  const a = n.spec.at;
  n.cells.forEach((c) => {
    const b = Number(c.dataset.b);
    film.on((t) => {
      const u = seg(t, a + b * 0.2, a + b * 0.2 + 0.05);
      c.style.visibility = u > 0.5 ? '' : 'hidden';
    });
  });
  film.on((t) => {
    const u = t < labelOut ? seg(t, a + 0.12, a + 0.34) : 1 - seg(t, labelOut, labelOut + 0.2);
    dither(n.label, u, 2);
  });
}

/** A point on the quadratic curve from a to b through control q, at s in 0..1. */
const qpt = (a: [number, number], q: [number, number], b: [number, number], s: number): [number, number] => {
  const m = 1 - s;
  return [m * m * a[0] + 2 * m * s * q[0] + s * s * b[0], m * m * a[1] + 2 * m * s * q[1] + s * s * b[1]];
};

/** The control point that bows the edge `bend` px away from `centre`. */
export function bow(a: [number, number], b: [number, number], bend: number, centre: [number, number]): [number, number] {
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  let nx = -(b[1] - a[1]);
  let ny = b[0] - a[0];
  const l = Math.hypot(nx, ny) || 1;
  nx /= l;
  ny /= l;
  if (nx * (mx - centre[0]) + ny * (my - centre[1]) < 0) {
    nx = -nx;
    ny = -ny;
  }
  return [mx + nx * bend, my + ny * bend];
}

/**
 * Draws one edge up to u (0..1) into `g`: the hairline, and while `head` > 0 a bold head with a
 * tail of 2 px cells that thins in dither steps behind it.
 */
export function drawEdge(g: CanvasRenderingContext2D, a: [number, number], q: [number, number], b: [number, number], u: number, head: number, ink: string, alpha = 0.85) {
  if (u <= 0) return;
  const N = 64;
  const pts: [number, number][] = [];
  const n = Math.max(1, Math.ceil(N * u));
  for (let i = 0; i <= n; i++) pts.push(qpt(a, q, b, (i / n) * u));
  g.save();
  g.strokeStyle = ink;
  g.fillStyle = ink;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.globalAlpha = alpha;
  g.lineWidth = 1.2;
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts) g.lineTo(p[0], p[1]);
  g.stroke();
  if (head > 0.01) {
    // arc length back from the head
    const back: { x: number; y: number; nx: number; ny: number; d: number }[] = [];
    let d = 0;
    for (let i = pts.length - 1; i > 0 && d < 150; i--) {
      const [x1, y1] = pts[i];
      const [x0, y0] = pts[i - 1];
      const sl = Math.hypot(x1 - x0, y1 - y0) || 1;
      const nx = -(y1 - y0) / sl;
      const ny = (x1 - x0) / sl;
      for (let s = 0; s < sl && d < 150; s += 2, d += 2) back.push({ x: x1 + ((x0 - x1) * s) / sl, y: y1 + ((y0 - y1) * s) / sl, nx, ny, d });
    }
    g.globalAlpha = alpha * head;
    // the head: a short bold stroke
    g.lineWidth = 2.6;
    g.beginPath();
    let started = false;
    for (const p of back) {
      if (p.d > 14) break;
      if (!started) g.moveTo(p.x, p.y);
      else g.lineTo(p.x, p.y);
      started = true;
    }
    g.stroke();
    g.fillRect(Math.round(back[0]?.x ?? b[0]) - 2, Math.round(back[0]?.y ?? b[1]) - 2, 4, 4);
    // the tail: cells of 2 px, three wide, fewer the further from the head
    back.forEach((p, k) => {
      if (p.d < 10) return;
      const dens = clamp(1 - (p.d - 10) / 140, 0, 1);
      for (let j = -1; j <= 1; j++) {
        const keep = bayer4(k, j + 1) < dens * (j === 0 ? 1 : 0.55);
        if (keep) g.fillRect(Math.round(p.x + p.nx * j * 2) - 1, Math.round(p.y + p.ny * j * 2) - 1, 2, 2);
      }
    });
  }
  g.restore();
}
