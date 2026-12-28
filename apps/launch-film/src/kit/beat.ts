/**
 * Stomp typography (10 Dec, the author: "a more upbeat sound like Apple kinetic stomp typography"): every word of a
 * caption lands on the 120 BPM grid, an eighth note apart (a sixteenth when eighths would not land a long line in
 * its time), so each word is a hit of the score. The captions register their words here; the page exposes them as
 * `window.SYNC_WORDS` and scripts/dump-sync.mjs writes them into design/sync-story.json as kind `word`, which the
 * score (audio/tools/score.py) answers with a stomp, a clap or a snap.
 */
export const EIGHTH = 0.25;
export const SIXTEENTH = 0.125;

/** the grid point at or after t (a hair of tolerance, so a line put on the grid stays where it is) */
export const onGrid = (t: number, step = EIGHTH) => Math.ceil((t - 0.02) / step) * step;

/** each word's start for a line of n words coming in at tIn, the last landing by `by` if it can */
export function beatStarts(tIn: number, n: number, by = Infinity): number[] {
  const g0 = onGrid(tIn);
  const step = n > 1 && g0 + (n - 1) * EIGHTH > by ? SIXTEENTH : EIGHTH;
  return Array.from({ length: n }, (_, i) => g0 + i * step);
}

const words: number[] = [];

/** a word lands at t: the score answers it */
export function wordHit(t: number) {
  if (Number.isFinite(t)) words.push(Math.round(t * 1000) / 1000);
}

export function wordHits() {
  return [...new Set(words)].sort((a, b) => a - b);
}

declare global {
  interface Window {
    SYNC_WORDS?: () => number[];
  }
}
window.SYNC_WORDS = wordHits;
