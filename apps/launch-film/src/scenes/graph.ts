/**
 * graph (84 to 90 s), owned by scenes-relate. The peak of the film, on the drop at 84.
 *
 * The camera pulls back on the beat from the failure to the whole store: memory, the codebase, the handover and the
 * experience were one graph all along, round the same checkout.ts, Project and both agents; the rest of a real
 * store (terms, evidence, sessions, declarations) fills in from the centre, the field's light rises, and traffic
 * crosses the whole graph from Claude Code to Codex and back. The line lands phrase by phrase on the beats.
 * (The graph itself is drawn by the relate root; this scene adds the line.)
 */
import { say, type SceneCtx } from '../stage';
import { relateCaption } from '../kit/relate-caption';
import { sync } from '../kit/relate-sync';

export function build(s: SceneCtx) {
  const at = s.t0 + 1.0;
  const out = Math.max(at + 0.25 * say('graph.1').split(' ').length + 0.6 + 0.2, s.t1 - 1.1);
  // the sentences land on the beats: each one's words rise together, half a beat apart
  const words = say('graph.1').split(' ');
  const sentenceOf: number[] = [];
  let n = 0;
  for (const w of words) {
    sentenceOf.push(n);
    if (/[.!?]$/.test(w)) n++;
  }
  relateCaption(s, 'graph.1', { x: 960, y: 900, at, out, align: 'center', cls: 'big', starts: (i) => sentenceOf[i] * 0.5 + (i - sentenceOf.indexOf(sentenceOf[i])) * 0.04 });
  for (let k = 0; k < n; k++) sync(at + k * 0.5, 'tick', `Caption phrase lands: ${words.filter((_, i) => sentenceOf[i] === k).join(' ')}`);
}
