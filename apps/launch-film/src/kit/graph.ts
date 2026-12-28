/**
 * The film's graph: nodes of dither cells, hairline edges drawn by a bright head, agent dots. One canvas, redrawn
 * from t on every frame (a pure function of t and the camera), on ink or on paper. Shared by scenes-story (the open)
 * and scenes-relate (40 to 90 s), so the two parts rhyme.
 *
 *   const g = new Graph(canvas, { theme: 'ink' });       // canvas at stage size (1920 x 1080)
 *   g.node({ id: 'm1', x: 0, y: 0, at: 45, label: 'Keep total and currency', sub: 'Memory' });
 *   g.node({ id: 'claude', x: -400, y: 0, at: 40, agent: 'claude', label: 'Claude Code' });
 *   g.edge({ from: 'claude', to: 'm1', at: 45.4 });       // a hairline drawn from `from` to `to` by a bright head
 *   g.route({ via: ['claude', 'm1'], at: 50, dur: 0.8 });  // a head travelling along edges already drawn
 *   g.ping({ id: 'm1', at: 51 });                         // a ring of cells opening round a node
 *   film.on((t) => g.draw(t, { x: 0, y: 0, zoom: 1 }));
 *
 * Space: nodes live in world px; the camera `{ x, y, zoom, ox, oy }` puts world point (x, y) at the canvas centre
 * plus (ox, oy). Zoom spreads the layout only: cells, hairlines and labels keep their screen size (markers on a
 * map), so cells stay square and crisp at any zoom. Labels other than `keep` ones fade below zoom 0.72.
 *
 * Nodes: a square of `size` x `size` cells of `cell` px (default 4 x 4 of 6 px), built cell by cell in the ordered
 * dither (the first cell ignites, each cell flashes white and settles), with a label in Inter 500 (20 px) and an
 * optional `sub` line under it in the dim tone (the schema's label: Memory, File, Session...). Shapes: `solid`,
 * `ring` (code things), `disc` (agents: Claude Code #d97757, Codex ivory, on paper ink). `lit` keys a node's
 * brightness, `move` keys an offset (blooms, gathers), `broken` keys a share of missing cells (a failure), `out`
 * dissolves it again in the same order.
 *
 * Edges: 1.2 px hairlines on a gentle curve (`bend`), drawn from `from` to `to` over `dur` by a bright head whose
 * tail thins in three dither steps (3/4, 1/2, 1/4 of its cells, as the app's send trace does); the head drains into
 * the target when it arrives. `query` edges are dotted (a lookup, not a stored relationship). An optional `label`
 * (plain words, lowercase: "modified") sits at the middle in the dim tone.
 *
 * Focus: `g.focus = (id, t) => 0..1` dims what a moment is not about: a node out of focus keeps its cells at a third
 * and loses its label, an edge takes the dimmer of its two ends. Unset, everything is in focus.
 *
 * Determinism: no clock but t, no random but seeded hashes; build all specs once, then `draw(t, cam)` per frame.
 * `g.occluders = (t) => [{ r: [x, y, w, h], a }]` names what lies over the graph (a capture, a caption): a label
 * under one, or within 48 px of the frame's edge, fades rather than show cut.
 * `g.collect = true` makes each paint record the label and node boxes it drew in `g.boxes` (for layout checks).
 */
import { bayer8, clamp, hashStr, key, seg, type Key } from '@devpilot/cines';

export type Theme = 'ink' | 'paper';
export type Keys = readonly Key[];
export type Pt = readonly [number, number];
export type Side = 'right' | 'left' | 'above' | 'below';

export interface Cam {
  x: number;
  y: number;
  zoom: number;
  /** screen offset of the camera centre from the canvas centre, px */
  ox?: number;
  oy?: number;
}

export interface NodeSpec {
  id: string;
  x: number;
  y: number;
  /** global seconds the build starts */
  at: number;
  /** build length, s (0.42) */
  dur?: number;
  label?: string;
  sub?: string;
  /** when the label shows, if not with the build */
  labelAt?: number;
  /** when the label fades (0.4 s), the node staying */
  labelOut?: number;
  /** cells per side (4; agents 6) */
  size?: number;
  /** px per cell (6) */
  cell?: number;
  shape?: 'solid' | 'ring' | 'disc';
  agent?: 'claude' | 'codex';
  side?: Side;
  /** brightness 0..1 over global t */
  lit?: Keys;
  /** offset from (x, y) over global t, world px */
  move?: readonly Key<[number, number]>[];
  /** global seconds it dissolves away (0.35 s) */
  out?: number;
  /** label stays when zoomed out */
  keep?: boolean;
  /** share of cells missing, 0..1, over global t (a failure) */
  broken?: Keys;
  /** label in Geist Mono (a command, a path) */
  mono?: boolean;
  /** label px (20) */
  font?: number;
}

export interface EdgeSpec {
  from: string;
  to: string;
  at: number;
  /** how long the head takes, s (0.45) */
  dur?: number;
  /** curvature, share of the length to the side (0.12); negative bends the other way */
  bend?: number;
  label?: string;
  lit?: Keys;
  out?: number;
  /** a lookup, not a stored relationship: drawn dotted */
  query?: boolean;
}

export interface RouteSpec {
  /** node ids in order; each consecutive pair must be joined by an edge (either direction) */
  via: string[];
  at: number;
  dur: number;
  /** the head carries a small solid node (a memory travelling) */
  carry?: boolean;
  /** seconds the lit path stays bright after the head arrives (0.6) */
  stay?: number;
  /** colour of the carried node: an agent's */
  agent?: 'claude' | 'codex';
}

export interface PingSpec {
  id: string;
  at: number;
  dur?: number;
  /** cells the ring travels out (6) */
  reach?: number;
}

type RGB = readonly [number, number, number];
interface Palette {
  cell: RGB;
  flash: RGB;
  line: RGB;
  lineAlpha: number;
  hot: RGB;
  label: RGB;
  sub: RGB;
  claude: RGB;
  codex: RGB;
}

export const PALETTES: Record<Theme, Palette> = {
  ink: {
    cell: [242, 241, 238],
    flash: [255, 255, 255],
    line: [242, 241, 238],
    lineAlpha: 0.34,
    hot: [255, 255, 255],
    label: [242, 241, 238],
    sub: [164, 163, 158],
    claude: [217, 119, 87],
    codex: [242, 241, 238],
  },
  paper: {
    cell: [20, 20, 20],
    flash: [0, 0, 0],
    line: [20, 20, 20],
    lineAlpha: 0.4,
    hot: [0, 0, 0],
    label: [20, 20, 20],
    sub: [139, 138, 132],
    claude: [217, 119, 87],
    codex: [20, 20, 20],
  },
};

const rgba = (c: RGB, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${Math.round(clamp(a, 0, 1) * 1000) / 1000})`;
const mix = (a: RGB, b: RGB, u: number): RGB => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];

/** 1D ordered dither of period 4: a share d of the cells is on (3 of 4 at 3/4, 2 at 1/2, 1 at 1/4). */
const B4 = [0.125, 0.625, 0.375, 0.875];
const on1d = (k: number, d: number) => B4[((k % 4) + 4) % 4] < d;

const FONT = '"Inter Variable", Inter, ui-sans-serif, system-ui, sans-serif';
const MONO = '"Geist Mono Variable", ui-monospace, Menlo, Consolas, monospace';

/** Waits for the faces the graph draws with (a canvas does not load a face by itself). */
export async function graphFonts() {
  await Promise.all([
    document.fonts.load(`500 20px ${FONT}`),
    document.fonts.load(`450 16px ${FONT}`),
    document.fonts.load(`500 18px ${MONO}`),
  ]).catch(() => undefined);
}

interface Poly {
  pts: Float32Array;
  len: Float32Array;
  total: number;
}

/** Samples a quadratic curve from a to b, bent by `bend` of its length, trimmed by ra at a and rb at b. */
function curve(a: Pt, b: Pt, bend: number, ra: number, rb: number, n = 28): Poly | null {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const d = Math.hypot(dx, dy);
  if (d < ra + rb + 4) return null;
  const nx = -dy / d;
  const ny = dx / d;
  const cx = (a[0] + b[0]) / 2 + nx * bend * d;
  const cy = (a[1] + b[1]) / 2 + ny * bend * d;
  // trim by parameter: close enough for a gentle curve
  const t0 = ra / d;
  const t1 = 1 - rb / d;
  const pts = new Float32Array((n + 1) * 2);
  const len = new Float32Array(n + 1);
  let total = 0;
  for (let i = 0; i <= n; i++) {
    const u = t0 + ((t1 - t0) * i) / n;
    const v = 1 - u;
    const x = v * v * a[0] + 2 * v * u * cx + u * u * b[0];
    const y = v * v * a[1] + 2 * v * u * cy + u * u * b[1];
    pts[i * 2] = x;
    pts[i * 2 + 1] = y;
    if (i) total += Math.hypot(x - pts[i * 2 - 2], y - pts[i * 2 - 1]);
    len[i] = total;
  }
  return { pts, len, total };
}

function concat(polys: Poly[]): Poly | null {
  if (!polys.length) return null;
  const n = polys.reduce((s, p) => s + p.len.length, 0);
  const pts = new Float32Array(n * 2);
  const len = new Float32Array(n);
  let k = 0;
  let base = 0;
  for (const p of polys) {
    for (let i = 0; i < p.len.length; i++, k++) {
      pts[k * 2] = p.pts[i * 2];
      pts[k * 2 + 1] = p.pts[i * 2 + 1];
      len[k] = base + p.len[i];
    }
    base += p.total;
  }
  return { pts, len, total: base };
}

function reverse(p: Poly): Poly {
  const n = p.len.length;
  const pts = new Float32Array(n * 2);
  const len = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const j = n - 1 - i;
    pts[i * 2] = p.pts[j * 2];
    pts[i * 2 + 1] = p.pts[j * 2 + 1];
    len[i] = p.total - p.len[j];
  }
  return { pts, len, total: p.total };
}

/** The point at arc length s. */
function at(p: Poly, s: number): [number, number] {
  s = clamp(s, 0, p.total);
  let i = 1;
  while (i < p.len.length - 1 && p.len[i] < s) i++;
  const l0 = p.len[i - 1];
  const l1 = p.len[i];
  const u = l1 > l0 ? (s - l0) / (l1 - l0) : 0;
  return [p.pts[i * 2 - 2] + (p.pts[i * 2] - p.pts[i * 2 - 2]) * u, p.pts[i * 2 - 1] + (p.pts[i * 2 + 1] - p.pts[i * 2 - 1]) * u];
}

/** Strokes the stretch [s0, s1] of a polyline. */
function strokeSpan(g: CanvasRenderingContext2D, p: Poly, s0: number, s1: number) {
  s0 = clamp(s0, 0, p.total);
  s1 = clamp(s1, 0, p.total);
  if (s1 - s0 < 0.5) return;
  g.beginPath();
  const a = at(p, s0);
  g.moveTo(a[0], a[1]);
  for (let i = 0; i < p.len.length; i++) {
    if (p.len[i] <= s0) continue;
    if (p.len[i] >= s1) break;
    g.lineTo(p.pts[i * 2], p.pts[i * 2 + 1]);
  }
  const b = at(p, s1);
  g.lineTo(b[0], b[1]);
  g.stroke();
}

/** Dots along [s0, s1], one per 2 px, on where the 1D dither says (density d). Path-anchored: dots never crawl. */
function dotSpan(g: CanvasRenderingContext2D, p: Poly, s0: number, s1: number, d: number, size = 1.6) {
  s0 = Math.max(0, s0);
  s1 = Math.min(p.total, s1);
  const step = 2;
  for (let k = Math.ceil(s0 / step); k * step <= s1; k++) {
    if (!on1d(k, d)) continue;
    const [x, y] = at(p, k * step);
    g.fillRect(x - size / 2, y - size / 2, size, size);
  }
}

export interface TraceLook {
  /** colour of the head and its tail */
  hot: RGB;
  /** solid bright length behind the head, px */
  solid?: number;
  /** length of each of the three dither steps, px */
  step?: number;
  width?: number;
}

/**
 * The head and its tail at arc length h on a polyline: a bright solid stretch, then three dither steps (3/4, 1/2,
 * 1/4), then nothing. Only the part on the path (s <= total) is drawn, so a head past the end drains into it.
 */
export function drawTrace(g: CanvasRenderingContext2D, p: Poly, h: number, look: TraceLook, alpha = 1) {
  const solid = look.solid ?? 28;
  const step = look.step ?? 22;
  g.save();
  g.strokeStyle = rgba(look.hot, alpha);
  g.fillStyle = rgba(look.hot, alpha);
  g.lineWidth = look.width ?? 1.6;
  g.lineCap = 'butt';
  strokeSpan(g, p, h - solid, Math.min(h, p.total));
  const dens = [0.75, 0.5, 0.25];
  for (let i = 0; i < 3; i++) dotSpan(g, p, h - solid - step * (i + 1), Math.min(h - solid - step * i, p.total), dens[i]);
  if (h >= 0 && h <= p.total) {
    const [x, y] = at(p, h);
    g.fillRect(Math.round(x) - 1.5, Math.round(y) - 1.5, 3, 3);
  }
  g.restore();
}

interface Node extends NodeSpec {
  seed: number;
}

/** Something over the graph at t: a rect on the stage and how far it is in (0..1). */
export interface Occluder {
  r: readonly [number, number, number, number];
  a: number;
}

/** A label or a node's square as last painted, stage px (with `collect`). */
export interface LabelBox {
  id: string;
  kind: 'node' | 'label' | 'edge';
  x: number;
  y: number;
  w: number;
  h: number;
  a: number;
}

export class Graph {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  theme: Theme;
  readonly nodes = new Map<string, Node>();
  readonly edges: EdgeSpec[] = [];
  readonly routes: RouteSpec[] = [];
  readonly pings: PingSpec[] = [];
  /** brightness of everything at t (a power cut, a restart): multiplies every node and edge */
  master: (t: number) => number = () => 1;
  /** zoom below which labels that are not `keep` fade */
  labelZoom = 0.72;
  /** nodes that ignore `master` (and edges between two of them): what survives a restart */
  steady = new Set<string>();
  /** 0..1 per node at t: what the moment is about (1) and what it is not (0); null: everything */
  focus: ((id: string, t: number) => number) | null = null;
  /** px from the frame's edge within which a label fades out (0: never) */
  labelMargin = 48;
  /** every label's size and spacing, times this (1: as designed; the Relate world reads larger at phone size) */
  labelScale = 1;
  /** what lies over the graph at t (captures, captions): labels under one fade, never show cut */
  occluders: ((t: number) => readonly Occluder[]) | null = null;
  /** record what each paint draws in `boxes` (layout checks only) */
  collect = false;
  boxes: LabelBox[] = [];

  constructor(canvas: HTMLCanvasElement, opts: { theme?: Theme } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.theme = opts.theme ?? 'ink';
  }

  node(n: NodeSpec) {
    this.nodes.set(n.id, { ...n, seed: hashStr(n.id) });
    return this;
  }
  /** An agent: a disc of cells in its own colour (Claude Code #d97757, Codex ivory). */
  agent(n: NodeSpec & { agent: 'claude' | 'codex' }) {
    return this.node({ size: 6, shape: 'disc', font: 22, keep: true, ...n });
  }
  edge(e: EdgeSpec) {
    this.edges.push(e);
    return this;
  }
  route(r: RouteSpec) {
    this.routes.push(r);
    return this;
  }
  ping(p: PingSpec) {
    this.pings.push(p);
    return this;
  }

  /** Where a node stands in world px at t (its place plus its `move`). */
  world(id: string, t: number): [number, number] {
    const n = this.nodes.get(id);
    if (!n) return [0, 0];
    const m = n.move ? key(t, n.move) : [0, 0];
    return [n.x + m[0], n.y + m[1]];
  }

  /** Where a node stands on the canvas at t under the camera. */
  screen(id: string, t: number, cam: Cam): [number, number] {
    return this.project(this.world(id, t), cam);
  }

  project(p: Pt, cam: Cam): [number, number] {
    return [(p[0] - cam.x) * cam.zoom + this.canvas.width / 2 + (cam.ox ?? 0), (p[1] - cam.y) * cam.zoom + this.canvas.height / 2 + (cam.oy ?? 0)];
  }

  /** half the node's drawn size, px */
  radius(id: string) {
    const n = this.nodes.get(id);
    if (!n) return 0;
    return ((n.size ?? 4) * (n.cell ?? 6)) / 2;
  }

  /** Build progress of a node at t: 0 before, 1 once whole (before `out`). */
  built(id: string, t: number) {
    const n = this.nodes.get(id);
    if (!n) return 0;
    return seg(t, n.at, n.at + (n.dur ?? 0.42));
  }

  private fo(id: string, t: number) {
    return this.focus ? clamp(this.focus(id, t), 0, 1) : 1;
  }

  private lit(keys: Keys | undefined, t: number, steady = false) {
    return (keys ? clamp(key(t, keys), 0, 1) : 1) * (steady ? 1 : this.master(t));
  }

  private nodeColor(n: Node, p: Palette): RGB {
    return n.agent ? p[n.agent] : p.cell;
  }

  /** The curve of an edge on screen, from `from` to `to`. */
  edgePoly(e: EdgeSpec, t: number, cam: Cam) {
    const a = this.screen(e.from, t, cam);
    const b = this.screen(e.to, t, cam);
    return curve(a, b, e.bend ?? 0.12, this.radius(e.from) + 7, this.radius(e.to) + 7);
  }

  private findEdge(a: string, b: string) {
    for (const e of this.edges) {
      if (e.from === a && e.to === b) return { e, rev: false };
      if (e.from === b && e.to === a) return { e, rev: true };
    }
    return null;
  }

  routePoly(r: RouteSpec, t: number, cam: Cam) {
    const parts: Poly[] = [];
    for (let i = 0; i < r.via.length - 1; i++) {
      const f = this.findEdge(r.via[i], r.via[i + 1]);
      if (!f) continue;
      const p = this.edgePoly(f.e, t, cam);
      if (p) parts.push(f.rev ? reverse(p) : p);
    }
    return concat(parts);
  }

  /** Clears the canvas and draws the graph at t. */
  draw(t: number, cam: Cam) {
    const g = this.ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.paint(g, t, cam);
  }

  /** Draws the graph at t into a context without clearing it (for scenes that composite). */
  paint(g: CanvasRenderingContext2D, t: number, cam: Cam) {
    const P = PALETTES[this.theme];
    const W = this.canvas.width;
    const H = this.canvas.height;
    const labelFade = seg(cam.zoom, this.labelZoom - 0.12, this.labelZoom);
    const boxes: LabelBox[] | null = this.collect ? (this.boxes = []) : null;
    const occ = this.occluders ? this.occluders(t) : [];

    // ── edges: the settled hairline up to the head, the head and its tail, the label
    g.lineCap = 'round';
    for (const e of this.edges) {
      if (t < e.at) continue;
      const steady = this.steady.has(e.from) && this.steady.has(e.to);
      const ef = Math.min(this.fo(e.from, t), this.fo(e.to, t));
      const lit = this.lit(e.lit, t, steady) * (e.out != null ? 1 - seg(t, e.out, e.out + 0.3) : 1) * (0.3 + 0.7 * ef);
      if (lit <= 0.002) continue;
      const p = this.edgePoly(e, t, cam);
      if (!p) continue;
      const dur = e.dur ?? 0.45;
      const u = seg(t, e.at, e.at + dur, 'inOutCubic');
      // after it arrives the head runs on past the end at its last speed, so the tail drains into the target
      const drain = (p.total * 1.6) / dur;
      const h = u < 1 ? u * p.total : p.total + (t - e.at - dur) * drain;
      g.strokeStyle = rgba(P.line, P.lineAlpha * lit);
      g.fillStyle = rgba(P.line, P.lineAlpha * 1.4 * lit);
      g.lineWidth = 1.2;
      if (e.query) dotSpan(g, p, 0, Math.min(h, p.total), 0.5, 1.4);
      else strokeSpan(g, p, 0, Math.min(h, p.total));
      if (h < p.total + 140) drawTrace(g, p, h, { hot: P.hot }, lit);
      if (e.label) {
        const la = seg(h, p.total * 0.55, p.total * 0.9) * lit * labelFade * ef;
        if (la > 0.01) {
          const [mx, my] = at(p, p.total / 2);
          const ls = this.labelScale;
          g.font = `450 ${17 * ls}px ${FONT}`;
          const w = g.measureText(e.label).width;
          const lv = la * this.clear(mx - w / 2, my - 19 * ls, w, 16 * ls, occ);
          if (lv > 0.01) {
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillStyle = rgba(P.sub, lv);
            g.fillText(e.label, mx, my - 11 * ls);
            if (boxes) boxes.push({ id: `${e.from}>${e.to}`, kind: 'edge', x: mx - w / 2, y: my - 19 * ls, w, h: 16 * ls, a: lv });
          }
        }
      }
    }

    // ── routes: a head running along edges already drawn, the path behind it lit for a moment
    for (const r of this.routes) {
      if (t < r.at) continue;
      const stay = r.stay ?? 0.6;
      const fade = 1 - seg(t, r.at + r.dur + stay, r.at + r.dur + stay + 0.5);
      if (fade <= 0) continue;
      const p = this.routePoly(r, t, cam);
      if (!p) continue;
      const u = seg(t, r.at, r.at + r.dur, 'inOutCubic');
      const h = u < 1 ? u * p.total : p.total + (t - r.at - r.dur) * ((p.total * 1.6) / r.dur);
      const m = this.master(t);
      g.strokeStyle = rgba(P.hot, 0.62 * fade * m);
      g.lineWidth = 1.2;
      strokeSpan(g, p, 0, Math.min(h, p.total));
      drawTrace(g, p, h, { hot: P.hot, solid: 44, step: 28, width: 1.8 }, m);
      if (r.carry && u > 0 && u < 1) {
        const [x, y] = at(p, h);
        const c = r.agent ? P[r.agent] : P.hot;
        g.fillStyle = rgba(c, m);
        // a node in miniature: 2 x 2 cells of 5 px
        const x0 = Math.round(x - 5);
        const y0 = Math.round(y - 5);
        for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) g.fillRect(x0 + i * 5, y0 + j * 5, 4, 4);
      }
    }

    // ── nodes: cells in ordered-dither order, each flashing as it is born
    const labels: (() => void)[] = [];
    for (const n of this.nodes.values()) {
      if (t < n.at) continue;
      const nf = this.fo(n.id, t);
      const lit = this.lit(n.lit, t, this.steady.has(n.id)) * (0.34 + 0.66 * nf);
      if (lit <= 0.002) continue;
      const outU = n.out != null ? seg(t, n.out, n.out + 0.35) : 0;
      if (outU >= 1) continue;
      const [sx, sy] = this.screen(n.id, t, cam);
      const size = n.size ?? 4;
      const cell = n.cell ?? 6;
      const total = size * cell;
      if (sx < -total - 600 || sx > W + total + 600 || sy < -total - 100 || sy > H + total + 100) continue;
      const u = seg(t, n.at, n.at + (n.dur ?? 0.42));
      const broken = n.broken ? clamp(key(t, n.broken), 0, 1) : 0;
      const base = this.nodeColor(n, P);
      const flashC = n.agent === 'claude' ? mix(P.claude, [255, 236, 226], 0.7) : P.flash;
      const x0 = Math.round(sx - total / 2);
      const y0 = Math.round(sy - total / 2);
      const gap = cell >= 4 ? 1 : 0;
      const r2 = (size / 2) ** 2 + 0.6;
      for (let j = 0; j < size; j++) {
        for (let i = 0; i < size; i++) {
          if (n.shape === 'ring' && i > 0 && j > 0 && i < size - 1 && j < size - 1) continue;
          if (n.shape === 'disc' && (i + 0.5 - size / 2) ** 2 + (j + 0.5 - size / 2) ** 2 > r2) continue;
          const th = bayer8(i, j);
          if (u <= th) continue;
          if (outU > th) continue;
          if (broken > 0 && ((hashStr(`${n.seed}:${i}:${j}`) % 1000) / 1000) < broken) continue;
          const f = clamp(1 - (u - th) / 0.28, 0, 1);
          const c = f > 0 ? mix(base, flashC, f) : base;
          g.fillStyle = rgba(c, lit * (0.92 + 0.08 * f));
          g.fillRect(x0 + i * cell, y0 + j * cell, cell - gap, cell - gap);
        }
      }
      if (boxes && u > 0 && outU < 1) boxes.push({ id: n.id, kind: 'node', x: x0, y: y0, w: total, h: total, a: lit });
      if (n.label) {
        const la0 = n.labelAt ?? n.at + (n.dur ?? 0.42) * 0.5;
        const lo = n.labelOut != null ? 1 - seg(t, n.labelOut, n.labelOut + 0.4) : 1;
        const la = seg(t, la0, la0 + 0.3, 'outCubic') * lit * (1 - outU) * (n.keep ? 1 : labelFade) * nf * lo;
        if (la > 0.01) labels.push(() => this.label(g, n, x0, y0, total, la, P, occ));
      }
    }

    // ── pings: a square ring of cells that opens round a node and thins in dither steps
    for (const pg of this.pings) {
      const dur = pg.dur ?? 0.6;
      if (t < pg.at || t > pg.at + dur) continue;
      const n = this.nodes.get(pg.id);
      if (!n) continue;
      const k = seg(t, pg.at, pg.at + dur, 'outCubic');
      const [sx, sy] = this.screen(n.id, t, cam);
      const cell = n.cell ?? 6;
      const half = ((n.size ?? 4) * cell) / 2 + cell + k * (pg.reach ?? 6) * cell;
      const side = Math.round((half * 2) / cell);
      const x0 = Math.round(sx - (side * cell) / 2);
      const y0 = Math.round(sy - (side * cell) / 2);
      const d = (1 - k) * 0.9;
      g.fillStyle = rgba(this.nodeColor(n, P), (1 - k * 0.6) * this.master(t));
      let q = 0;
      for (let i = 0; i < side; i++) {
        for (const [cx, cy] of [[i, 0], [side - 1 - i, side - 1], [0, side - 1 - i], [side - 1, i]] as const) {
          if (B4[q++ % 4] < d) g.fillRect(x0 + cx * cell, y0 + cy * cell, cell - 2, cell - 2);
        }
      }
    }

    for (const l of labels) l();
  }

  private label(g: CanvasRenderingContext2D, n: Node, x0: number, y0: number, total: number, a: number, P: Palette, occ: readonly Occluder[]) {
    const side = n.side ?? 'right';
    const ls = this.labelScale;
    const px = (n.font ?? 20) * ls;
    const slide = (1 - a) * 6;
    const main = `${n.agent ? 560 : 500} ${px}px ${n.mono ? MONO : FONT}`;
    const subF = `450 ${18 * ls}px ${FONT}`;
    g.textBaseline = 'middle';
    const cy = y0 + total / 2;
    let lx: number;
    let ly: number;
    let sy: number;
    let align: CanvasTextAlign;
    if (side === 'right' || side === 'left') {
      align = side === 'right' ? 'left' : 'right';
      lx = side === 'right' ? x0 + total + 14 - slide : x0 - 14 + slide;
      ly = n.sub ? cy - 10 * ls : cy;
      sy = cy + 13 * ls;
    } else {
      align = 'center';
      lx = x0 + total / 2;
      if (side === 'below') {
        ly = y0 + total + 20 * ls + slide;
        sy = ly + 22 * ls;
      } else {
        ly = y0 - (n.sub ? 42 : 20) * ls - slide;
        sy = ly + 22 * ls;
      }
    }
    // the box it takes, so a label at the frame's edge or under a capture fades instead of being cut
    g.font = main;
    let w = g.measureText(n.label!).width;
    if (n.sub) {
      g.font = subF;
      w = Math.max(w, g.measureText(n.sub).width);
    }
    const x = align === 'left' ? lx : align === 'right' ? lx - w : lx - w / 2;
    const top = ly - px * 0.55;
    const bottom = n.sub ? sy + 9 * ls : ly + px * 0.55;
    a *= this.clear(x, top, w, bottom - top, occ);
    if (a <= 0.01) return;
    g.textAlign = align;
    g.font = main;
    g.fillStyle = rgba(P.label, a);
    g.fillText(n.label!, lx, ly);
    if (n.sub) {
      g.font = subF;
      g.fillStyle = rgba(P.sub, a);
      g.fillText(n.sub, lx, sy);
    }
    if (this.collect) this.boxes.push({ id: n.id, kind: 'label', x, y: top, w, h: bottom - top, a });
  }

  /** 0..1: how clear a label's box is of the frame's edge (48 px) and of what lies over the graph (24 px). */
  private clear(x: number, y: number, w: number, h: number, occ: readonly Occluder[]) {
    const m = Math.min(x, this.canvas.width - x - w, y, this.canvas.height - y - h);
    let v = this.labelMargin > 0 ? clamp((m - 8) / (this.labelMargin - 8), 0, 1) : 1;
    for (const o of occ) {
      if (v <= 0) break;
      if (o.a <= 0) continue;
      const [ox, oy, ow, oh] = o.r;
      const gap = Math.max(ox - (x + w), x - (ox + ow), oy - (y + h), y - (oy + oh));
      v *= 1 - clamp(o.a, 0, 1) * clamp(1 - gap / 24, 0, 1);
    }
    return v;
  }
}

/** A canvas at the stage's size, absolutely placed, for a graph or an overlay. */
export function stageCanvas(parent: HTMLElement, w = 1920, h = 1080, cls = 'gcanvas') {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.className = cls;
  c.style.cssText = `position:absolute;left:0;top:0;width:${w}px;height:${h}px`;
  parent.append(c);
  return c;
}

export { curve as graphCurve };
export type { Poly };
