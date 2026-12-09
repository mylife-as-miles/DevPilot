import { useMemo, type CSSProperties } from 'react';
import type { ProviderId } from '@shared/protocol';
import { BAYER4, cellsByRank, MARK_16 } from './mark-cells';
import { MARK_CODE_PATH, MARK_EARS_PATH, MARK_HEAD_PATH, MARK_WEIGHT, MARK_WEIGHT_SMALL, markAntennaePath } from './mark-shape';
import './art.css';

/**
 * Devpilot's mark, a robot's head (brand/README.md, the geometry in mark-shape.ts): antennae, ear
 * plates and a visor holding `</>`, flat in one colour, the visor cut out so the ground shows
 * through. The small mark (heavier antennae, a bolder `</>`) at 24 px and below. The same geometry draws
 * the app icon (scripts/make-icon.mjs) and the favicon (public/favicon.svg).
 *
 * `cells`: the mark that builds out of the app's ordered dither (home's, the welcome's, the web
 * page's). Over the vector it holds its cells (mark-cells.ts, 16 x 16 over the same box), hidden at
 * rest: `buildMark` switches them on rank by rank and hands over to the vector, so at rest it is
 * exactly the plain mark; `markEcho` lights an antenna tip for a keystroke.
 */

const BODY = {
  regular: { antennae: markAntennaePath(MARK_WEIGHT) + MARK_EARS_PATH, stroke: MARK_WEIGHT.stroke },
  small: { antennae: markAntennaePath(MARK_WEIGHT_SMALL) + MARK_EARS_PATH, stroke: MARK_WEIGHT_SMALL.stroke },
};

/** The mark's paths in its 100-unit box: filled by the holder's `fill`, the `</>` stroked in `--text`. */
export function MarkBody({ small }: { small: boolean }) {
  const b = small ? BODY.small : BODY.regular;
  return (
    <>
      <path d={b.antennae} />
      <path d={MARK_HEAD_PATH} fillRule="evenodd" />
      <path d={MARK_CODE_PATH} fill="none" stroke="var(--text)" strokeWidth={b.stroke} strokeLinecap="round" strokeLinejoin="round" />
    </>
  );
}

const RANKS = cellsByRank(MARK_16);
/** The antenna tips (the balls' centres) in the 100-unit box, for the keystroke echo. */
const TIPS = [
  [26.5, 13.6],
  [73.5, 13.6],
] as const;

const reducedMotionNow = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** One rank of cells after another: ms between ranks, and each rank's fade. */
const RANK_STEP = 16;
const RANK_FADE = 120;
/** The cells hand over to the vector in this (opacity only: the two stand on the same box). */
const HAND_OVER = 110;

/**
 * Builds a cell-drawn mark (`<LogoMark cells>`) the way the launch does (LaunchLayer.tsx): its cells
 * switch on in ordered-dither order, each rank with a short fade, then the cells hand over to the
 * vector. Opacity only, about 490 ms after `delay`. Nothing is left: at rest the mark is the vector.
 */
export function buildMark(root: Element | null, delay = 0) {
  if (!root || reducedMotionNow()) return;
  const cells = root.querySelector<SVGGElement>('.logo-cells');
  const vec = root.querySelector<SVGGElement>('.logo-vec');
  if (!cells || !vec) return;
  const built = 15 * RANK_STEP + RANK_FADE;
  const total = built + HAND_OVER;
  const at = built / total;
  cells.querySelectorAll<SVGPathElement>('path[data-rank]').forEach((p) => {
    p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: RANK_FADE, delay: delay + Number(p.dataset.rank) * RANK_STEP, easing: 'ease-out', fill: 'backwards' });
  });
  // The vector comes in under the solid cells, then the cells go off it: never both part-way, so the
  // mark never dims in the hand-over.
  const mid = (built + HAND_OVER / 2) / total;
  cells.animate([{ opacity: 1 }, { opacity: 1, offset: mid }, { opacity: 0 }], { duration: total, delay, fill: 'backwards' });
  vec.animate([{ opacity: 0 }, { opacity: 0, offset: at }, { opacity: 1, offset: mid }, { opacity: 1 }], { duration: total, delay, fill: 'backwards' });
}

/**
 * The cells ripple once in dither order (the welcome's mark on a change of step): the vector melts
 * into the cells (same box, so only the edges and the code change), each rank dips and comes back
 * (rank 0 first going forward, the last rank first going back), and the vector takes over again.
 * Opacity only, about 520 ms.
 */
export function rippleMark(root: Element | null, back = false) {
  if (!root || reducedMotionNow()) return;
  const cells = root.querySelector<SVGGElement>('.logo-cells');
  const vec = root.querySelector<SVGGElement>('.logo-vec');
  if (!cells || !vec) return;
  const melt = 60;
  const step = 12;
  const dip = 180;
  const total = melt + 15 * step + dip + HAND_OVER;
  const ease = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
  cells.querySelectorAll<SVGPathElement>('path[data-rank]').forEach((p) => {
    const rank = Number(p.dataset.rank);
    p.animate([{ opacity: 1 }, { opacity: 0.15, offset: 0.35 }, { opacity: 1 }], { duration: dip, delay: melt + (back ? 15 - rank : rank) * step, easing: ease });
  });
  // The cells (drawn over the vector) come in over it, then the vector goes from under them; back the
  // other way round. One of the two is always solid, so the mark never dims between them.
  const a = melt / 2 / total;
  const b = melt / total;
  const c = (total - HAND_OVER) / total;
  const d = (total - HAND_OVER / 2) / total;
  cells.animate([{ opacity: 0 }, { opacity: 1, offset: a }, { opacity: 1, offset: d }, { opacity: 0 }], { duration: total });
  vec.animate([{ opacity: 1 }, { opacity: 1, offset: a }, { opacity: 0, offset: b }, { opacity: 0, offset: c }, { opacity: 1, offset: d }, { opacity: 1 }], { duration: total });
}

/** The mark answers a keystroke: one antenna tip lights and fades, the left and the right in turn. Never a loop. */
let echoNext = 0;
export function markEcho(root: Element | null) {
  if (!root || reducedMotionNow()) return;
  const tips = root.querySelectorAll<SVGCircleElement>('circle[data-echo]');
  const tip = tips[echoNext++ % Math.max(1, tips.length)];
  tip?.animate(
    [
      { opacity: 0.7, transform: 'scale(0.72)' },
      { opacity: 0, transform: 'scale(1.18)' },
    ],
    { duration: 320, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
  );
}

/** Device pixels per layout pixel, including the Interface size zoom (read without a style flush). */
function deviceScale() {
  if (typeof window === 'undefined') return 1;
  const zoom = Number(document.documentElement.style.getPropertyValue('--ui-zoom')) || 1;
  return (window.devicePixelRatio || 1) * zoom;
}

/**
 * The cells of a mark drawn in a `size` box, one path per dither rank, in layout pixels: the grid
 * covers the whole box (as the vector does, so the two stand on each other), every edge on a whole
 * device pixel (cells of 2 or 3 device pixels at home's 36 px: never a half pixel, never a seam).
 */
function rankPaths(size: number) {
  const k = deviceScale();
  const n = MARK_16.length;
  const edge = (i: number) => Math.round((i * size * k) / n) / k;
  return RANKS.map((d) =>
    d.replace(/M(\d+) (\d+)h1v1h-1z/g, (_, c: string, r: string) => {
      const x0 = edge(+c);
      const y0 = edge(+r);
      return `M${x0} ${y0}H${edge(+c + 1)}V${edge(+r + 1)}H${x0}Z`;
    }),
  );
}

export function LogoMark({ size = 22, className, cells = false }: { size?: number; className?: string; cells?: boolean }) {
  const small = size <= 24;
  const ranks = useMemo(() => (cells ? rankPaths(size) : null), [cells, size]);
  if (ranks) {
    return (
      <span className={`logo-mark ${className ?? ''}`} style={{ width: size, height: size }}>
        <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden>
          <g className="logo-vec" fill="var(--text)" transform={`scale(${size / 100})`}>
            <MarkBody small={small} />
          </g>
          <g className="logo-cells" fill="var(--text)" opacity={0} shapeRendering="crispEdges">
            {ranks.map((d, i) => (
              <path key={i} data-rank={i} d={d} />
            ))}
          </g>
          <g transform={`scale(${size / 100})`} fill="none" stroke="var(--text)">
            {TIPS.map(([x, y], i) => (
              <circle key={i} data-echo={i} className="logo-echo" cx={x} cy={y} r={9.5} strokeWidth={1} vectorEffect="non-scaling-stroke" opacity={0} />
            ))}
          </g>
        </svg>
      </span>
    );
  }
  return (
    <span className={`logo-mark ${className ?? ''}`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" width={size} height={size} fill="var(--text)" aria-hidden>
        <MarkBody small={small} />
      </svg>
    </span>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return <span className={`wordmark ${className ?? ''}`}>Devpilot</span>;
}

/**
 * The agents' own product marks, so Claude Code and Codex are recognisable at a glance.
 * Paths come from @lobehub/icons-static-svg (MIT; see README, third-party marks): Claude's
 * starburst and the Codex mark. Claude and Codex are trademarks of Anthropic and OpenAI,
 * used only to identify those products. Demo keeps Sable's own tile mark.
 */
const CLAUDE_PATH =
  'M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z';
const CODEX_PATH =
  'M8.086.457a6.105 6.105 0 013.046-.415c1.333.153 2.521.72 3.564 1.7a.117.117 0 00.107.029c1.408-.346 2.762-.224 4.061.366l.063.03.154.076c1.357.703 2.33 1.77 2.918 3.198.278.679.418 1.388.421 2.126a5.655 5.655 0 01-.18 1.631.167.167 0 00.04.155 5.982 5.982 0 011.578 2.891c.385 1.901-.01 3.615-1.183 5.14l-.182.22a6.063 6.063 0 01-2.934 1.851.162.162 0 00-.108.102c-.255.736-.511 1.364-.987 1.992-1.199 1.582-2.962 2.462-4.948 2.451-1.583-.008-2.986-.587-4.21-1.736a.145.145 0 00-.14-.032c-.518.167-1.04.191-1.604.185a5.924 5.924 0 01-2.595-.622 6.058 6.058 0 01-2.146-1.781c-.203-.269-.404-.522-.551-.821a7.74 7.74 0 01-.495-1.283 6.11 6.11 0 01-.017-3.064.166.166 0 00.008-.074.115.115 0 00-.037-.064 5.958 5.958 0 01-1.38-2.202 5.196 5.196 0 01-.333-1.589 6.915 6.915 0 01.188-2.132c.45-1.484 1.309-2.648 2.577-3.493.282-.188.55-.334.802-.438.286-.12.573-.22.861-.304a.129.129 0 00.087-.087A6.016 6.016 0 015.635 2.31C6.315 1.464 7.132.846 8.086.457zm-.804 7.85a.848.848 0 00-1.473.842l1.694 2.965-1.688 2.848a.849.849 0 001.46.864l1.94-3.272a.849.849 0 00.007-.854l-1.94-3.393zm5.446 6.24a.849.849 0 000 1.695h4.848a.849.849 0 000-1.696h-4.848z';

export function ProviderMark({ provider, size = 16, className, style }: { provider: ProviderId; size?: number; className?: string; style?: CSSProperties }) {
  const common = { width: size, height: size, className: `provider-mark ${className ?? ''}`, style, 'aria-hidden': true } as const;
  if (provider === 'claude') {
    return (
      <svg {...common} viewBox="0 0 24 24" data-provider="claude">
        <path d={CLAUDE_PATH} fill="currentColor" />
      </svg>
    );
  }
  if (provider === 'codex') {
    // The solid silhouette carries more ink than the starburst: a slightly wider box evens them out.
    return (
      <svg {...common} viewBox="-0.9 -0.9 25.8 25.8" data-provider="codex">
        <path d={CODEX_PATH} fill="currentColor" fillRule="evenodd" clipRule="evenodd" />
      </svg>
    );
  }
  if (provider === 'opencode') {
    // A square frame holding a block: the shape of OpenCode's own mark, drawn here as plain geometry.
    return (
      <svg {...common} viewBox="0 0 24 24" data-provider="opencode">
        <path fillRule="evenodd" clipRule="evenodd" d="M4 2h16v20H4V2zm4 4v12h8V6H8z" fill="currentColor" />
        <rect x="8" y="12" width="8" height="6" fill="currentColor" opacity="0.5" />
      </svg>
    );
  }
  return (
    <svg {...common} viewBox="0 0 24 24" data-provider="demo">
      <g fill="currentColor">
        <rect x="3" y="3" width="10.6" height="10.6" rx="3" />
        <rect x="15.6" y="3" width="5.4" height="5.4" rx="1.7" opacity="0.75" />
        <rect x="3" y="15.6" width="5.4" height="5.4" rx="1.7" opacity="0.75" />
        <rect x="15.6" y="15.6" width="5.4" height="5.4" rx="1.7" opacity="0.4" />
      </g>
    </svg>
  );
}

export const PROVIDER_NAME: Record<ProviderId, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  opencode: 'OpenCode',
  demo: 'Demo',
};

/**
 * The working indicator: one tile of the 4 x 4 ordered dither, its cells lit one after another in
 * dither order, in ivory. Only for the timeline's working line; small indicators in lists and tabs
 * use `Ring`. `active={false}` renders it at rest.
 */
export function Tiles({ size = 14, active = true, className }: { size?: number; active?: boolean; className?: string }) {
  return (
    <span className={`tiles ${active ? 'tiles-active' : ''} ${className ?? ''}`} style={{ '--s': `${size}px` } as CSSProperties} role={active ? 'status' : undefined} aria-label={active ? 'Working' : undefined}>
      {TILE_CELLS.map(([c, r], i) => (
        <i key={i} style={{ gridColumn: c + 1, gridRow: r + 1, '--d': BAYER4[r][c] } as CSSProperties} />
      ))}
    </span>
  );
}

/** The tile's sixteen cells as [column, row]. */
const TILE_CELLS = Array.from({ length: 16 }, (_, i) => [i & 3, i >> 2] as const);

// ── status marks: one crisp set on a 12 px box ──

/**
 * The small working indicator for lists and tabs: a thin arc on a faint track, turning
 * steadily. `active={false}` holds it still (a paused task).
 */
export function Ring({ size = 12, active = true, label = 'Working', className }: { size?: number; active?: boolean; label?: string | null; className?: string }) {
  // r 5.25 on a 12 box keeps the 1.5 stroke inside; the arc is ~100° of the circumference.
  // The box that turns is an HTML element: Chromium turns a spinning <svg> on the main thread, one full
  // frame (style, paint, layerize) per display refresh for as long as anything works; a turning span is the
  // compositor's alone (brief J: about 2.5 s of the window's main thread every 4 s with a few on screen).
  return (
    <span
      className={`ring ${active ? 'ring-active' : ''} ${className ?? ''}`}
      style={{ width: size, height: size }}
      role={label ? 'status' : undefined}
      aria-label={label ?? undefined}
      aria-hidden={label ? undefined : true}
    >
      <svg viewBox="0 0 12 12" width={size} height={size} aria-hidden>
        <circle cx="6" cy="6" r="5.25" fill="none" stroke="currentColor" strokeOpacity="0.16" strokeWidth="1.5" />
        <circle cx="6" cy="6" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" pathLength={360} strokeDasharray="100 360" />
      </svg>
    </span>
  );
}

export type StatusTone = 'working' | 'awaiting' | 'unread' | 'error' | 'idle';

const DOT: Record<Exclude<StatusTone, 'working' | 'idle'>, { r: number; label: string }> = {
  awaiting: { r: 3.5, label: 'Needs your approval' },
  unread: { r: 3, label: 'Unread' },
  error: { r: 3.5, label: 'Error' },
};

/** A session's state in a 12 px slot: ring while working, a dot when it wants you, nothing at rest. */
export function StatusGlyph({ tone, size = 12 }: { tone: StatusTone; size?: number }) {
  if (tone === 'working') return <Ring size={size} />;
  if (tone === 'idle') return <span className="status-glyph" style={{ width: size, height: size }} aria-hidden />;
  const d = DOT[tone];
  return (
    <svg className="status-glyph" data-tone={tone} viewBox="0 0 12 12" width={size} height={size} role="img" aria-label={d.label}>
      {tone === 'awaiting' && <circle cx="6" cy="6" r="5.5" fill="currentColor" fillOpacity="0.16" />}
      <circle cx="6" cy="6" r={d.r} fill="currentColor" />
    </svg>
  );
}
