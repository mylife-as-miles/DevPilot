/**
 * codebase (54 to 64 s), owned by scenes-relate.
 *
 *   codebase.1  from checkout.ts the code blooms: discountFor (this function), the symbol that calls it, checkout,
 *               postCheckout, the two test files; edges labelled declares, imports, calls, references.
 *   codebase.2  the commit joins the files (Git history) and Codex's rule links to the discountFor symbol; the real
 *               app builds the codebase graph and counts it (relate-codebase-build).
 *   codebase.3  a head follows the calls from discountFor through discount and checkout to the related tests
 *               (static analysis, a likely association); the real explorer traces the same paths
 *               (relate-codebase-impact).
 */
import type { SceneCtx } from '../stage';
import { relateCaption, relateName } from '../kit/relate-caption';
import { card } from '../kit/relate-card';
import { CAP, capEnd, links, panelKeys, RIGHT_X } from '../kit/relate-scene';
import { sync } from '../kit/relate-sync';
import { T } from '../kit/relate-world';

const C = T.codebase;
/**
 * The cards show the panel across its whole width (`panelKeys`): the build, settling on the counts; the explorer,
 * whose results scroll in at 62.73 to 63.23, settling on the first relationship path once they have.
 */
const BUILD = panelKeys([[C.card, 130, 230], [C.card + 1.05, 130, 164, 'settle']], RIGHT_X, 450);
const IMPACT = panelKeys([[C.card2, 108, 330], [C.card2 + 1.1, 108, 330], [C.card2 + 1.7, 260, 158, 'settle']], RIGHT_X, 450);

export function build(s: SceneCtx) {
  const L = links(s);

  const built = card(s, {
    name: 'relate-codebase-build',
    at: C.card,
    out: C.cardOut,
    from: [0, 0.5],
    ...BUILD,
    // from the end of the analysis: the counts are there as the card lands (from 1.2 it said "No graph for this
    // view yet" for 1.3 s beside the graph already drawn, both judges of the third round)
    play: { from: 2.3 },
  });
  L.add({ node: 'dsc', card: built, at: C.card + 0.2, out: C.cardOut });
  sync(C.card, 'cut', 'Capture: the codebase graph builds in the app and is counted');

  const impact = card(s, {
    name: 'relate-codebase-impact',
    at: C.card2,
    out: s.t1,
    cut: 'out',
    from: [0, 0.5],
    ...IMPACT,
    play: { from: 3.3 },
  });
  L.add({ node: 'q', card: impact, at: C.card2 + 0.2, out: s.t1 });
  sync(C.card2, 'cut', 'Capture: the explorer traces discountFor through its callers');

  const at1 = s.t0 + 0.15;
  const c1 = relateCaption(s, 'codebase.1', { ...CAP, at: at1, slam: true });
  const at2 = Math.max(C.history, c1.out + 0.1);
  const c2 = relateCaption(s, 'codebase.2', { ...CAP, at: at2, out: Math.max(capEnd('codebase.2', at2), C.cardOut - 0.2) });
  const at3 = Math.max(C.impact - 0.2, c2.out + 0.1);
  relateCaption(s, 'codebase.3', { ...CAP, at: at3, out: Math.max(capEnd('codebase.3', at3), s.t1 - 0.1) });
  relateName(s, 'feature.codebase', { ...CAP, at: at1, out: s.t1 - 0.1 });
}
