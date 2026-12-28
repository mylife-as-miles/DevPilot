/**
 * handover (64 to 74 s), owned by scenes-relate.
 *
 *   handover.1  the Claude Code chat and its active task light up; its outstanding work and the passing test run
 *               build round it.
 *   handover.2  objective, open work, test results and the decisions gather into one HandoverCheckpoint; the real
 *               checkpoint (relate-handover), then the handover node, and the checkpoint travels to Codex with the
 *               camera; the real continuation preview of what Codex receives (relate-handover-preview), then Codex
 *               in the same chat after the switch, its reply picking up from the checkpoint (relate-handover-continue).
 *   handover.3  the switch: Codex starts from the checkpoint in the same chat (from the continue card), and holds
 *               through the restart, where the graph blinks out but the handover and its checkpoint stay lit.
 */
import type { SceneCtx } from '../stage';
import { relateCaption, relateName } from '../kit/relate-caption';
import { card } from '../kit/relate-card';
import { CAP, capEnd, links, panelKeys, regionKeys, RIGHT_X } from '../kit/relate-scene';
import { sync } from '../kit/relate-sync';
import { T } from '../kit/relate-world';

const Hn = T.handover;
const CHECK = 66.9;
/**
 * The cards show the panel across its whole width (`panelKeys`): the task's objective, then the checkpoint Claude
 * Code's turn left (open work, what it reported, the test it ran); what Codex receives, then the memories it carries.
 */
const CHECKPOINT = panelKeys([[CHECK, 126, 384], [CHECK + 0.6, 352, 376, 'settle']], RIGHT_X);
const PREVIEW = panelKeys([[Hn.card, 102, 308], [Hn.card + 0.8, 307, 283, 'settle']], RIGHT_X);
/**
 * Codex continues in the same chat: the switch line, the person's message, then its reply, streamed in from 2.0 to
 * 2.47 s of the capture ("Picked up from Claude Code's checkpoint: ..."). The window opens on the chat under the switch
 * line while Codex thinks and settles on the reply as it lands, then holds it whole.
 */
const CONTINUE_AT = 70.15;
const CONTINUE = regionKeys([[CONTINUE_AT, [300, 350, 580, 280]], [CONTINUE_AT + 0.25, [300, 350, 580, 280]], [CONTINUE_AT + 0.75, [306, 492, 568, 104], 'settle']], RIGHT_X);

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
    out: CONTINUE_AT,
    cut: true,
    ...PREVIEW,
  });
  L.add({ node: 'codex', card: preview, at: Hn.card + 0.4, out: CONTINUE_AT });
  sync(Hn.card, 'cut', 'Hard cut: what Codex receives with its next message (objective, memories, code references)');

  const cont = card(s, {
    name: 'relate-handover-continue',
    at: CONTINUE_AT,
    out: Hn.cardOut,
    cut: 'in',
    play: { from: 1.7 },
    ...CONTINUE,
  });
  L.add({ node: 'codex', card: cont, at: CONTINUE_AT, dur: 0.01, out: Hn.cardOut });
  sync(CONTINUE_AT, 'cut', "Hard cut: Codex continues in the same chat; its reply picks up from Claude Code's checkpoint");

  const at1 = s.t0 + 0.15;
  const c1 = relateCaption(s, 'handover.1', { ...CAP, at: at1, slam: true });
  const at2 = Math.max(Hn.gather - 0.1, c1.out + 0.1);
  // held over the checkpoint and the preview, which show what it names, until the switch
  const c2 = relateCaption(s, 'handover.2', { ...CAP, at: at2, out: Math.max(capEnd('handover.2', at2), CONTINUE_AT - 0.1) });
  // the switch's own line, with Codex picking up in the same chat, held through the restart
  const at3 = Math.max(CONTINUE_AT + 0.1, c2.out + 0.1);
  relateCaption(s, 'handover.3', { ...CAP, at: at3, out: Math.max(capEnd('handover.3', at3), s.t1 - 0.1) });
  relateName(s, 'feature.handover', { ...CAP, at: at1, out: s.t1 - 0.1 });
}
