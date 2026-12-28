/**
 * Real captures of the app, played on the film's clock.
 *
 * The capture agents write PNG stills and JPEG frame sequences into public/footage/ and describe each one in a
 * manifest (public/footage/<who>.manifest.json, committed; the pictures are not). A still is `<name>.png`; a sequence
 * is a folder `<name>/` holding `f00001.jpg`, `f00002.jpg`, … at the manifest's fps.
 *
 *   const c = clip('memory-panel');          // an element at the capture's CSS size (w x h)
 *   film.on((t) => c.at(t - 44));            // a sequence shows the frame for its local time; a still ignores it
 *
 * `at()` changes the picture only when the frame changes and registers the decode with `pending`, so a render waits
 * until every picture of the frame is on screen (main.ts `FILM.frame`). Regions name places in a capture (a panel, a
 * button) in its CSS pixels, for zooms and callouts: `c.region('enable')` → [x, y, w, h].
 */
export interface Footage {
  name: string;
  kind: 'still' | 'seq';
  /** CSS size of the captured view (the picture itself is `scale` times larger) */
  w: number;
  h: number;
  scale: number;
  fps?: number;
  frames?: number;
  /** what it shows, in a sentence */
  about: string;
  /** named rectangles in CSS pixels of the view: [x, y, w, h] */
  regions?: Record<string, [number, number, number, number]>;
  /** path under public/footage when it is not `<name>.png` or `<name>/` */
  file?: string;
}

const BASE = `${import.meta.env.BASE_URL}footage/`;
export const footage = new Map<string, Footage>();
export const pending = new Set<Promise<unknown>>();

/** Reads every manifest in public/footage (listed in index.json by the capture rigs, or the two known names). */
export async function loadFootage() {
  const names = await fetch(`${BASE}index.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null) as string[] | null;
  for (const m of names ?? ['relate.manifest.json', 'app.manifest.json']) {
    const list = await fetch(BASE + m).then((r) => (r.ok ? r.json() : [])).catch(() => []) as Footage[];
    for (const f of list) footage.set(f.name, f);
  }
}

export interface Clip {
  el: HTMLDivElement;
  info: Footage | undefined;
  /** show the picture for local time t (seconds from the clip's start); clamps to the first and last frame */
  at(t: number): void;
  region(id: string): [number, number, number, number];
}

/** A placeholder shows while a capture is missing, so scenes can be built before the footage exists. */
export function clip(name: string): Clip {
  const info = footage.get(name);
  const el = document.createElement('div');
  el.className = 'clip';
  el.dataset.clip = name;
  const w = info?.w ?? 1440;
  const h = info?.h ?? 900;
  el.style.width = `${w}px`;
  el.style.height = `${h}px`;
  const img = document.createElement('img');
  img.alt = '';
  img.decoding = 'sync';
  el.append(img);
  let shown = '';
  const src = (frame: number) => {
    if (!info) return '';
    if (info.kind === 'still') return BASE + (info.file ?? `${name}.png`);
    return `${BASE}${info.file ?? name}/f${String(frame + 1).padStart(5, '0')}.jpg`;
  };
  if (!info) {
    el.style.background = 'repeating-linear-gradient(45deg, #1b1b1f 0 12px, #141417 12px 24px)';
    el.style.outline = '1px dashed #555';
    const label = document.createElement('div');
    label.textContent = `missing capture: ${name}`;
    label.style.cssText = 'position:absolute;left:24px;top:20px;font:600 22px var(--mono);color:#aaa';
    el.append(label);
    img.remove();
  }
  return {
    el,
    info,
    at(t: number) {
      if (!info) return;
      const n = info.kind === 'seq' ? Math.max(0, Math.min((info.frames ?? 1) - 1, Math.floor(t * (info.fps ?? 30)))) : 0;
      const next = src(n);
      if (next === shown) return;
      shown = next;
      img.src = next;
      const p = img.decode().catch(() => undefined);
      pending.add(p);
      p.finally(() => pending.delete(p));
    },
    region(id: string) {
      return info?.regions?.[id] ?? [0, 0, w, h];
    },
  };
}
