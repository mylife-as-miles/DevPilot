/** Arithmetic of the proof card, pure. */

/** The longest a frame is held while a recording plays (ms). */
const STILL = 1000;

/** How long a frame stays before the next: as long as it did, but a page that stood still is not waited out. */
export const holds = (at: number, next: number) => Math.min(Math.max(0, next - at), STILL);

/** "0:07": a recording is at most a minute long. */
export function clock(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** A picture in a box, whole and in the middle: a frame may have another shape than the first one. */
export function place(w: number, h: number, boxW: number, boxH: number) {
  const k = Math.min(boxW / w, boxH / h);
  const width = w * k;
  const height = h * k;
  return { x: (boxW - width) / 2, y: (boxH - height) / 2, width, height };
}

/** A thumbnail's shape: the picture's own, from a narrow panel's to a wide strip (proof.css says how what is narrower or flatter stands in that). */
export const shape = (w: number, h: number) => Math.min(5, Math.max(0.36, w / h));
