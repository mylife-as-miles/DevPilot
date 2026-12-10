/**
 * The whole film's camera after the title (kinetic, 10 Dec): every scene paints into one stage, and this kicks
 * and punches that stage on the scenes' own sync points, so a cut, an impact or a drop lands with the camera:
 * a short shove that decays in a few frames and a zoom that starts a few percent in and settles. The open and the
 * title move their own cameras; this starts at 22 s.
 *
 * The times are the sync files the mix reads (design/sync-story.json, design/sync-relate.json): picture and sound
 * hit together. While the stage is shoved it is scaled up just enough that its edges never show.
 */
import type { Film } from '@devpilot/cines';
import story from '../../design/sync-story.json';
import relate from '../../design/sync-relate.json';
import { kick } from './kinetic';

type Point = { t: number; kind: string };

/** times of one kind or more, from `from` on, closer neighbours merged (a double hit is one kick) */
function times(pts: Point[], kinds: string[], from: number, to: number) {
  const ts = pts.filter((p) => kinds.includes(p.kind) && p.t >= from && p.t < to).map((p) => p.t).sort((a, b) => a - b);
  return ts.filter((t, i) => i === 0 || t - ts[i - 1] > 0.12);
}

export function stageCamera(film: Film, wrap: HTMLElement, o: { from?: number; to?: number } = {}) {
  const from = o.from ?? 22;
  const to = o.to ?? 115.4;
  const pts = [...(story as Point[]), ...(relate as Point[])];
  const hard = times(pts, ['impact', 'drop'], from, to);
  const cuts = times(pts, ['cut'], from, to).filter((t) => !hard.some((h) => Math.abs(h - t) < 0.12));
  wrap.style.transformOrigin = '960px 540px';
  let last = '';
  film.on((t) => {
    if (t < from || t >= to + 0.6) {
      if (last) wrap.style.transform = '';
      last = '';
      return;
    }
    const a = kick(t, hard, 9, 0.12, 11);
    const b = kick(t, cuts, 5, 0.09, 17);
    const x = a.x + b.x;
    const y = a.y + b.y;
    const r = a.r + b.r * 0.6;
    // the punch: in a few percent on the hit, settling in a quarter of a second
    let p = 0;
    for (const h of hard) if (t >= h && t < h + 1.2) p += 0.045 * Math.exp(-(t - h) / 0.17);
    for (const c of cuts) if (t >= c && t < c + 1) p += 0.028 * Math.exp(-(t - c) / 0.14);
    p = Math.min(p, 0.07);
    // just enough overscan that a shove or a turn never shows the stage's edge
    const over = 1 + p + (2 * Math.max(Math.abs(x), Math.abs(y))) / 1080 + Math.abs(r) * 0.03;
    const v = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) rotate(${r.toFixed(3)}deg) scale(${over.toFixed(5)})`;
    if (v === last) return;
    last = v;
    wrap.style.transform = over === 1 && !x && !y ? '' : v;
  });
}
