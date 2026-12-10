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
import { CAP, capEnd, links, panelKeys, RIGHT_X } from '../kit/relate-scene';
import { sync } from '../kit/relate-sync';
import { T } from '../kit/relate-world';

const Hn = T.handover;
const CHECK = 66.9;
/**
 * The cards show the panel across its whole width (`panelKeys`): the task's objective, then the checkpoint Claude
 * Code's turn left (open work, what it reported, the test it ran); what Codex receives, then the memories it carries.
 */
const CHECKPOINT = panelKeys([[CHECK, 126, 384], [CHECK + 0.6, 352, 376, 'settle']], RIGHT_X);
const PREVIEW = panelKeys([[Hn.card, 102, 308], [Hn.card + 1.3, 307, 283, 'settle']], RIGHT_X);

export function build(s: SceneCtx) {
  const L = links(s);

  const checkpoint = card(s, {
    name: 'relate-handover',
    at: CHECK,
    out: Hn.card,
    cut: 'out',
    from: [0, 0.5],
    ...CHECKPOINT,
  });
  L.add({ node: 'cp', card: checkpoint, at: Hn.gather + 0.5, out: Hn.card });
  sync(CHECK, 'cut', 'Capture: the checkpoint Claude Code left (outstanding work, verification evidence)');

  const preview = card(s, {
    name: 'relate-handover-preview',
    at: Hn.card,
    out: Hn.cardOut,
    cut: 'in',
    ...PREVIEW,
  });
  L.add({ node: 'codex', card: preview, at: Hn.card + 0.4, out: Hn.cardOut });
  sync(Hn.card, 'cut', 'Hard cut: what Codex receives with its next message (objective, memories, code references)');

  const at1 = s.t0 + 0.15;
  const c1 = relateCaption(s, 'handover.1', { ...CAP, at: at1 });
  const at2 = Math.max(Hn.gather - 0.1, c1.out + 0.1);
  // held over the preview, which shows what it names, until the restart's line
  const c2 = relateCaption(s, 'handover.2', { ...CAP, at: at2, out: Math.max(capEnd('handover.2', at2), Hn.restart - 0.7) });
  const at3 = Math.max(Hn.restart - 0.6, c2.out + 0.1);
  relateCaption(s, 'handover.3', { ...CAP, at: at3, out: Math.max(capEnd('handover.3', at3), s.t1 - 0.1) });
}
