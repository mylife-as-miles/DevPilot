import { Worker, type WorkerOptions } from 'node:worker_threads';
import { CHECK_BOUNDS, hitText, type BanCheck, type CheckHit } from '../../shared/project-checks';

/**
 * Tries the patterns of a project's checks away from the bridge's own thread.
 *
 * A pattern comes from a file in a repository, and a regular expression can take for ever on a short
 * line ("(a+)+$"). Nothing in JavaScript can interrupt one, and the bridge runs in the desktop app's
 * main process: tried there, one bad pattern would freeze every window. So lines are matched in a
 * worker thread that is ended when it gets nowhere. The worker says in shared memory which check it
 * is on; a check that is still the same one after `HANG_TICKS` looks is given up alone, and the ones
 * after it go on in a new worker. Looks are counted, not milliseconds: a laptop that slept or a
 * bridge that was held up gives nothing up.
 *
 * The worker's source is text (`eval`), as for the bridge's other workers: the packaged app has no
 * file of its own for it.
 */

const TICK_MS = 100;
/** 2 s on one check (over all its lines). */
const HANG_TICKS = 20;
/** A worker that never began: something is wrong with the machine, not with a pattern. */
const START_TICKS = 150;
/** Checks given up in one run, at 2 s each; what is left is said, not waited for. */
const HANGS_MAX = 8;
/** Places kept of one check; more are only counted. */
const FOUND_MAX = 2_000;
/** A pattern that took too long is not tried again for a while (the machine may have been busy). */
const REST_MS = 10 * 60_000;

/** Heads of a scan of the project's files. */
export const SCAN = { files: 20_000, bytes: 64_000_000, file: 1_000_000, softMs: 6_000, hardTicks: 80, sample: 5 };

const source = `
const { parentPort, workerData: d } = require('node:worker_threads');
const beat = new Int32Array(d.beat);
const at = (n) => { Atomics.store(beat, 1, 0); Atomics.store(beat, 0, n + 1); };
const step = () => { Atomics.add(beat, 1, 1); };
const regex = (t) => new RegExp(t.pattern, t.ignoreCase ? 'i' : '');
if (d.tasks) {
  for (let i = d.from; i < d.tasks.length; i++) {
    const t = d.tasks[i];
    if (t.skip) continue;
    at(i);
    try {
      const re = regex(t);
      const found = [];
      let count = 0;
      for (const f of t.files) {
        const lines = d.files[f];
        for (let n = 0; n < lines.length; n++) {
          if (lines[n].length > d.max || !re.test(lines[n])) continue;
          if (++count <= d.keep) found.push([f, n]);
        }
      }
      parentPort.postMessage({ i, found, count });
    } catch { parentPort.postMessage({ i, failed: true }); }
  }
  parentPort.postMessage({ done: true });
} else {
  const fs = require('node:fs');
  const path = require('node:path');
  const re = regex(d.scan);
  const started = performance.now();
  const inRoot = new Map();
  // A folder on the way that is a link may lead out of the project: only files that lie in it count.
  const lies = (dir) => {
    if (!inRoot.has(dir)) {
      let ok = false;
      try {
        const rel = path.relative(d.root, fs.realpathSync(dir));
        ok = rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
      } catch {}
      inRoot.set(dir, ok);
    }
    return inRoot.get(dir);
  };
  at(0);
  const sample = [];
  let count = 0, bytes = 0, more = false;
  for (const rel of d.paths) {
    step();
    if (performance.now() - started > d.softMs || bytes > d.bytes) { more = true; break; }
    const file = path.join(d.root, rel);
    let text;
    try {
      const st = fs.lstatSync(file);
      if (!st.isFile() || st.size > d.file || !lies(path.dirname(file))) continue;
      const buf = fs.readFileSync(file);
      bytes += buf.length;
      if (buf.subarray(0, 8192).includes(0)) continue;
      text = buf.toString('utf8');
    } catch { continue; }
    const lines = text.split('\\n');
    for (let n = 0; n < lines.length; n++) {
      step();
      const line = lines[n].endsWith('\\r') ? lines[n].slice(0, -1) : lines[n];
      if (line.length > d.max || !re.test(line)) continue;
      count++;
      if (sample.length < d.keep) sample.push({ path: rel, line: n + 1, text: line });
    }
  }
  parentPort.postMessage({ scan: { count, more, sample } });
}`;

export type Pattern = Pick<BanCheck, 'pattern' | 'ignoreCase'>;

/** One check and the texts it looks at, by their place in `files`. */
export interface PatternTask extends Pattern {
  files: number[];
}

export interface PatternResult {
  /** Places as [file, line] (indexes), and how many there were in all. */
  found: [number, number][];
  count: number;
  /** It took too long, or the engine gave up on it. */
  hung?: true;
  /** Not tried: others took too long before it. */
  skipped?: true;
}

const keyOf = (p: Pattern) => `${p.ignoreCase ? 'i' : ''}/${p.pattern}`;
const resting = new Map<string, number>();

function rest(p: Pattern) {
  resting.set(keyOf(p), Date.now() + REST_MS);
  if (resting.size > 500) resting.delete(resting.keys().next().value!);
}
const rests = (p: Pattern) => {
  const until = resting.get(keyOf(p));
  if (until === undefined) return false;
  if (Date.now() < until) return true;
  resting.delete(keyOf(p));
  return false;
};

/** Ended from outside (a turn began, the app closes): not a finding. */
export class PatternsAborted extends Error {
  constructor() {
    super('Stopped');
  }
}

type Message = { i?: number; found?: [number, number][]; count?: number; failed?: true; done?: true; scan?: { count: number; more: boolean; sample: CheckHit[] } };

/** One worker until it says it is done, gets nowhere (`hung`), or is ended. `on` gets each check's answer. */
function run(data: Record<string, unknown>, signal: AbortSignal | undefined, stuck: (beat: Int32Array, last: { at: number; line: number; ticks: number; total: number }) => boolean, on: (m: Message) => void): Promise<'done' | 'hung'> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new PatternsAborted());
    const beat = new Int32Array(new SharedArrayBuffer(8));
    const options: WorkerOptions = { eval: true, execArgv: [], workerData: { ...data, beat: beat.buffer }, resourceLimits: { maxOldGenerationSizeMb: 512 } };
    const worker = new Worker(source, options);
    const last = { at: 0, line: 0, ticks: 0, total: 0 };
    let over = false;
    const end = (go: () => void) => {
      if (over) return;
      over = true;
      clearInterval(timer);
      signal?.removeEventListener('abort', onAbort);
      void worker.terminate();
      go();
    };
    const onAbort = () => end(() => reject(new PatternsAborted()));
    const timer = setInterval(() => {
      const at = Atomics.load(beat, 0);
      last.total++;
      if (at !== last.at) Object.assign(last, { at, line: 0, ticks: 0 });
      last.ticks++;
      if (!at) {
        if (last.ticks > START_TICKS) end(() => reject(new Error('The worker for the checks did not start.')));
      } else if (stuck(beat, last)) end(() => resolve('hung'));
    }, TICK_MS);
    signal?.addEventListener('abort', onAbort, { once: true });
    worker.on('message', (m: Message) => {
      if (over) return;
      on(m);
      if (m.done || m.scan) end(() => resolve('done'));
    });
    // Out of memory in the middle of a check is that check's doing, as taking too long is.
    worker.on('error', (err) => end(() => (Atomics.load(beat, 0) ? resolve('hung') : reject(err))));
    worker.on('exit', () => end(() => (Atomics.load(beat, 0) ? resolve('hung') : reject(new Error('The worker for the checks ended.')))));
  });
}

/**
 * Tries every task on its lines. One that takes too long says so in its own result; the others still
 * count. `anew`: also one that took too long a moment ago (somebody asked for it).
 */
export async function runPatterns(tasks: PatternTask[], files: string[][], signal?: AbortSignal, anew = false): Promise<PatternResult[]> {
  const out: PatternResult[] = tasks.map((t) => (!anew && rests(t) ? { found: [], count: 0, hung: true } : { found: [], count: 0 }));
  const list = tasks.map((t, i) => ({ pattern: t.pattern, ignoreCase: !!t.ignoreCase, files: t.files, skip: !!out[i].hung || !t.files.length }));
  let from = 0;
  for (let hangs = 0; list.slice(from).some((t) => !t.skip); hangs++) {
    if (hangs >= HANGS_MAX) {
      for (let i = from; i < list.length; i++) if (!list[i].skip) out[i].skipped = true;
      break;
    }
    let on = from;
    const how = await run(
      { tasks: list, files, from, max: CHECK_BOUNDS.line, keep: FOUND_MAX },
      signal,
      (_beat, last) => {
        on = last.at - 1;
        return last.ticks > HANG_TICKS;
      },
      (m) => {
        if (m.i === undefined) return;
        on = m.i + 1;
        if (m.failed) out[m.i].hung = true;
        else Object.assign(out[m.i], { found: m.found, count: m.count });
      },
    );
    if (how === 'done') break;
    while (on < list.length && list[on].skip) on++;
    if (on >= list.length) break;
    out[on].hung = true;
    rest(tasks[on]);
    from = on + 1;
  }
  return out;
}

/** Counts the lines of the project's files a pattern finds; 'hung' when it takes too long. */
export async function scanFiles(pattern: Pattern, root: string, paths: string[], signal?: AbortSignal): Promise<{ count: number; more: boolean; sample: Omit<CheckHit, 'check'>[] } | 'hung'> {
  if (!paths.length) return { count: 0, more: false, sample: [] };
  let got: Message['scan'];
  await run(
    { scan: { pattern: pattern.pattern, ignoreCase: !!pattern.ignoreCase }, root, paths, softMs: SCAN.softMs, bytes: SCAN.bytes, file: SCAN.file, max: CHECK_BOUNDS.line, keep: SCAN.sample },
    signal,
    (beat, last) => {
      const line = Atomics.load(beat, 1);
      if (line !== last.line) Object.assign(last, { line, ticks: 0 });
      return last.ticks > HANG_TICKS || last.total > SCAN.hardTicks;
    },
    (m) => {
      if (m.scan) got = m.scan;
    },
  );
  if (!got) {
    rest(pattern);
    return 'hung';
  }
  return { ...got, sample: got.sample.map((h) => ({ ...h, text: hitText(h.text) })) };
}

/** Lines on which a pattern that can take for ever usually does: long ones of a kind that almost match. */
export function probes(bad: string): string[] {
  const long = CHECK_BOUNDS.line - 1;
  const fill = (s: string) => s.repeat(Math.ceil(long / s.length)).slice(0, long);
  return ['', `${fill('a')}!`, `${fill(' ')}x`, `${fill('0')}!`, `${fill(bad)}\u0001`, `${fill(bad.trim().slice(0, 1) || 'a')}\u0001`];
}
