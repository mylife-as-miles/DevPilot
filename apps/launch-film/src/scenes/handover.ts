/**
 * handover (64 to 74 s), owned by scenes-relate.
 *
 *   handover.1  the Claude Code chat and its active task light up; its outstanding work and the passing test run
 *               build round it.
 *   handover.2  objective, open work, test results and the decisions gather into one HandoverCheckpoint; the real
 *               checkpoint (relate-handover), then the handover node, and the checkpoint travels to Codex with the
 *               camera; the real continuation preview of what Codex receives (relate-handover-preview).
 *   handover.3  a restart: the graph blinks out, but the handover and its checkpoint stay lit.
 */
import type { SceneCtx } from '../stage';
import { relateCaption } from '../kit/relate-caption';
import { card } from '../kit/relate-card';
import { CAP, capEnd, links } from '../kit/relate-scene';
import { sync } from '../kit/relate-sync';
import { T } from '../kit/relate-world';

const Hn = T.handover;
const BOX: [number, number, number, number] = [1000, 150, 860, 640];
/** the continuation preview is a tall column: a window of its own shape */
const TALL: [number, number, number, number] = [1230, 150, 630, 640];
const CHECK = 66.9;
/** the key lines the cards push in on (capture CSS px): the checkpoint, then the transfer and the memories it carries */
const LATEST: [number, number, number, number] = [905, 350, 392, 150];
const TRANSFER: [number, number, number, number] = [905, 100, 312, 305];
const CARRIED: [number, number, number, number] = [905, 305, 312, 305];

export function build(s: SceneCtx) {
  const L = links(s);

  const checkpoint = card(s, {
    name: 'relate-handover',
    at: CHECK,
    out: Hn.card,
    cut: 'out',
    from: [0, 0.5],
    box: [[CHECK, BOX]],
    view: [[CHECK, 'checkpoint'], [CHECK + 0.6, LATEST, 'settle']],
  });
  L.add({ node: 'cp', card: checkpoint, region: LATEST, at: Hn.gather + 0.5, out: Hn.card });
  sync(CHECK, 'cut', 'Capture: the checkpoint Claude Code left (outstanding work, verification evidence)');

  const preview = card(s, {
    name: 'relate-handover-preview',
    at: Hn.card,
    out: Hn.cardOut,
    cut: 'in',
    box: [[Hn.card, TALL]],
    view: [[Hn.card, 'preview'], [Hn.card + 0.5, TRANSFER, 'settle'], [Hn.card + 1.5, CARRIED, 'settle']],
    fade: [44, 44, 12, 72],
  });
  L.add({ node: 'codex', card: preview, region: TRANSFER, at: Hn.card + 0.4, out: Hn.cardOut });
  sync(Hn.card, 'cut', 'Hard cut: what Codex receives with its next message (objective, memories, code references)');

  const at1 = s.t0 + 0.15;
  const c1 = relateCaption(s, 'handover.1', { ...CAP, at: at1 });
  const at2 = Math.max(Hn.gather - 0.1, c1.out + 0.1);
  // held over the preview, which shows what it names, until the restart's line
  const c2 = relateCaption(s, 'handover.2', { ...CAP, at: at2, out: Math.max(capEnd('handover.2', at2), Hn.restart - 0.7) });
  const at3 = Math.max(Hn.restart - 0.6, c2.out + 0.1);
  relateCaption(s, 'handover.3', { ...CAP, at: at3, out: Math.max(capEnd('handover.3', at3), s.t1 - 0.1) });
}
