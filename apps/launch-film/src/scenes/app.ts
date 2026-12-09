/**
 * app (22–40 s), owned by scenes-story.
 * The real app: home, a prompt sent, a live turn folding into checkpoints, the side panel; Claude Code and Codex in one place. Window frames in 3D space, camera moves, cursor.
 *
 * Placeholder from the director: replace it.
 */
import { caption, el, type SceneCtx } from '../stage';

export function build(s: SceneCtx) {
  const ground = el('div', 'layer', s.root);
  ground.style.background = 'var(--ink)';
  const tag = el('div', '', s.root, 'app · 22–40 s');
  tag.style.cssText = 'position:absolute;left:48px;top:40px;font:500 20px var(--mono);color:var(--ivory-3)';
  const c = caption('app.1', s.root, { x: 960, y: 500, align: 'center', cls: 'big' });
  s.film.el(c.el, { opacity: [[s.t0, 0], [s.t0 + 0.4, 1], [s.t1 - 0.3, 1], [s.t1, 0]] });
}
