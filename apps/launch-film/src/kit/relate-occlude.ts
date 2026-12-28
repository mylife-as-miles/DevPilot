/**
 * What lies over the Relate part's graph at t: the captures' windows and the captions. The graph fades a label
 * that one covers rather than show it cut at the window's edge (graph.ts `occluders`). Cards and captions register
 * themselves as they are built; the graph asks on every frame.
 */
import type { Occluder } from './graph';

type Source = (t: number) => Occluder | null;
const sources: Source[] = [];

export function occlude(src: Source) {
  sources.push(src);
}

export function occludersAt(t: number): Occluder[] {
  const out: Occluder[] = [];
  for (const s of sources) {
    const o = s(t);
    if (o && o.a > 0) out.push(o);
  }
  return out;
}
