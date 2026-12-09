/**
 * Pixel icons: the website's line icons (icons.ts: a 24 grid, a 1.6 stroke) drawn as dither cells,
 * the way the mark is made. Each icon is rasterised once at build, sampled into a grid of cells and
 * dithered on its edges; on screen it is a canvas shown with `image-rendering: pixelated`. A few
 * features have no icon on the site: those are drawn here in the same grid and stroke.
 */
import { drawDots, makeCanvas, sampleCells } from '@devpilot/cines';
import { ICONS } from '../../../landing/src/icons';

const line = (d: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

/** Icons the montage needs that the site does not have, in its style. */
export const STORY_ICONS: Record<string, string> = {
  user: line('<circle cx="12" cy="8.5" r="3.6"/><path d="M4.8 20c.8-3.6 3.6-5.6 7.2-5.6s6.4 2 7.2 5.6"/>'),
  widget: line('<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M7.5 16v-3.5M11 16V9.5M14.5 16v-5M18 16v-2"/>'),
  gauge: line('<path d="M4.2 16.5a8.4 8.4 0 1115.6 0"/><path d="M12 13.2l3.6-4.4"/><circle cx="12" cy="13.6" r="1.4" fill="currentColor"/>'),
  pull: line('<circle cx="6" cy="5.5" r="2"/><circle cx="6" cy="18.5" r="2"/><circle cx="18" cy="18.5" r="2"/><path d="M6 7.5v9M18 16.5V9a3 3 0 00-3-3h-4.5"/><path d="M13 3.5L10.5 6 13 8.5"/>'),
  deck: line('<rect x="5" y="8" width="14" height="12" rx="2"/><path d="M7.5 5h9M9.5 2.5h5"/>'),
};

/** Which icon carries which montage feature. */
export const FEATURE_ICON: Record<string, string> = {
  race: 'flag',
  widget: 'widget',
  check: 'check',
  subagents: 'fork',
  phone: 'phone',
  accounts: 'user',
  usage: 'gauge',
  review: 'comment',
  triage: 'deck',
  until: 'loop',
  compare: 'compare',
  lanes: 'branch',
  pulls: 'pull',
  browser: 'globe',
  terminal: 'terminal',
  navigator: 'compass',
  customize: 'palette',
};

async function raster(svg: string, px: number) {
  // parsed as HTML first: the site's strings may repeat an attribute (a heavier stroke-width), which
  // HTML forgives and an SVG image (XML) does not; serialised back, it is well-formed
  const tpl = document.createElement('template');
  tpl.innerHTML = svg.trim();
  const node = tpl.content.firstElementChild!;
  node.setAttribute('width', String(px));
  node.setAttribute('height', String(px));
  const s = new XMLSerializer().serializeToString(node).replace(/currentColor/g, '#fff');
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}`;
  await img.decode();
  const c = makeCanvas(px, px);
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, px, px);
  g.drawImage(img, 0, 0, px, px);
  return c;
}

/**
 * The icon `name` as a canvas of `cells` x `cells` dither cells of `cell` px, each dot `cell - 1`
 * px, in `ink`. Coverage is pushed up so a 1.6 stroke reads as one to two cells, its edges dithered.
 */
export async function pixelIcon(name: string, opts: { cells?: number; cell?: number; ink?: string; gain?: number } = {}) {
  const cells = opts.cells ?? 22;
  const cell = opts.cell ?? 4;
  const svg = STORY_ICONS[name] ?? ICONS[name];
  if (!svg) throw new Error(`no icon ${name}`);
  const src = await raster(svg, cells * 4);
  const grid = sampleCells(src, 4);
  const out = makeCanvas(cells * cell, cells * cell);
  const g = out.getContext('2d')!;
  const img = g.createImageData(out.width, out.height);
  const gain = opts.gain ?? 2.1;
  drawDots(img, { ...grid, cell }, { ink: opts.ink ?? '#f2f1ee', dot: cell - 1, tone: (l) => Math.min(1, l * gain) });
  g.putImageData(img, 0, 0);
  return out;
}
