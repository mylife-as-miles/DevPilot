/**
 * title (14–22 s), owned by scenes-story.
 *
 * The drop at 14.0: ink, and the cell the open folded into ignites as the robot's first (its left
 * antenna's ball); a wake of 4x4 dither thresholds lights the rest of its cells, as the app's launch
 * builds its mark, while the field's light comes up from below; then the cells give way to the crisp
 * mark. The mark lifts, Devpilot rises under it, then the website's line in two breaths: "Your coding
 * agents," and "in one calm place." a beat apart. The words dissolve before 22.0; the field stays for
 * the app.
 */
import { ease, key, seg } from '@devpilot/cines';
import { el, say, type SceneCtx } from '../stage';
import { TITLE } from '../kit/story-plan';
import { buildRobot, robotEl } from '../kit/story-mark';
import { capKeys, storyCap } from '../kit/story-text';
import { fieldLayer, fieldShade } from '../kit/story-field';
import { grain } from '../kit/story-grain';
import '../css/story.css';

/** The field's light as the title and the app share it (opacity, scale), so the cut at 22.0 is unseen. */
export const fieldAt = (t: number) => ({
  o: key(t, [[TITLE.field[0], 0], [TITLE.field[0] + 0.12, 0.35], [TITLE.field[1], 1, 'outCubic']]),
  s: key(t, [[TITLE.field[0], 1.08], [TITLE.field[1] + 2, 1, 'outCubic']]),
});

export async function build(s: SceneCtx) {
  const { film } = s;
  el('div', 's-ink', s.root);
  const field = fieldLayer(s.root);
  fieldShade(s.root);
  let lastF = '';
  film.on((t) => {
    const f = fieldAt(t);
    const v = `${f.o.toFixed(3)}|${f.s.toFixed(4)}`;
    if (v === lastF) return;
    lastF = v;
    field.style.opacity = f.o.toFixed(3);
    field.style.transform = `scale(${f.s.toFixed(4)})`;
  });

  // the mark: builds at the centre, then lifts to stand over the name
  const m = await robotEl(s.root, TITLE.cells, TITLE.cell);
  const size = m.size;
  buildRobot(film, m, TITLE.build, TITLE.dur, { out: TITLE.out[0] + 0.1 });
  film.on((t) => {
    const u = seg(t, TITLE.lift[0], TITLE.lift[1], ease.unfold);
    const cx = TITLE.centre[0] + (TITLE.markTo[0] - TITLE.centre[0]) * u;
    const cy = TITLE.centre[1] + (TITLE.markTo[1] - TITLE.centre[1]) * u;
    m.el.style.transform = `translate3d(${Math.round(cx - size / 2)}px, ${Math.round(cy - size / 2)}px, 0)`;
  });

  // Devpilot, then the line in two beats
  const name = storyCap('title.1', s.root, 960, TITLE.name.y, { cls: 'name' });
  capKeys(film, name, TITLE.name.at, TITLE.out[0], { stagger: 0, rise: 22, resolve: 0.24, cell: 4 });
  const line = storyCap('title.2', s.root, 960, TITLE.line.y, { cls: 'line' });
  // the line in two breaths: up to its last comma, then the rest a beat later
  // ("Your coding agents," / "in one calm place."); a line with no comma comes in whole
  const words = say('title.2').split(' ');
  const comma = words.slice(0, -1).map((w) => /,$/.test(w)).lastIndexOf(true);
  const second = comma >= 0 ? comma + 1 : words.length;
  capKeys(film, line, TITLE.line.at, TITLE.out[0] + 0.05, {
    stagger: 0.08,
    rise: 12,
    later: second < words.length ? [[second, TITLE.line.second]] : [],
  });

  grain(film, s.root, 'ink', 0.08, 9);
}
