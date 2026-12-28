/**
 * Icons as SVG strings, filled into `[data-icon]` elements at start. Line icons are drawn on a
 * 24 grid with a 1.6 stroke; brand marks identify the agents and systems they name (Claude and
 * Codex marks from @lobehub/icons-static-svg, MIT, as the desktop app uses them; Claude and Codex
 * are trademarks of Anthropic and OpenAI).
 */

const line = (d: string, extra = '') =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${d}</svg>`;

/**
 * Devpilot's mark: a robot's head with antennae, ear plates and a visor holding `</>`, in a 100-unit
 * box (brand/README.md; the same numbers as the app's src/art/mark-shape.ts). The small weight
 * (heavier antennae, a bolder `</>`) is for 24 px and below. Each antenna is its own path with its
 * order (`data-tip`, `--c`), for the motions that light the tips.
 */
const MARK_HEAD =
  'M35.7 25.8H64.3A20 20 0 0 1 84.3 45.8V67.2A20 20 0 0 1 64.3 87.2H35.7A20 20 0 0 1 15.7 67.2V45.8A20 20 0 0 1 35.7 25.8ZM38.7 37.1H61.3A16.4 16.4 0 0 1 77.7 53.5V54.4A16.4 16.4 0 0 1 61.3 70.8H38.7A16.4 16.4 0 0 1 22.3 54.4V53.5A16.4 16.4 0 0 1 38.7 37.1Z';
const MARK_EARS = 'M14.2 40.6H10.8A3.4 3.4 0 0 0 7.4 44V62.5A3.4 3.4 0 0 0 10.8 65.9H14.2ZM85.8 40.6H89.2A3.4 3.4 0 0 1 92.6 44V62.5A3.4 3.4 0 0 1 89.2 65.9H85.8Z';
const MARK_CODE = 'M39.9 47 32.3 53.4 39.9 59.8M53.8 46.3 47 61.4M60.1 47 67.7 53.4 60.1 59.8';
/** An antenna (stalk and ball, both clockwise so they stay one shape) at `x`, of the given weight. */
const antenna = (x: number, ball: number, stalk: number) => {
  const f = (v: number) => +v.toFixed(2);
  return `M${f(x - stalk / 2)} 16H${f(x + stalk / 2)}V28H${f(x - stalk / 2)}ZM${f(x - ball)} 13.6A${ball} ${ball} 0 1 1 ${f(x + ball)} 13.6A${ball} ${ball} 0 1 1 ${f(x - ball)} 13.6Z`;
};
const WEIGHTS = {
  regular: { ball: 4.4, stalk: 2.4, stroke: 3.6 },
  small: { ball: 5.2, stalk: 3.6, stroke: 5 },
};

/** The mark's paths for a `0 0 100 100` box, in `currentColor`. */
const markBody = (small: boolean) => {
  const w = small ? WEIGHTS.small : WEIGHTS.regular;
  return (
    [26.5, 73.5].map((x, i) => `<path data-tip="${i}" style="--c:${i}" d="${antenna(x, w.ball, w.stalk)}"/>`).join('') +
    `<path d="${MARK_EARS}"/><path fill-rule="evenodd" d="${MARK_HEAD}"/>` +
    `<path d="${MARK_CODE}" fill="none" stroke="currentColor" stroke-width="${w.stroke}" stroke-linecap="round" stroke-linejoin="round"/>`
  );
};

/** Devpilot's mark as an SVG string (the small weight unless `small` is false). */
export const markSvg = (cls = '', small = true) =>
  `<svg class="${cls}" viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">${markBody(small)}</svg>`;

/**
 * The mark on 16 x 16 cells, as the app builds it (src/art/mark-cells.ts `MARK_16`): too coarse for
 * the `</>`, so the visor is plain here and the code comes with the vector that takes over.
 */
const MARK_16 = [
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
];

/** The 4 x 4 ordered dither: the rank (0..15) at which a cell switches on, by its place in its tile. */
const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
] as const;

/**
 * The mark built of its cells: the vector (`.mk-vec`) and over it the 16 x 16 cells (`.mk-cells`), one
 * path per dither rank (`data-rank`, `--d`), both on the same box, so a motion can switch the cells
 * on in dither order and hand over to the vector. Both are shown as given: the caller sets their opacity.
 */
export const markCellsSvg = (cls = '', small = false) => {
  const ranks = Array.from({ length: 16 }, () => '');
  MARK_16.forEach((row, r) => [...row].forEach((ch, c) => ch === '#' && (ranks[BAYER4[r & 3][c & 3]] += `M${c} ${r}h1v1h-1z`)));
  return `<svg class="${cls}" viewBox="0 0 100 100" fill="currentColor" aria-hidden="true"><g class="mk-vec">${markBody(small)}</g><g class="mk-cells" transform="scale(6.25)" shape-rendering="crispEdges">${ranks
    .map((d, i) => (d ? `<path data-rank="${i}" style="--d:${i}" d="${d}"/>` : ''))
    .join('')}</g></svg>`;
};

const CLAUDE =
  'M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z';
const CODEX =
  'M8.086.457a6.105 6.105 0 013.046-.415c1.333.153 2.521.72 3.564 1.7a.117.117 0 00.107.029c1.408-.346 2.762-.224 4.061.366l.063.03.154.076c1.357.703 2.33 1.77 2.918 3.198.278.679.418 1.388.421 2.126a5.655 5.655 0 01-.18 1.631.167.167 0 00.04.155 5.982 5.982 0 011.578 2.891c.385 1.901-.01 3.615-1.183 5.14l-.182.22a6.063 6.063 0 01-2.934 1.851.162.162 0 00-.108.102c-.255.736-.511 1.364-.987 1.992-1.199 1.582-2.962 2.462-4.948 2.451-1.583-.008-2.986-.587-4.21-1.736a.145.145 0 00-.14-.032c-.518.167-1.04.191-1.604.185a5.924 5.924 0 01-2.595-.622 6.058 6.058 0 01-2.146-1.781c-.203-.269-.404-.522-.551-.821a7.74 7.74 0 01-.495-1.283 6.11 6.11 0 01-.017-3.064.166.166 0 00.008-.074.115.115 0 00-.037-.064 5.958 5.958 0 01-1.38-2.202 5.196 5.196 0 01-.333-1.589 6.915 6.915 0 01.188-2.132c.45-1.484 1.309-2.648 2.577-3.493.282-.188.55-.334.802-.438.286-.12.573-.22.861-.304a.129.129 0 00.087-.087A6.016 6.016 0 015.635 2.31C6.315 1.464 7.132.846 8.086.457zm-.804 7.85a.848.848 0 00-1.473.842l1.694 2.965-1.688 2.848a.849.849 0 001.46.864l1.94-3.272a.849.849 0 00.007-.854l-1.94-3.393zm5.446 6.24a.849.849 0 000 1.695h4.848a.849.849 0 000-1.696h-4.848z';

export const ICONS: Record<string, string> = {
  claude: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${CLAUDE}"/></svg>`,
  codex: `<svg viewBox="-0.9 -0.9 25.8 25.8" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${CODEX}"/></svg>`,
  opencode: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M4 2h16v20H4V2zm4 4v12h8V6H8z"/><rect x="8" y="12" width="8" height="6" fill="currentColor" opacity=".5"/></svg>`,
  windows: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 5.2l7.4-1v7.3H3V5.2zm8.4-1.2L21 2.7v8.8h-9.6V4zM3 12.5h7.4v7.3L3 18.8v-6.3zm8.4 0H21v8.8l-9.6-1.3v-7.5z"/></svg>`,
  apple: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.4 12.6c0-2.4 2-3.6 2.1-3.7-1.2-1.7-3-1.9-3.6-1.9-1.5-.2-3 .9-3.8.9-.8 0-2-.9-3.3-.9-1.7 0-3.2 1-4.1 2.5-1.8 3-.5 7.6 1.3 10.1.8 1.2 1.8 2.6 3.2 2.5 1.3 0 1.8-.8 3.3-.8s2 .8 3.3.8c1.4 0 2.3-1.2 3.1-2.5.9-1.4 1.3-2.7 1.3-2.8-.1 0-2.8-1-2.8-4.2zM14 5.4c.7-.8 1.2-2 1-3.1-1 0-2.2.7-2.9 1.5-.6.7-1.2 1.9-1 3 1.1.1 2.2-.6 2.9-1.4z"/></svg>`,
  linux: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2c-2.3 0-3.6 1.9-3.6 4.4 0 1.3.2 2.2-.6 3.5C6.6 11.8 5 14 5 16.6c0 .7.1 1.3.4 1.9-.8.4-1.7 1-1.4 1.9.4 1 2.1.8 3.1 1.4 1 .6 2.1.4 2.6-.4.6.3 1.4.4 2.3.4s1.7-.1 2.3-.4c.5.8 1.6 1 2.6.4 1-.6 2.7-.4 3.1-1.4.3-.9-.6-1.5-1.4-1.9.3-.6.4-1.2.4-1.9 0-2.6-1.6-4.8-2.8-6.7-.8-1.3-.6-2.2-.6-3.5C15.6 3.9 14.3 2 12 2zm-1.6 3.6c.5 0 .8.5.8 1.1 0 .3-.1.6-.3.8l-.4-.2c.1-.1.2-.3.2-.6 0-.3-.2-.6-.4-.6s-.4.3-.4.6c0 .1 0 .2.1.3l-.4.2c-.1-.2-.2-.4-.2-.6 0-.6.4-1 1-1zm3.1 0c.6 0 1 .4 1 1 0 .2-.1.4-.2.6l-.4-.2v-.3c0-.3-.2-.6-.4-.6s-.4.3-.4.6c0 .3.1.5.2.6l-.4.2c-.2-.2-.3-.5-.3-.8 0-.6.4-1.1.9-1.1zM12 8.4c.9 0 2 .6 2 .9 0 .4-1.2 1.2-2 1.2s-2-.8-2-1.2c0-.3 1.1-.9 2-.9zm-2.7 3.4c.7.5 1.7.9 2.7.9s2-.4 2.7-.9c.9 1.4 1.6 3 1.6 4.6 0 2.1-1.7 3.4-4.3 3.4s-4.3-1.3-4.3-3.4c0-1.6.7-3.2 1.6-4.6z"/></svg>`,
  github: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 1.5a10.5 10.5 0 00-3.3 20.5c.5.1.7-.2.7-.5v-1.8c-2.9.6-3.5-1.4-3.5-1.4-.5-1.2-1.2-1.5-1.2-1.5-1-.7.1-.7.1-.7 1 .1 1.6 1.1 1.6 1.1.9 1.6 2.5 1.2 3.1.9.1-.7.4-1.2.7-1.4-2.3-.3-4.8-1.2-4.8-5.2 0-1.1.4-2.1 1.1-2.8-.1-.3-.5-1.4.1-2.8 0 0 .9-.3 2.9 1.1a10 10 0 015.3 0c2-1.4 2.9-1.1 2.9-1.1.6 1.4.2 2.5.1 2.8.7.7 1.1 1.7 1.1 2.8 0 4-2.5 4.9-4.8 5.2.4.3.7 1 .7 2v2.9c0 .3.2.6.7.5A10.5 10.5 0 0012 1.5z"/></svg>`,
  arrowLeft: line('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
  arrowRight: line('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  arrowUpRight: line('<path d="M7 17L17 7M8 7h9v9"/>'),
  arrowUp: line('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  plus: line('<path d="M12 5v14M5 12h14"/>'),
  sound: line('<path d="M4 9.5h3.2L12 5.6v12.8l-4.8-3.9H4z"/><path d="M15.6 9.2a4 4 0 010 5.6M18.2 6.6a7.6 7.6 0 010 10.8"/>'),
  soundOff: line('<path d="M4 9.5h3.2L12 5.6v12.8l-4.8-3.9H4z"/><path d="M16 9.8l4.4 4.4M20.4 9.8L16 14.2"/>'),
  hand: line('<path d="M8.5 12.5V5.8a1.4 1.4 0 012.8 0v5.4M11.3 10.6V4.4a1.4 1.4 0 012.8 0v6.4M14.1 10.8V6a1.4 1.4 0 012.8 0v7.6c0 4.2-2.6 7.4-6.6 7.4-2.4 0-4-1-5.3-3.1l-2.3-3.8a1.4 1.4 0 012.3-1.6l2 2.6"/>'),
  ultra: line('<path d="M6.5 12.5L12 7l5.5 5.5M6.5 18L12 12.5l5.5 5.5"/>', ' stroke-width="2.2"'),
  caretDown: line('<path d="M7.5 10l4.5 4.5 4.5-4.5"/>', ' stroke-width="2"'),
  check: line('<path d="M5 12.5l4.2 4.2L19 7"/>', ' stroke-width="2"'),
  x: line('<path d="M6 6l12 12M18 6L6 18"/>'),
  download: line('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
  folder: line('<path d="M3 6.5A1.5 1.5 0 014.5 5h4l2 2h9A1.5 1.5 0 0121 8.5v9a1.5 1.5 0 01-1.5 1.5h-15A1.5 1.5 0 013 17.5v-11z"/>'),
  branch: line('<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="7" r="2"/><path d="M6 7v10M18 9c0 4-6 4-11.2 8.2"/>'),
  chat: line('<path d="M4 5.5A1.5 1.5 0 015.5 4h13A1.5 1.5 0 0120 5.5v9a1.5 1.5 0 01-1.5 1.5H9l-5 4V5.5z"/>'),
  phone: line('<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.5 18.5h3"/>'),
  sidebar: line('<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/>'),
  panel: line('<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M15 4v16"/>'),
  search: line('<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>'),
  history: line('<path d="M4 12a8 8 0 102.3-5.6L4 8.5"/><path d="M4 4v4.5h4.5M12 8v4l3 2"/>'),
  gear: line('<circle cx="12" cy="12" r="3"/><path d="M12 2.8l1.6 2.3 2.8-.4.9 2.6 2.6 1-.4 2.8L21.2 12l-2.3 1.6.4 2.8-2.6 1-.9 2.6-2.8-.4L12 21.2l-1.6-2.3-2.8.4-.9-2.6-2.6-1 .4-2.8L2.8 12l2.3-1.6-.4-2.8 2.6-1 .9-2.6 2.8.4z"/>'),
  copy: line('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0014.5 4h-9A1.5 1.5 0 004 5.5v9A1.5 1.5 0 005.5 16H8"/>'),
  fork: line('<circle cx="6" cy="5" r="2"/><circle cx="18" cy="5" r="2"/><circle cx="12" cy="19" r="2"/><path d="M6 7v2a3 3 0 003 3h6a3 3 0 003-3V7M12 12v5"/>'),
  bolt: line('<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>'),
  file: line('<path d="M14 3H6.5A1.5 1.5 0 005 4.5v15A1.5 1.5 0 006.5 21h11a1.5 1.5 0 001.5-1.5V8l-5-5z"/><path d="M14 3v5h5"/>'),
  terminal: line('<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M7 9l3 3-3 3M12 15h5"/>'),
  globe: line('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z"/>'),
  bell: line('<path d="M6 16V11a6 6 0 1112 0v5l1.5 2h-15L6 16z"/><path d="M10 20.5a2 2 0 004 0"/>'),
  loop: line('<path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 014-4h12M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 01-4 4H4"/>'),
  flag: line('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'),
  stack: line('<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/>'),
  compare: line('<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M12 4v16"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/>'),
  comment: line('<path d="M5 5h14v10H9l-4 4V5z"/><path d="M9 9h6M9 12h4"/>'),
  battery: line('<rect x="2.5" y="7.5" width="17" height="9" rx="2"/><path d="M21.5 11v2"/><rect x="4.5" y="9.5" width="10" height="5" rx="1" fill="currentColor" stroke="none"/>'),
  compass: line('<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5 5-2z"/>'),
  palette: line('<path d="M12 3a9 9 0 100 18c1.2 0 1.6-.9 1.2-1.8-.5-1.1.2-2.2 1.4-2.2H17a4 4 0 004-4c0-5.5-4-10-9-10z"/><circle cx="7.5" cy="11" r="1.2" fill="currentColor"/><circle cx="10" cy="7" r="1.2" fill="currentColor"/><circle cx="15" cy="7.5" r="1.2" fill="currentColor"/>'),
  stop: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/></svg>`,
};

/** Fills every `[data-icon]` and `[data-mark]` under `root`. */
export function fillIcons(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => {
    if (el.dataset.filled) return;
    const svg = ICONS[el.dataset.icon!];
    if (svg) {
      el.innerHTML = svg;
      el.dataset.filled = '1';
    }
  });
  root.querySelectorAll<HTMLElement>('[data-mark]').forEach((el) => {
    if (el.dataset.filled) return;
    el.innerHTML = markSvg();
    el.dataset.filled = '1';
  });
}
