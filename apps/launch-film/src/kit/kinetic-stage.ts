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

/**
 * Punch-in cuts on the beat (the references' habit), from `from` to `until` (the app section, whose window stands in
 * the middle of the frame): on each bar's downbeat the stage cuts between its whole framing and one 5% in, and inside
 * every bar it pushes in slowly, so the frame is never still. The Relate part fills the frame to its edges, where a
 * punch cut its cards and captions: it gets the beat's throb only (`pumpAt`). A bar with a drop near its downbeat
 * keeps the framing it has.
 */
function punchAt(t: number, from: number, until: number, drops: number[]) {
  if (t < from || t >= until) return { z: 1, x: 0 };
  const bar = Math.floor(t / 2);
  // which framing this bar has: alternate on every bar that is not held by a drop
  let n = 0;
  for (let b = Math.ceil(from / 2); b <= bar; b++) if (!drops.some((d) => Math.abs(d - b * 2) < 0.3)) n++;
  const inn = n % 2 === 0;
  const u = (t - bar * 2) / 2;
  const push = 1 + 0.014 * u;
  return { z: (inn ? 1.05 : 1) * push, x: 0 };
}

/** The stage throbs on the beat (120 BPM): a small zoom pulse on each beat, twice as strong on a bar's downbeat. The end card (108 s) holds still. */
function pumpAt(t: number) {
  const k = Math.floor(t / 0.5);
  let z = 0;
  for (let j = k; j > k - 3 && j >= 0; j--) {
    const d = t - j * 0.5;
    z += (j % 4 === 0 ? 0.008 : 0.004) * Math.exp(-d / 0.2);
  }
  return z;
}

export function stageCamera(film: Film, wrap: HTMLElement, o: { from?: number; to?: number; punchUntil?: number } = {}) {
  const from = o.from ?? 22;
  const to = o.to ?? 115.4;
  const punchUntil = o.punchUntil ?? 40;
  const pts = [...(story as Point[]), ...(relate as Point[])];
  const hard = times(pts, ['impact', 'drop'], from, to);
  const cuts = times(pts, ['cut'], from, to).filter((t) => !hard.some((h) => Math.abs(h - t) < 0.12));
  const drops = times(pts, ['drop'], from, to);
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
    const pc = punchAt(t, from, punchUntil, drops);
    // just enough overscan that a shove or a turn never shows the stage's edge (the punch's aim included)
    const aim = pc.x;
    const over = (1 + p + (t < 108 ? pumpAt(t) : 0) + (2 * Math.max(Math.abs(x + aim), Math.abs(y))) / 1080 + Math.abs(r) * 0.03) * pc.z;
    const v = `translate3d(${(x + aim).toFixed(2)}px, ${y.toFixed(2)}px, 0) rotate(${r.toFixed(3)}deg) scale(${over.toFixed(5)})`;
    if (v === last) return;
    last = v;
    wrap.style.transform = over === 1 && !x && !y ? '' : v;
  });
}
