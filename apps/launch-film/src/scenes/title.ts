/**
 * title (14–22 s), owned by scenes-story. Kinetic since 10 Dec.
 *
 * The drop at 14.0: ink, a white flash and a ring of cells bursting from the cell the open folded into, which
 * ignites as the robot's first (its left antenna's ball); a wake of 4x4 dither thresholds lights the rest of its
 * cells, as the app's launch builds its mark, while the field's light comes up from below. The mark lifts and
 * Devpilot slams in letter by letter under it, then the website's line word by word in two breaths ("Your coding
 * agents," / "in one calm place."), the camera kicked on each and pushing in all the while. At 21.45 the camera
 * flies through the title and a flash cuts to the app.
 */
import { ease, key, seg } from '@devpilot/cines';
import { el, say, type SceneCtx } from '../stage';
import { FIRST_CELL, TITLE } from '../kit/story-plan';
import { buildRobot, robotEl } from '../kit/story-mark';
import { dither } from '../kit/story-dither';
import { fieldLayer, fieldShade } from '../kit/story-field';
import { grain } from '../kit/story-grain';
import { flash, kick, rings, snap } from '../kit/kinetic';
import '../css/story.css';

/** The field's light as the title and the app share it (opacity, scale), so the cut at 22.0 is unseen. */
export const fieldAt = (t: number) => ({
  o: key(t, [[TITLE.field[0], 0], [TITLE.field[0] + 0.12, 0.35], [TITLE.field[1], 1, 'outCubic']]),
  s: key(t, [[TITLE.field[0], 1.08], [TITLE.field[1] + 2, 1, 'outCubic']]),
});

/** the line's words: the first breath on eighths from 18.0, the second from 18.5 */
const LINE_AT = (i: number, second: number) => (i < second ? TITLE.line.at + i * 0.11 : TITLE.line.second + (i - second) * 0.11);

export async function build(s: SceneCtx) {
  const { film } = s;
  el('div', 's-ink', s.root);
  const field = fieldLayer(s.root);
  fieldShade(s.root);
  let lastF = '';
  film.on((t) => {
    const f = fieldAt(t);
    // the field throbs on the downbeats of the title's bars
    const throb = 1 + 0.025 * [16, 18, 20].reduce((v, a) => v + (t >= a ? Math.exp(-(t - a) / 0.25) : 0), 0);
    const v = `${f.o.toFixed(3)}|${(f.s * throb).toFixed(4)}`;
    if (v === lastF) return;
    lastF = v;
    field.style.opacity = f.o.toFixed(3);
    field.style.transform = `scale(${(f.s * throb).toFixed(4)})`;
  });

  // the camera over the title: kicked on each landing, pushing in, then flying through
  const cam = el('div', 's-cam', s.root);
  cam.style.transformOrigin = `${TITLE.markTo[0]}px 470px`;
  const KICKS = [14.0, 16.25, 18.0, 18.5];
  film.on((t) => {
    const k = kick(t, KICKS, 8, 0.12, 5);
    const push = 1 + 0.06 * ease.inOutSine(seg(t, 14.0, TITLE.out[0]));
    const through = Math.exp(Math.log(6) * ease.inExpo(seg(t, TITLE.out[0], TITLE.out[1] + 0.02)));
    cam.style.transform = `translate3d(${k.x.toFixed(2)}px, ${k.y.toFixed(2)}px, 0) rotate(${k.r.toFixed(3)}deg) scale(${(push * through).toFixed(4)})`;
  });

  // the mark: builds at the centre, then lifts to stand over the name
  const m = await robotEl(cam, TITLE.cells, TITLE.cell);
  const size = m.size;
  buildRobot(film, m, TITLE.build, TITLE.dur, { out: TITLE.out[0] + 0.25 });
  film.on((t) => {
    const u = seg(t, TITLE.lift[0], TITLE.lift[1], ease.unfold);
    const cx = TITLE.centre[0] + (TITLE.markTo[0] - TITLE.centre[0]) * u;
    const cy = TITLE.centre[1] + (TITLE.markTo[1] - TITLE.centre[1]) * u;
    m.el.style.transform = `translate3d(${Math.round(cx - size / 2)}px, ${Math.round(cy - size / 2)}px, 0)`;
  });

  // Devpilot, letter by letter
  const name = el('div', 'cap scap name', cam);
  const letters = [...say('title.1')].map((ch) => {
    const sp = el('span', 'w', name);
    sp.textContent = ch;
    return sp;
  });
  name.style.left = '960px';
  name.style.top = `${TITLE.name.y}px`;
  name.style.transform = 'translateX(-50%)';
  letters.forEach((sp, i) => {
    const a = TITLE.name.at + i * 0.045;
    const o = TITLE.out[0] + i * 0.012;
    let last = '';
    film.on((t) => {
      const sn = snap(t, a, { from: 1.55, dur: 0.36, over: 0.05 });
      dither(sp, t < o ? seg(t, a, a + 0.06) : 1 - seg(t, o, o + 0.16), 4);
      const y = 28 * (1 - ease.outExpo(seg(t, a, a + 0.3)));
      const v = `${sn.s.toFixed(4)}|${y.toFixed(2)}`;
      if (v === last) return;
      last = v;
      sp.style.transform = sn.s === 1 && y === 0 ? '' : `translate3d(0, ${y.toFixed(2)}px, 0) scale(${sn.s.toFixed(4)})`;
    });
  });

  // the line in two breaths, word by word
  const words = say('title.2').split(' ');
  const comma = words.slice(0, -1).map((w) => /,$/.test(w)).lastIndexOf(true);
  const second = comma >= 0 ? comma + 1 : words.length;
  const line = el('div', 'cap scap line', cam);
  words.forEach((w, i) => {
    const sp = el('span', 'w', line);
    sp.textContent = w;
    if (i < words.length - 1) line.append(document.createTextNode(' '));
    const a = LINE_AT(i, second);
    const o = TITLE.out[0] + 0.04 + i * 0.012;
    let last = '';
    film.on((t) => {
      const sn = snap(t, a, { from: 1.3, dur: 0.32 });
      dither(sp, t < o ? seg(t, a, a + 0.07) : 1 - seg(t, o, o + 0.16), 3);
      const v = sn.s.toFixed(4);
      if (v === last) return;
      last = v;
      sp.style.transform = sn.s === 1 ? '' : `scale(${v})`;
    });
  });
  line.style.left = '960px';
  line.style.top = `${TITLE.line.y}px`;
  line.style.transform = 'translateX(-50%)';

  // the drop: a burst of rings from the first cell and a white flash; a flash again into the app
  rings(film, s.root, { at: TITLE.build, x: FIRST_CELL[0], y: FIRST_CELL[1], n: 4, gap: 0.07, dur: 0.95, reach: 1500, width: 44 });
  flash(film, s.root, [TITLE.build], { dur: 0.14, peak: 0.92 });
  flash(film, s.root, [22 - 1 / 30], { dur: 0.1, peak: 0.85, rise: 0.14 });

  grain(film, s.root, 'ink', 0.08, 9);
}
