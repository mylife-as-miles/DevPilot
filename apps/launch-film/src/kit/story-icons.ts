/**
 * Pixel tiles: the website's own pixel set (`TILES` in apps/landing/src/content.ts: 8x8 icons in two
 * colours, the second dithering in down the rows exactly as the site draws them), and, in the same
 * grid, colours and drawing, one for each montage feature the site has no tile for. The colours are
 * the site's own pairs, reused; no new hue.
 */
import { bayer4, hexRgb, makeCanvas } from '@devpilot/cines';
import { TILES, type Tile } from '../../../landing/src/content';

const site = (label: string) => TILES.find((t) => t.label === label)!;
const pair = (label: string) => site(label).colors;

/** the features the site has a tile for */
const SITE_TILE: Record<string, string> = {
  phone: 'Phone remote',
  accounts: 'Several accounts',
  usage: 'Limits in view',
  widget: 'Widgets in answers',
  race: 'Race two agents',
  lanes: 'Lanes',
  until: '/until it passes',
  review: 'Review comments',
  customize: 'Customize the look',
};

/** the rest, drawn here in the site's grid */
const STORY_TILES: Record<string, Tile> = {
  navigator: { label: 'A navigator for long chats', colors: pair('Project memory'), px: ['......#.', '.###..#.', '......##', '.####.##', '......#.', '.##...#.', '......#.', '.####.#.'] },
  compare: { label: 'Before and after', colors: pair('Several accounts'), px: ['########', '#...#..#', '#...#..#', '#..###.#', '#..###.#', '#...#..#', '#...#..#', '########'] },
  browser: { label: 'Browser beside the chat', colors: pair('Lanes'), px: ['########', '#.#.#..#', '########', '#......#', '#.####.#', '#......#', '#.###..#', '########'] },
  terminal: { label: 'Terminal and scripts', colors: pair('Widgets in answers'), px: ['########', '#......#', '#.#....#', '#..#...#', '#.#..#.#', '#......#', '#......#', '########'] },
  pulls: { label: 'Pull requests and checks', colors: pair('Race two agents'), px: ['.#...#..', '#.#.###.', '.#...#.#', '.#.....#', '.#.....#', '.#....#.', '#.#..#.#', '.#....#.'] },
  subagents: { label: 'Sub-agents across agents', colors: pair('Phone remote'), px: ['..####..', '..####..', '....#...', '.#######', '.#..#..#', '##.##.##', '##.##.##', '........'] },
  tracked: { label: 'Tracked work', colors: pair('/until it passes'), px: ['..###...', '...#....', '.#####..', '#.....#.', '#..#..#.', '#..##.#.', '#.....#.', '.#####..'] },
  steer: { label: 'Queued or steered', colors: pair('Review comments'), px: ['.......#', '...#...#', '....#..#', '######.#', '....#..#', '...#...#', '.......#', '........'] },
  check: { label: 'Check with Codex', colors: pair('Limits in view'), px: ['..####..', '.#....#.', '#.....##', '#....#.#', '#.#.#..#', '#..#...#', '.#....#.', '..####..'] },
  triage: { label: 'The triage deck', colors: pair('Customize the look'), px: ['..######', '..#....#', '######.#', '#....#.#', '#....#.#', '#....###', '#....#..', '######..'] },
  spare: { label: 'Spare quota', colors: pair('Widgets in answers'), px: ['########', '.#....#.', '..#..#..', '...##...', '...##...', '..#..#..', '.#.##.#.', '########'] },
  away: { label: 'While you were away', colors: pair('Phone remote'), px: ['..####..', '.##.....', '##....#.', '##......', '##......', '##.....#', '.##..##.', '..###...'] },
  stopall: { label: 'Stop all chats', colors: pair('Several accounts'), px: ['..####..', '.#....#.', '#.####.#', '#.####.#', '#.####.#', '#.####.#', '.#....#.', '..####..'] },
};

/** a montage feature's tile: the site's own where it has one */
export function featureTile(id: string): Tile {
  return SITE_TILE[id] ? site(SITE_TILE[id]) : (STORY_TILES[id] ?? site('Project memory'));
}

/** the film's own pair: ivory dithering down into its second tone (colour stays in the field and the agent marks) */
export const IVORY_INKS: [string, string] = ['#f2f1ee', '#7a7975'];

/** one tile as a canvas: each pixel a square cell with a hairline gap, as the dither cells everywhere */
export function tileCanvas(t: Tile, cell = 10, gap = 1, inks: [string, string] = t.colors as [string, string]) {
  const [a, b] = inks.map(hexRgb);
  const c = makeCanvas(cell * 8, cell * 8);
  const g = c.getContext('2d')!;
  t.px.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch !== '#') return;
      const [r, gr, bl] = bayer4(x, y) < y / 7 ? b : a;
      g.fillStyle = `rgb(${r},${gr},${bl})`;
      g.fillRect(x * cell, y * cell, cell - gap, cell - gap);
    }),
  );
  return c;
}
