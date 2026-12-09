/**
 * open (0–14 s), owned by scenes-story.
 * Cold open in the motion-recreation caption voice. Paper and grain. A question, a short answer. The things an agent learns (a decision, a file, a failed test, a handover, an account) appear as scattered labelled dots, unconnected; then they join with lines into a graph and the graph folds into the Devpilot pixel mark.
 *
 * Placeholder from the director: replace it.
 */
import { caption, el, type SceneCtx } from '../stage';

export function build(s: SceneCtx) {
  const ground = el('div', 'layer', s.root);
  ground.style.background = 'var(--ink)';
  const tag = el('div', '', s.root, 'open · 0–14 s');
  tag.style.cssText = 'position:absolute;left:48px;top:40px;font:500 20px var(--mono);color:var(--ivory-3)';
  const c = caption('open.1', s.root, { x: 960, y: 500, align: 'center', cls: 'big' });
  s.film.el(c.el, { opacity: [[s.t0, 0], [s.t0 + 0.4, 1], [s.t1 - 0.3, 1], [s.t1, 0]] });
}
