/**
 * app (22–40 s), owned by scenes-story.
 *
 * The real app floating in space on the field: home lands as a window out of the dark (22.0), the
 * camera leans in on the composer while a prompt is typed (24.0), stays on the key for the send
 * (26.0) and pulls back as home hands over to the chat, then follows the live turn folding into
 * checkpoints (28.0, "Your agents do the work."), the finished turn's Worked line and answer (32.0,
 * "Devpilot shows it."), and after a dither cut the model panel with both agents (35.5, "One calm
 * place for Claude Code and Codex."), which hands over to the Relate part. Cuts land on bars;
 * captions stand on a low shade at the foot of the frame.
 *
 * Captures come from capture-app (design/SHOTS.md). Regions are read from the manifest; until a
 * capture is there a guess of where the region stands keeps the camera's moves in shape.
 */
import { ease, key, seg, wob } from '@devpilot/cines';
import { clip, type Clip } from '../clip';
import { el, type SceneCtx } from '../stage';
import { APP } from '../kit/story-plan';
import { camStyle, frame, regionOr, seqTime, type Cam, type CamKey, type Rect } from '../kit/story-cam';
import { capKeys, storyCap } from '../kit/story-text';
import { dither } from '../kit/story-dither';
import { fieldLayer, fieldShade } from '../kit/story-field';
import { grain } from '../kit/story-grain';
import { fieldAt } from './title';
import { CAP } from '../kit/relate-scene';
import '../css/story.css';

const WHOLE: Rect = [0, 0, 1440, 900];

export function build(s: SceneCtx) {
  const { film } = s;
  el('div', 's-ink', s.root);
  const field = fieldLayer(s.root);
  fieldShade(s.root);
  // the title's field, held, a touch lower while the window is up, gone into ink at the hand-over
  film.on((t) => {
    const f = fieldAt(t);
    const o = f.o * key(t, [[APP.enter[0], 1], [APP.enter[1], 0.78], [APP.exit[0], 0.78], [APP.exit[1], 0, 'inQuad']]);
    field.style.opacity = o.toFixed(3);
    field.style.transform = `scale(${f.s.toFixed(4)})`;
  });

  // ── the window and its captures ──
  const space = el('div', 's-space', s.root);
  const win = el('div', 's-win', space);
  const clips: Record<string, Clip> = {};
  for (const sh of APP.shots) {
    const c = clip(sh.name);
    win.append(c.el);
    clips[sh.name] = c;
  }
  const wveil = el('div', 's-wveil', win);

  // which capture shows, and its frame
  const ends = APP.shots.map((sh, i) => APP.shots[i + 1]?.at ?? s.t1);
  film.on((t) => {
    APP.shots.forEach((sh, i) => {
      const c = clips[sh.name];
      const on = t >= sh.at && t < ends[i];
      const first = i === 0 && t < sh.at;
      const vis = on || first;
      if (c.el.style.visibility !== (vis ? '' : 'hidden')) c.el.style.visibility = vis ? '' : 'hidden';
      if (vis) c.at(seqTime(c, t, sh.at, ends[i] - sh.at, { max: sh.name === 'app-turn' ? 2 : 1.6 }));
    });
  });

  // regions (the manifest's, else where they stand in the app's layout at 1440 x 900)
  const R = {
    composer: regionOr(clips['app-home'], 'composer', [500, 430, 704, 112]),
    typeComposer: regionOr(clips['app-type'], 'composer', [500, 430, 704, 112]),
    send: regionOr(clips['app-send'], 'send', [1158, 496, 40, 40]),
    sendComposer: regionOr(clips['app-send'], 'composer', [500, 430, 704, 112]),
    timeline: regionOr(clips['app-turn'], 'timeline', [450, 70, 810, 380]),
    live: regionOr(clips['app-turn'], 'live', [470, 190, 770, 220]),
    worked: regionOr(clips['app-done'], 'worked', [470, 250, 720, 30]),
    answer: regionOr(clips['app-done'], 'answer', [470, 290, 760, 320]),
    panel: regionOr(clips['app-models'], 'panel', [880, 330, 360, 440]),
  };
  const near = (r: Rect, pad: number): Rect => [r[0] - pad, r[1] - pad * 0.6, r[2] + pad * 2, r[3] + pad * 1.2];
  /** the window's stage (its sheet, x 288 to 1432 of the capture) across the frame, edges just past the frame's (1.70x
   *  and more), capture row `cy` at the frame's centre */
  const stage = (cy: number, sc: number): Cam => ({ cx: 860, cy, ls: Math.log(Math.max(1.7, sc)), ox: 0, oy: 0, rx: 0, ry: 0 });

  // ── the camera ──
  const rest = frame(WHOLE, 0.8, { oy: -18 });
  const cams: CamKey[] = [
    [APP.enter[0], { ...frame(WHOLE, 0, { s: 0.5, oy: 170 }), rx: 30, ry: -12 }],
    [APP.enter[1], rest, ease.settle],
    [24.0, { ...rest, ls: rest.ls + 0.015 }],
    // leans in on the composer as the prompt is typed
    [25.0, frame(near(R.typeComposer, 140), 0.86, { ox: -30, oy: -10, max: 1.9 }), ease.unfold],
    [26.0, frame(near(R.typeComposer, 120), 0.86, { oy: -10, max: 1.95 })],
    // the send: on the key through the press, then a cut on the beat to the whole window as home hands over to the
    // chat. app-send plays at 1.6x from 26.0 and its composer leaves home on frame 22 (26.458), so the close view holds
    // to 26.45 and the next video frame (26.467) is the whole window: the composer in the dock, the message at the
    // top. Pulled back slowly, the close view held the emptied middle of the stage (both judges of the second round)
    [26.42, frame(near(R.sendComposer, 90), 0.9, { oy: -10, max: 2.05 }), ease.inOutCubic],
    [26.45, frame(near(R.sendComposer, 90), 0.9, { oy: -10, max: 2.05 })],
    [26.46, frame(WHOLE, 0.84, { oy: -30 })],
    // the live turn: the stage fills the frame edge to edge (no sliver of the sidebar), and from here the camera only
    // drifts: no zoom in and out
    [28.0, frame(WHOLE, 0.84, { oy: -30 })],
    [29.0, stage(400, 1.7), ease.unfold],
    [31.6, stage(385, 1.71), ease.inOutSine],
    // done: the Worked line and the answer, the same frame drifting on; the frame's top stays below the session
    // header (window y 44), which half in view at the edge read as cut (three judges over two rounds)
    [32.0, stage(362, 1.71)],
    [35.45, stage(356, 1.74), ease.inOutSine],
    // the models: the panel over the composer, the window's lower edge above the caption
    [35.5, stage(690, 1.72)],
    [37.2, stage(697, 1.76), ease.unfold],
    [APP.exit[0], stage(697, 1.78)],
    [APP.exit[1], { ...stage(690, 1.78), ls: Math.log(1.78 * 1.2) }, ease.inCubic],
  ];
  film.on((t) => {
    const c = camStyle(cams, t);
    // a breath of float while the whole window is in view
    const whole = key(t, [[APP.enter[1] - 0.4, 0], [APP.enter[1], 1], [24.0, 1], [24.6, 0]]);
    const tilt = whole ? ` rotateY(${(wob(t, 0.18, 4) * 0.8 * whole).toFixed(3)}deg) rotateX(${(wob(t, 0.15, 9) * 0.6 * whole).toFixed(3)}deg)` : '';
    win.style.transformOrigin = c.origin;
    win.style.transform = c.transform + tilt;
  });

  // the window comes out of the ink, and goes back into it at the hand-over
  film.on((t) => {
    const u = t < APP.exit[0] ? seg(t, APP.enter[0], APP.enter[0] + 0.32) : 1 - seg(t, APP.exit[0] + 0.1, APP.exit[1] - 0.04);
    dither(win, u, 8);
  });
  // the dither cut to the model panel: the shell covers, the camera jumps, the shell uncovers
  const cutAt = APP.shots.find((x) => x.cut === 'veil')!.at;
  film.on((t) => {
    const u = t < cutAt ? seg(t, cutAt - 0.17, cutAt) : 1 - seg(t, cutAt + 0.03, cutAt + 0.23);
    dither(wveil, u, 6);
  });

  // ── captions on a low shade ──
  const under = el('div', 's-under', s.root);
  film.el(under, { opacity: [[28.2, 0], [28.6, 1], [APP.exit[0], 1], [APP.exit[1], 0]] });
  for (const c of APP.caps) {
    // the running caption: where the Relate part's stand
    const cap = storyCap(c.id, s.root, CAP.x, CAP.y, { align: 'left', cls: 'run' });
    capKeys(film, cap, c.in, c.out, { stagger: 0.075 });
  }

  grain(film, s.root, 'ink', 0.08, 13);
}
