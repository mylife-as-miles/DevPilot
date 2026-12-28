/**
 * Sync points of the Relate part (40 to 90 s) for the sound agent. Scenes register what happens as they build it,
 * so the list never drifts from the picture; the page exposes it as `window.SYNC_RELATE`, and
 * `design/sync-relate.json` is a dump of it (see design/notes-scenes-relate.md for the command).
 */
export type SyncKind = 'cut' | 'caption' | 'node' | 'hairline' | 'build' | 'impact' | 'whoosh' | 'tick' | 'drop';
export interface SyncPoint {
  t: number;
  kind: SyncKind;
  about: string;
  /** a caption's end (publish/make-srt.mjs reads it, as in sync-story.json) */
  t1?: number;
}

const points: SyncPoint[] = [];

export function sync(t: number, kind: SyncKind, about: string, t1?: number) {
  points.push({ t: Math.round(t * 1000) / 1000, kind, about, ...(t1 !== undefined ? { t1: Math.round(t1 * 1000) / 1000 } : {}) });
}

export function syncPoints() {
  return [...points].sort((a, b) => a.t - b.t || a.kind.localeCompare(b.kind));
}

declare global {
  interface Window {
    SYNC_RELATE?: () => SyncPoint[];
  }
}
window.SYNC_RELATE = syncPoints;
