/**
 * failures (74 to 84 s), owned by scenes-relate.
 *
 *   failures.1  in the Codex chat a test run fails: an observation builds with cells missing, and its episode.
 *   failures.2  what failed, what was tried (the attempt), what passed (the observation that verified it); the
 *               real panel's episode (relate-failures).
 *   failures.3  a later Claude Code chat looks it up: the head walks the episode, the attempt and the passing run,
 *               and brings them back before the agent investigates; the real search (relate-failures-search).
 */
import type { SceneCtx } from '../stage';
import { relateCaption } from '../kit/relate-caption';
import { card } from '../kit/relate-card';
import { CAP, capEnd, links } from '../kit/relate-scene';
import { sync } from '../kit/relate-sync';
import { T } from '../kit/relate-world';

const F = T.failures;
const BOX: [number, number, number, number] = [1000, 150, 860, 640];
/** the key lines the cards push in on (capture CSS px): failed, the verified attempt, passed; then the search's find */
const EPISODE: [number, number, number, number] = [905, 395, 392, 225];
const FOUND: [number, number, number, number] = [905, 200, 392, 170];

export function build(s: SceneCtx) {
  const L = links(s);

  const episode = card(s, {
    name: 'relate-failures',
    at: F.card,
    out: F.cardOut,
    from: [0, 0.5],
    box: [[F.card, BOX]],
    view: [[F.card, [905, 96, 510, 400]], [F.card + 0.8, EPISODE, 'settle']],
  });
  L.add({ node: 'ep', card: episode, region: EPISODE, at: F.card + 0.2, out: F.cardOut });
  sync(F.card, 'cut', 'Capture: the episode (failed, the verified attempt, passed)');

  const search = card(s, {
    name: 'relate-failures-search',
    at: F.card2,
    out: s.t1,
    cut: 'out',
    from: [0, 0.5],
    box: [[F.card2, BOX]],
    view: [[F.card2, [905, 0, 510, 380]], [F.card2 + 0.45, FOUND, 'settle']],
    play: { from: 2.3 },
  });
  L.add({ node: 's6', card: search, region: FOUND, at: F.card2 + 0.3, out: s.t1 });
  sync(F.card2, 'cut', 'Capture: the later Claude Code chat finds the failure Codex hit and fixed');

  const at1 = s.t0 + 0.15;
  const c1 = relateCaption(s, 'failures.1', { ...CAP, at: at1 });
  const at2 = Math.max(F.fix - 0.1, c1.out + 0.1);
  // held until the lookup is found, so no beat of the section goes without a line (79.7 to 80.8 was quiet)
  const c2 = relateCaption(s, 'failures.2', { ...CAP, at: at2, out: Math.max(capEnd('failures.2', at2), F.found + 0.1) });
  const at3 = Math.max(F.found + 0.2, c2.out + 0.1);
  relateCaption(s, 'failures.3', { ...CAP, at: at3, out: Math.max(capEnd('failures.3', at3), s.t1 - 0.1) });
}
