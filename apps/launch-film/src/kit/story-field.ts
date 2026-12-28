/**
 * The dither field (the website's `fieldCanvas`, the app's backdrop as a picture): coloured light
 * pooled low on the stage and dithered into cells of its own colour. Painted once per look and
 * copied into each scene that shows it, so two scenes that meet on the field show the same cells.
 */
import { makeCanvas } from '@devpilot/cines';
import { FIELD_PALETTES, fieldCanvas } from '../../../landing/src/field';
import { el } from '../stage';

/** The film's one palette: warm, the light of the app's default agent colour. */
export const STORY_PALETTE = 'ember';

const painted = new Map<string, HTMLCanvasElement>();

function paint(palette: string, seed: number) {
  const k = `${palette}:${seed}`;
  let c = painted.get(k);
  if (!c) {
    // half the stage, 3 px cells: 6 px cells on the 1920x1080 frame, the size of a node's cells
    c = fieldCanvas(960, 540, FIELD_PALETTES[palette] ?? FIELD_PALETTES.ember, { cell: 3, seed, ground: '#0c0c0e' });
    painted.set(k, c);
  }
  return c;
}

/** A full-stage field canvas in `parent`. Key its opacity and transform (origin at the bottom centre). */
export function fieldLayer(parent: HTMLElement, opts: { palette?: string; seed?: number } = {}) {
  const src = paint(opts.palette ?? STORY_PALETTE, opts.seed ?? 11);
  const c = makeCanvas(src.width, src.height);
  c.getContext('2d')!.drawImage(src, 0, 0);
  c.className = 's-field';
  parent.append(c);
  return c;
}

/** A soft ink shade over the field's middle, as the app's home lays one under its title. */
export function fieldShade(parent: HTMLElement) {
  return el('div', 's-shade', parent);
}
