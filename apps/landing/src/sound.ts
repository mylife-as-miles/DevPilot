/**
 * Sound for the page, off until the visitor turns it on with the switch in the nav (remembered for
 * the next visit, and started again by the first press after it, as browsers ask). Then a quiet
 * dawn bed loops under the page and a few small sounds answer: a tick when the pointer rests on a
 * control, a press, the send key's breath of air, and the intro's cues on its film clock. Web
 * Audio; the files and their levels come from public/sound/sounds.json, which audio/tools/sound.py
 * makes from audio/plan.json. Nothing is fetched until sound is turned on.
 */
interface SoundFile {
  url: string;
  dur: number;
  loop?: [number, number];
}
interface Cue {
  t: number;
  sound: string;
  gain: number;
}
interface Index {
  sounds: Record<string, SoundFile>;
  ui: Record<string, number>;
  intro: { cues: Cue[] };
}

const KEY = 'dp-sound';
const BASE = import.meta.env.BASE_URL;
const dB = (v: number) => 10 ** (v / 20);

let on = false;
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let bed: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
let index: Index | null = null;
let loading: Promise<void> | null = null;
const buffers = new Map<string, AudioBuffer>();
const watchers = new Set<(on: boolean) => void>();

function stored() {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}
function store(v: boolean) {
  try {
    localStorage.setItem(KEY, v ? '1' : '0');
  } catch {
    /* private mode: the choice lasts for this visit */
  }
}

async function load() {
  if (loading) return loading;
  loading = (async () => {
    const res = await fetch(`${BASE}sound/sounds.json`);
    index = (await res.json()) as Index;
    await Promise.all(
      Object.entries(index.sounds).map(async ([id, f]) => {
        const data = await (await fetch(BASE + f.url)).arrayBuffer();
        buffers.set(id, await ctx!.decodeAudioData(data));
      }),
    );
  })();
  return loading;
}

function startBed() {
  if (!ctx || !master || bed || !index) return;
  const buf = buffers.get('bed');
  const f = index.sounds.bed;
  if (!buf || !f?.loop) return;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  [src.loopStart, src.loopEnd] = f.loop;
  const gain = ctx.createGain();
  const now = ctx.currentTime;
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(dB(index.ui.bed ?? -9), now + 2.5);
  src.connect(gain).connect(master);
  src.start(now, f.loop[0]);
  bed = { src, gain };
}

function stopBed(after = 0.6) {
  if (!ctx || !bed) return;
  const { src, gain } = bed;
  const now = ctx.currentTime;
  gain.gain.cancelScheduledValues(now);
  gain.gain.setValueAtTime(gain.gain.value, now);
  gain.gain.linearRampToValueAtTime(0, now + after);
  src.stop(now + after + 0.05);
  bed = null;
}

async function start() {
  ctx ??= new AudioContext({ latencyHint: 'interactive' });
  if (!master) {
    master = ctx.createGain();
    master.connect(ctx.destination);
  }
  await ctx.resume();
  await load();
  if (!on) return;
  startBed();
}

/** Plays a sound now (or `at` seconds from now) at `gain` dB, if sound is on and running. */
function play(id: string, gain = 0, at = 0) {
  if (!on || !ctx || !master || ctx.state !== 'running') return;
  const buf = buffers.get(id);
  if (!buf) return;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const g = ctx.createGain();
  g.gain.value = dB(gain);
  src.connect(g).connect(master);
  src.start(ctx.currentTime + at);
}

function set(v: boolean) {
  if (v === on) return;
  on = v;
  store(v);
  for (const w of watchers) w(v);
  if (v) start().then(() => play('bloom', index?.ui.bloom ?? -12));
  else stopBed();
}

export const sound = {
  get on() {
    return on;
  },
  toggle: () => set(!on),
  watch(fn: (on: boolean) => void) {
    watchers.add(fn);
    fn(on);
    return () => watchers.delete(fn);
  },
  /** A sound at its page level (`ui` in the plan), or at `gain` dB when given. */
  play(id: string, gain?: number) {
    play(id, gain ?? index?.ui[id] ?? index?.ui[id.replace(/\d+$/, '')] ?? -18);
  },
  /** The intro's cues: call with the film's time on every frame; a cue plays when t passes it at the film's own pace. */
  filmAt(t: number) {
    const last = filmT;
    filmT = t;
    if (!index || t < last || t - last > 0.12) return;
    for (const c of index.intro.cues) if (c.t > last && c.t <= t) play(c.sound, c.gain);
  },
};
let filmT = 0;

/** The nav's switch, the page's quiet answers to the pointer, and the remembered choice. */
export function initSound() {
  const btn = document.querySelector<HTMLButtonElement>('.nav-sound');
  if (btn) {
    btn.addEventListener('click', () => sound.toggle());
    sound.watch((v) => {
      btn.setAttribute('aria-pressed', String(v));
      btn.title = v ? 'Sound on' : 'Sound off';
    });
  }
  // the choice of a last visit: on again with the first press (a browser starts sound only after one)
  if (stored()) {
    on = true;
    for (const w of watchers) w(true);
    const wake = () => {
      removeEventListener('pointerdown', wake, true);
      removeEventListener('keydown', wake, true);
      if (on) start();
    };
    addEventListener('pointerdown', wake, true);
    addEventListener('keydown', wake, true);
    // where the browser says sound may start before a press, start now (the intro then plays its cues)
    const policy = (navigator as Navigator & { getAutoplayPolicy?: (kind: string) => string }).getAutoplayPolicy;
    if (policy?.call(navigator, 'audiocontext') === 'allowed') start();
  }

  // a tick when the pointer comes to a control, a press when it goes down on one
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const CONTROL = 'a[href], button, [role="button"], [data-sound]';
  let lastTick = 0;
  let lastEl: Element | null = null;
  if (fine)
    document.addEventListener('pointerover', (e) => {
      if (!on) return;
      const el = (e.target as Element).closest?.(CONTROL);
      if (!el || el === lastEl) return;
      lastEl = el;
      const now = performance.now();
      if (now - lastTick < 70) return;
      lastTick = now;
      sound.play('tick');
    });
  document.addEventListener('pointerout', (e) => {
    const to = (e.relatedTarget as Element | null)?.closest?.(CONTROL);
    if (!to) lastEl = null;
  });
  document.addEventListener('pointerdown', (e) => {
    if (on && (e.target as Element).closest?.(CONTROL)) sound.play('click');
  });

  // a hidden tab is silent
  document.addEventListener('visibilitychange', () => {
    if (!ctx || !on) return;
    if (document.visibilityState === 'hidden') ctx.suspend();
    else ctx.resume();
  });
}
