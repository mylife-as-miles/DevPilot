/**
 * end (108–116 s), owned by scenes-story.
 *
 * The ring has folded into the centre; on 108.0 the mark lights there cell by cell, lifts, and the
 * end card stands: Devpilot, "Built on Relate by Neo4j.", the address, and the honest notice about
 * the Demo agent and sample projects, held from 111.25 to the last frame (4.75 s). The field glows
 * low under it and the card holds while the music resolves; only the light dims at the very end.
 */
import { ease, key, seg } from '@devpilot/cines';
import { el, type SceneCtx } from '../stage';
import { END } from '../kit/story-plan';
import { buildMark, glintMark, markEl } from '../kit/story-mark';
import { capKeys, storyCap } from '../kit/story-text';
import { fieldLayer, fieldShade } from '../kit/story-field';
import { grain } from '../kit/story-grain';
import '../css/story.css';

export function build(s: SceneCtx) {
  const { film } = s;
  el('div', 's-ink', s.root);
  const field = fieldLayer(s.root);
  fieldShade(s.root);
  film.on((t) => {
    const o = key(t, [[END.build, 0.3], [END.build + 1.6, 0.92, 'outCubic'], [END.dim[0], 0.92], [END.dim[1], 0.55]]);
    const sc = key(t, [[END.build, 1.06], [END.dim[1], 1, 'outCubic']]);
    field.style.opacity = o.toFixed(3);
    field.style.transform = `scale(${sc.toFixed(4)})`;
  });

  const m = markEl(s.root, END.cell);
  const size = END.cell * 4;
  buildMark(film, m, END.build, END.step, { resolve: 0.1 });
  glintMark(film, m, 113.0, 0.5);
  film.on((t) => {
    const u = seg(t, END.lift[0], END.lift[1], ease.unfold);
    const cx = END.centre[0] + (END.markTo[0] - END.centre[0]) * u;
    const cy = END.centre[1] + (END.markTo[1] - END.centre[1]) * u;
    m.el.style.transform = `translate3d(${Math.round(cx - size / 2)}px, ${Math.round(cy - size / 2)}px, 0)`;
  });

  const name = storyCap('end.1', s.root, 960, END.name.y, { cls: 'name' });
  capKeys(film, name, END.name.at, Infinity, { stagger: 0, rise: 20, resolve: 0.24, cell: 4 });
  const built = storyCap('end.2', s.root, 960, END.built.y, { cls: 'line' });
  capKeys(film, built, END.built.at, Infinity, { stagger: 0.08, rise: 12 });
  const url = storyCap('end.3', s.root, 960, END.url.y, { cls: 'url' });
  capKeys(film, url, END.url.at, Infinity, { stagger: 0.04, rise: 10 });
  // the notice: two lines, centred, held to the end
  const notice = storyCap('end.notice', s.root, 960, END.notice.y, { cls: 'notice' });
  capKeys(film, notice, END.notice.at, Infinity, { stagger: 0.03, rise: 8, resolve: 0.16 });

  grain(film, s.root, 'ink', 0.08, 21);
}
