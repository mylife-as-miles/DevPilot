/**
 * end (108–116 s), owned by scenes-story.
 *
 * The wall and the ring have folded into the centre; on 108.0 the mark lights there cell by cell,
 * lifts, and the card stands: Devpilot, the website's last line ("Give your agents one calm place."),
 * free and open source on Relate by Neo4j (end.4), and the address, up from 110.8 (4.7 s before the
 * ink). The honest notice is fine print at the foot from 108.3 to the end, 24 px in ivory at 60%.
 * The last half second goes to ink.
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
    const o = key(t, [[END.build, 0.3], [END.build + 1.6, 0.9, 'outCubic'], [END.ink[0], 0.8]]);
    const sc = key(t, [[END.build, 1.06], [END.ink[1], 1, 'outCubic']]);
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
  const line = storyCap('end.2', s.root, 960, END.line.y, { cls: 'line' });
  capKeys(film, line, END.line.at, Infinity, { stagger: 0.07, rise: 12 });
  const free = storyCap('end.4', s.root, 960, END.free.y, { cls: 'free' });
  capKeys(film, free, END.free.at, Infinity, { stagger: 0.05, rise: 10 });
  const url = storyCap('end.3', s.root, 960, END.url.y, { cls: 'url' });
  capKeys(film, url, END.url.at, Infinity, { stagger: 0.04, rise: 10 });
  // the notice: fine print at the foot, with the card from its start, on a little ink so the field's
  // brightest cells never sit in its letters
  el('div', 's-under fine-under', s.root);
  const notice = storyCap('end.notice', s.root, 960, END.notice.y, { cls: 'fine' });
  capKeys(film, notice, END.notice.at, Infinity, { stagger: 0.012, rise: 6, resolve: 0.16, cell: 2 });

  grain(film, s.root, 'ink', 0.08, 21);

  // the last half second goes to ink, over everything
  const ink = el('div', 's-ink', s.root);
  film.el(ink, { opacity: [[END.ink[0], 0], [END.ink[1], 1, 'inOutCubic']] });
}
