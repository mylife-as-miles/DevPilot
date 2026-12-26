import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, mkdir, readdir, readFile, realpath, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ToolItem } from '../../shared/protocol';
import {
  CHECK_BOUNDS,
  checkId,
  CHECKS_FILE,
  CHECKS_VERSION,
  filesOf,
  hitText,
  readCheck,
  readChecks,
  sameCheck,
  type BanCheck,
  type CheckHit,
  type CheckProposal,
  type ChecksState,
  type CheckTrial,
  type ProjectCheck,
} from '../../shared/project-checks';
import type { App } from '../app';
import { within, type FolderRoot } from '../core/contain';
import type { SessionRuntime } from '../core/runtime';
import { writeDurable } from '../util/durable';
import { checkoutTop } from '../util/which';
import { openOwnFile, runGit } from './git';
import { probes, runPatterns, SCAN, scanFiles } from './project-checks-worker';

/**
 * The project's checks on this computer (`shared/project-checks.ts` says what they are): reads, tries
 * and writes `.devpilot/checks.json`, and keeps which commands the person allowed. What a turn wrote
 * is looked at by `core/check-loop.ts`, which asks here for the checks and for the matching.
 *
 * The file comes with a repository, so nothing in it is trusted:
 *   - it is read bounded, only as a plain file of the project (no link is followed), and an entry
 *     that is not a check is said and left out while the rest holds;
 *   - a pattern runs in a worker thread that can be ended (`project-checks-worker.ts`);
 *   - a command runs only once the person allowed that exact command for that project here. What it
 *     then starts (a script of the project's) is the project's own code, which an agent may have
 *     changed: allowing "npm run lint" trusts the project as running it by hand does.
 *
 * Which folder is the project: the nearest one upward from the chat's that holds the file or `.git`,
 * else the chat's folder itself. A home folder or a drive is no project for the folders in it. A
 * chat in a lane (a worktree beside the project) has the project's checks too: when its own checkout
 * lacks the file, the file of the folder the lane came from is read, and written.
 */

const FILE_BYTES = 256_000;
/** Projects whose allowances are kept, and commands allowed in one. */
const ALLOWED_ROOTS = 500;
const ALLOWED_RUNS = 200;
/** Proposals of one chat that may wait for the person at the same time. */
const WAITING_MAX = 3;
/** Never the project's own text: made, fetched or kept by a tool. Only for a folder git does not list. */
const SKIPPED = new Set(['node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'out', 'target', 'coverage', 'vendor', '.next', '.nuxt', '.cache', '.venv', 'venv', '__pycache__', '.gradle', '.idea', 'Pods']);

const posix = (p: string) => (path.sep === '\\' ? p.replace(/\\/g, '/') : p);
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
/** Paths of one file system as they compare there. */
const fold = (p: string) => (process.platform === 'win32' ? p.toLowerCase() : p);
const there = (p: string) => lstat(p).then(() => true, () => false);

/** Lets the bridge's loop go on between slices of a long loop over untrusted input. */
export function slices(ms = 8): () => Promise<void> | undefined {
  let at = performance.now();
  return () => {
    if (performance.now() - at < ms) return undefined;
    return new Promise<void>((r) => setImmediate(() => ((at = performance.now()), r())));
  };
}

/** The command an entry of the file runs, whatever the entry is. */
const runOf = (e: unknown): string => {
  const o = e as { kind?: unknown; run?: unknown } | null | undefined;
  return !!o && typeof o === 'object' && o.kind === 'command' && typeof o.run === 'string' ? o.run.trim() : '';
};

/** Where a folder's checks are. */
interface Place {
  /** The project's folder the chat works in: what paths in a report are read from. */
  root: string;
  /** The folder whose file holds (another one only for a lane). */
  home: string;
  /** What the person's allowances are kept under. */
  key: string;
}

interface Read {
  exists: boolean;
  checks: ProjectCheck[];
  problems: string[];
  stamp: string;
  /** The file as parsed, to write back with everything a newer or another tool put into it. */
  raw?: Record<string, unknown>;
  /** Why it is not written over. */
  locked?: string;
}

/** The checks of a folder at one moment (`ProjectChecks.load`). */
export interface ChecksSnapshot {
  root: string;
  /** Every check that is on, commands not allowed too: what holds is asked with `now`. */
  checks: ProjectCheck[];
  stamp: string;
  home: string;
  key: string;
  /** The person's own changes up to here are in it. */
  seq: number;
}

/** Lines of one file to look at, with the numbers they have now. */
export interface LinesOf {
  path: string;
  /** A line taken out of the file has a number below zero: it is tried as well, to know what was there before. */
  lines: { line: number; text: string }[];
}

export class ProjectChecks {
  private userHome: Promise<string>;

  constructor(
    private app: Pick<App, 'store' | 'sessions' | 'emit' | 'log'>,
    opts: { userHome?: string } = {},
  ) {
    const dir = path.resolve(opts.userHome ?? os.homedir());
    this.userHome = realpath(dir).catch(() => dir);
  }

  // ── where ──

  /** The project's folder upward from a real path (see the header). */
  private async up(real: string): Promise<string> {
    return (await this.marked(real)) ?? real;
  }

  /** The nearest folder from here up that carries a project's mark; none is looked for in the home folder or above it. */
  private async marked(real: string): Promise<string | null> {
    const home = await this.userHome;
    for (let at = real, i = 0; i < 64; i++) {
      const parent = path.dirname(at);
      if (parent === at || within(at, home)) break;
      if ((await there(path.join(at, CHECKS_FILE))) || (await there(path.join(at, '.git')))) return at;
      at = parent;
    }
    return null;
  }

  /** The project's folder a chat in `cwd` works in, without reading its checks. */
  async rootOf(cwd: string): Promise<string> {
    return (await this.locate(cwd)).root;
  }

  /**
   * The project a chat's folder belongs to, also where that folder is gone: then only by the mark of one
   * above it. Without that nothing says whose it was: two projects that were deleted would meet in the
   * folder both stood in.
   */
  async projectOf(folder: string): Promise<string | null> {
    for (let at = path.resolve(folder), gone = false; ; gone = true) {
      try {
        const real = await realpath(at);
        return gone ? await this.marked(real) : await this.rootOf(real);
      } catch (err) {
        if (!['ENOENT', 'ENOTDIR'].includes((err as NodeJS.ErrnoException).code ?? '') || path.dirname(at) === at) return null;
        at = path.dirname(at);
      }
    }
  }

  /** Whether a folder is the person's home or one above it: no project, and what is written there holds everywhere. */
  async isHome(root: string): Promise<boolean> {
    return within(root, await this.userHome);
  }

  private async locate(cwd: string): Promise<Place> {
    if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) throw new Error('Choose a folder first.');
    const real = await realpath(cwd).catch(() => null);
    if (!real || !(await stat(real)).isDirectory()) throw new Error('This folder is not there any more.');
    const root = await this.up(real);
    for (const rt of this.app.sessions.values()) {
      const lane = rt.meta.lane;
      if (!lane) continue;
      const own = await realpath(lane.path).catch(() => null);
      if (!own || !within(own, real)) continue;
      const base = await realpath(lane.root).catch(() => null);
      if (!base) break;
      if (within(own, root) && (await there(path.join(root, CHECKS_FILE)))) return { root, home: root, key: path.join(base, path.relative(own, root)) };
      const from = await this.up(await realpath(lane.folder).catch(() => base));
      const home = within(base, from) ? from : base;
      const same = path.join(own, path.relative(base, home));
      return { root: (await there(same)) ? same : own, home, key: home };
    }
    return { root, home: root, key: root };
  }

  // ── the file ──

  private async read(home: string): Promise<Read> {
    const file = path.join(home, CHECKS_FILE);
    const none = (problem: string, stamp = problem): Read => ({ exists: true, checks: [], problems: [problem], stamp, locked: problem });
    if (!(await there(file))) return { exists: false, checks: [], problems: [], stamp: '' };
    let text: string;
    let got: Awaited<ReturnType<typeof openOwnFile>> | undefined;
    try {
      const st = await stat(home, { bigint: true });
      const root: FolderRoot = { real: home, dev: st.dev, ino: st.ino };
      got = await openOwnFile(file, root);
      if (!got || typeof got === 'string') return none(`${CHECKS_FILE} is a link or not a plain file, so it is not read.`);
      if (got.st.size > BigInt(FILE_BYTES)) return none(`${CHECKS_FILE} is over ${FILE_BYTES / 1000} KB, so it is not read.`, `${got.st.size}:${got.st.mtimeNs}`);
      // One byte more than allowed: a file that grew meanwhile is seen.
      const buf = Buffer.alloc(FILE_BYTES + 1);
      let len = 0;
      for (let n = 1; n && len < buf.length; len += n) n = (await got.fh.read(buf, len, buf.length - len, len)).bytesRead;
      if (len > FILE_BYTES) return none(`${CHECKS_FILE} is over ${FILE_BYTES / 1000} KB, so it is not read.`);
      text = buf.subarray(0, len).toString('utf8').replace(/^\ufeff/, '');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { exists: false, checks: [], problems: [], stamp: '' };
      return none(`${CHECKS_FILE} could not be read.`);
    } finally {
      if (got && typeof got !== 'string') await got.fh.close().catch(() => {});
    }
    const stamp = sha(text);
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return none(`${CHECKS_FILE} is not valid JSON.`, stamp);
    }
    const { checks, problems } = readChecks(raw);
    const list = !!raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : undefined;
    const sound = !!list && (list.version === undefined || list.version === CHECKS_VERSION) && (list.checks === undefined || Array.isArray(list.checks));
    return { exists: true, checks, problems, stamp, ...(sound ? { raw: list } : { locked: problems[0] ?? `${CHECKS_FILE} could not be read.` }) };
  }

  /** The folders asked about, by the folder whose file they read: who is told when it changes. */
  private readers = new Map<string, Set<string>>();
  private stamps = new Map<string, string>();

  private note(place: Place, stamp: string) {
    let roots = this.readers.get(place.home);
    if (!roots) this.readers.set(place.home, (roots = new Set()));
    roots.add(place.root);
    if (roots.size > 50) roots.delete(roots.values().next().value!);
    const known = this.stamps.get(place.home);
    this.stamps.delete(place.home);
    this.stamps.set(place.home, stamp);
    if (this.stamps.size > 300) {
      const oldest = this.stamps.keys().next().value!;
      this.stamps.delete(oldest);
      this.readers.delete(oldest);
    }
    // Changed by an agent, by git or by hand since it was last read.
    if (known !== undefined && known !== stamp) this.changed(place.home);
  }

  private changed(home: string) {
    for (const root of this.readers.get(home) ?? [home]) this.app.emit({ type: 'checks.updated', root });
  }

  private writes = new Map<string, Promise<unknown>>();

  /** One change of a folder's file after another: each reads the file as it is then. */
  private change<T>(home: string, run: () => Promise<T>): Promise<T> {
    const next = (this.writes.get(home) ?? Promise.resolve()).then(run, run);
    const settled = next.catch(() => {});
    this.writes.set(home, settled);
    void settled.then(() => {
      if (this.writes.get(home) === settled) this.writes.delete(home);
    });
    return next;
  }

  /** Writes the entries back into the file, everything else in it kept. */
  private async write(home: string, read: Read, entries: unknown[]) {
    const dir = path.dirname(path.join(home, CHECKS_FILE));
    await mkdir(dir, { recursive: true });
    // A link in the repository must not lead the write somewhere else.
    if (fold(await realpath(dir)) !== fold(dir)) throw new Error(`${path.basename(dir)} is a link to another folder, so nothing is written there.`);
    const text = `${JSON.stringify({ version: CHECKS_VERSION, ...read.raw, checks: entries }, null, 2)}\n`;
    if (Buffer.byteLength(text) > FILE_BYTES) throw new Error(`${CHECKS_FILE} would be over ${FILE_BYTES / 1000} KB.`);
    await writeDurable(path.join(home, CHECKS_FILE), text);
    this.stamps.set(home, sha(text));
  }

  // ── the person's own changes ──

  /**
   * A turn is judged by the checks as they stood when it began, so an agent cannot pass by weakening
   * the file. What the person changes here meanwhile holds at once all the same: these are their acts.
   */
  private own = new Map<string, Map<string, { seq: number; check: ProjectCheck | null }>>();
  private seq = 0;

  private mark(home: string, id: string, check: ProjectCheck | null) {
    let acts = this.own.get(home);
    if (!acts) this.own.set(home, (acts = new Map()));
    acts.delete(id);
    acts.set(id, { seq: ++this.seq, check });
    if (acts.size > 2 * CHECK_BOUNDS.checks) acts.delete(acts.keys().next().value!);
    if (this.own.size > 300) this.own.delete(this.own.keys().next().value!);
  }

  /** The checks that hold for a chat in `cwd` now (broken entries and the ones that are off left out). */
  async load(cwd: string): Promise<ChecksSnapshot> {
    const seq = this.seq;
    await this.allowances();
    const place = await this.locate(cwd);
    const read = await this.read(place.home);
    this.note(place, read.stamp);
    return { ...place, checks: read.checks.filter((c) => !c.off), stamp: read.stamp, seq };
  }

  /** A snapshot's checks as they hold now: the person's changes since are in, a command only while it is allowed. */
  now(s: ChecksSnapshot): ProjectCheck[] {
    return this.held(s).filter((c) => c.kind === 'ban' || this.isAllowed(s.key, c.run));
  }

  /** Whether there was no file when the snapshot was taken and there is one now. Two looks at the disk, asked as a turn ends. */
  appeared(s: ChecksSnapshot, cwd: string): boolean {
    return !s.stamp && [s.home, cwd].some((folder) => existsSync(path.join(folder, CHECKS_FILE)));
  }

  /** Whether the file says something else now than a snapshot does, the person's own changes aside. */
  differs(was: ChecksSnapshot, is: ChecksSnapshot): boolean {
    const said = (list: ProjectCheck[]) => JSON.stringify([...list].sort((a, b) => (a.id < b.id ? -1 : 1)));
    return was.stamp !== is.stamp && said(this.held(was)) !== said(this.held(is));
  }

  private held(s: ChecksSnapshot): ProjectCheck[] {
    const since = [...(this.own.get(s.home) ?? [])].filter(([, act]) => act.seq > s.seq);
    let checks = s.checks;
    if (since.length) {
      const acts = new Map(since);
      checks = checks.flatMap((c) => {
        const act = acts.get(c.id);
        if (!act) return [c];
        acts.delete(c.id);
        return act.check ? [act.check] : [];
      });
      for (const act of acts.values()) if (act.check) checks.push(act.check);
      checks = checks.filter((c) => !c.off);
    }
    return checks;
  }

  // ── allowed commands ──

  private get allowedFile() {
    return path.join(this.app.store.dir, 'checks-allowed.json');
  }

  /** Project → hash of a command → when it was allowed. */
  private allowed: Map<string, Map<string, number>> | undefined;
  private allowedRead: Promise<void> | undefined;
  private allowedWrite: Promise<unknown> = Promise.resolve();

  private allowances(): Promise<void> {
    return (this.allowedRead ??= (async () => {
      const roots = new Map<string, Map<string, number>>();
      try {
        const raw: unknown = JSON.parse(await readFile(this.allowedFile, 'utf8'));
        const list = (raw as { roots?: unknown } | null)?.roots;
        if (list && typeof list === 'object') {
          for (const [root, runs] of Object.entries(list)) {
            if (!runs || typeof runs !== 'object') continue;
            const known = new Map(Object.entries(runs).filter((e): e is [string, number] => /^[0-9a-f]{64}$/.test(e[0]) && typeof e[1] === 'number'));
            if (known.size) roots.set(root, known);
          }
        }
      } catch (err) {
        // Not there yet, or damaged: nothing is allowed, the person is asked again.
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') this.app.log('allowed checks could not be read', (err as Error).message);
      }
      this.allowed = roots;
    })());
  }

  private isAllowed(key: string, run: string): boolean {
    return !!this.allowed?.get(fold(key))?.has(sha(run));
  }

  private async setAllowed(key: string, run: string, allow: boolean) {
    await this.allowances();
    const all = this.allowed!;
    const root = fold(key);
    const runs = all.get(root) ?? new Map<string, number>();
    if (runs.has(sha(run)) === allow) return;
    if (allow) runs.set(sha(run), Date.now());
    else runs.delete(sha(run));
    if (runs.size > ALLOWED_RUNS) runs.delete(runs.keys().next().value!);
    all.delete(root);
    if (runs.size) all.set(root, runs);
    if (all.size > ALLOWED_ROOTS) all.delete(all.keys().next().value!);
    const next = this.allowedWrite.then(() => {
      const roots = Object.fromEntries([...all].map(([r, list]) => [r, Object.fromEntries(list)]));
      return writeDurable(this.allowedFile, `${JSON.stringify({ v: 1, roots }, null, 2)}\n`, { mode: 0o600 });
    });
    this.allowedWrite = next.catch(() => {});
    await next;
  }

  /** A command the person took out of the file needs a new yes when it comes back, unless another check still runs it. */
  private async drop(key: string, gone: unknown, rest: unknown[]) {
    const run = runOf(gone);
    if (run && !rest.some((e) => runOf(e) === run)) await this.setAllowed(key, run, false);
  }

  // ── what the window asks ──

  /** The commands each check of a project was shown with while they were not allowed: the file brought them. */
  private shown = new Map<string, Set<string>>();

  private state(place: Place, read: Read): ChecksState {
    const checks = read.checks.map((check) => (check.kind === 'command' ? { check, allowed: this.isAllowed(place.key, check.run) } : { check }));
    for (const { check, allowed } of checks as ChecksState['checks']) {
      if (check.kind !== 'command' || allowed) continue;
      const key = `${place.key}\n${check.id}`;
      const runs = this.shown.get(key) ?? new Set<string>();
      if (runs.size < 50) runs.add(check.run);
      this.shown.set(key, runs);
      if (this.shown.size > 2_000) this.shown.delete(this.shown.keys().next().value!);
    }
    return { root: place.root, exists: read.exists, checks, problems: read.problems };
  }

  async list(cwd: string): Promise<ChecksState> {
    await this.allowances();
    const place = await this.locate(cwd);
    const read = await this.read(place.home);
    this.note(place, read.stamp);
    return this.state(place, read);
  }

  /** Whether a check is sound, and (with `scan`) how many places break it today. A command is never run for it. */
  private async tryCheck(root: string, check: ProjectCheck, scan: boolean, signal?: AbortSignal): Promise<CheckTrial> {
    if (check.kind === 'command') return { ok: true };
    const slow = 'The pattern takes too long. Make it simpler.';
    const [result] = await runPatterns([{ ...check, files: [0, 1, 2] }], [[check.bad], check.good === undefined ? [] : [check.good], probes(check.bad)], signal, true);
    if (result.hung || result.skipped) return { ok: false, error: slow };
    const finds = (file: number, line = 0) => result.found.some(([f, n]) => f === file && n === line);
    if (!finds(0)) return { ok: false, error: 'The pattern does not find the line it must catch.' };
    if (finds(1)) return { ok: false, error: 'The pattern also finds the line it must let through.' };
    if (finds(2)) return { ok: false, error: 'The pattern finds every line, also an empty one.' };
    if (!scan) return { ok: true };
    const { paths, more } = await projectFiles(root, filesOf(check));
    const got = await scanFiles(check, root, paths, signal);
    if (got === 'hung') return { ok: false, error: slow };
    return { ok: true, existing: got.count, ...(more || got.more ? { more: true } : {}), ...(got.sample.length ? { sample: got.sample.map((h) => ({ check: check.id, ...h })) } : {}) };
  }

  async test(cwd: string, raw: unknown): Promise<CheckTrial> {
    const got = readCheck(raw);
    if ('problem' in got) return { ok: false, error: `The check ${got.problem}.` };
    return this.tryCheck((await this.locate(cwd)).root, got.check, true);
  }

  /**
   * Puts a check into the file: in the place of `replaces`, else at its end under an id of its own.
   * Its command is allowed only where the person gave it: a new check's, or one that differs from the
   * entry's it replaces. Another word or a switch on a check that came with the repository says
   * nothing about its command, which stays as it was, allowed or not.
   */
  private put(place: Place, check: ProjectCheck, replaces?: string): Promise<{ check: ProjectCheck }> {
    return this.change(place.home, async () => {
      const read = await this.read(place.home);
      if (read.locked) throw new Error(`${read.locked} Fix or remove the file first.`);
      const entries = [...((read.raw?.checks as unknown[] | undefined) ?? [])];
      const idOf = (e: unknown) => (e && typeof e === 'object' ? (e as { id?: unknown }).id : undefined);
      const at = replaces === undefined ? -1 : entries.findIndex((e) => idOf(e) === replaces);
      const taken = entries.filter((_, i) => i !== at).map(idOf).filter((id): id is string => typeof id === 'string');
      const saved: ProjectCheck = taken.includes(check.id) ? { ...check, id: checkId(check.say, taken) } : check;
      const old = at < 0 ? undefined : entries[at];
      if (at < 0) {
        if (entries.length >= CHECK_BOUNDS.checks) throw new Error(`A project has at most ${CHECK_BOUNDS.checks} checks. Remove one first.`);
        entries.push(saved);
      } else {
        // What another tool noted on the entry stays; the check's own fields are the new ones.
        const { id: _i, say: _s, off: _o, kind: _k, pattern: _p, ignoreCase: _c, files: _f, except: _e, bad: _b, good: _g, run: _r, ...rest } = entries[at] as Record<string, unknown>;
        entries[at] = { ...saved, ...rest };
      }
      await this.write(place.home, read, entries);
      if (at >= 0 && replaces !== undefined && replaces !== saved.id) this.mark(place.home, replaces, null);
      this.mark(place.home, saved.id, saved);
      await this.drop(place.key, old, entries);
      // Shown from the file and not allowed then: not the person's words, also when the file changed under their hand.
      const shown = `${place.key}\n${replaces}`;
      const kept = replaces !== undefined && (!old || runOf(old) === runOf(saved) || !!this.shown.get(shown)?.has(runOf(saved)));
      if (saved.kind === 'command' && !kept) {
        await this.setAllowed(place.key, saved.run, true);
        this.shown.delete(shown);
      }
      this.changed(place.home);
      return { check: saved };
    });
  }

  async save(cwd: string, raw: unknown, replaces?: string): Promise<{ ok: boolean; error?: string; state: ChecksState }> {
    const place = await this.locate(cwd);
    try {
      const got = readCheck(raw);
      if ('problem' in got) throw new Error(`The check ${got.problem}.`);
      // Switching one off must always work, also one whose pattern takes too long.
      if (!got.check.off) {
        const trial = await this.tryCheck(place.root, got.check, false);
        if (!trial.ok) throw new Error(trial.error);
      }
      await this.put(place, got.check, typeof replaces === 'string' ? replaces : undefined);
      return { ok: true, state: await this.list(cwd) };
    } catch (err) {
      return { ok: false, error: (err as Error).message, state: await this.list(cwd) };
    }
  }

  async remove(cwd: string, id: string): Promise<ChecksState> {
    const place = await this.locate(cwd);
    await this.change(place.home, async () => {
      const read = await this.read(place.home);
      if (read.locked) throw new Error(`${read.locked} Fix or remove the file first.`);
      const entries = (read.raw?.checks as unknown[] | undefined) ?? [];
      const at = entries.findIndex((e) => !!e && typeof e === 'object' && (e as { id?: unknown }).id === id);
      if (at < 0) return;
      const rest = entries.filter((_, i) => i !== at);
      await this.write(place.home, read, rest);
      this.mark(place.home, id, null);
      await this.drop(place.key, entries[at], rest);
      this.changed(place.home);
    });
    return this.list(cwd);
  }

  async allow(cwd: string, id: string, run: string, allow: boolean): Promise<ChecksState> {
    const place = await this.locate(cwd);
    const { checks } = await this.read(place.home);
    const check = checks.find((c) => c.id === id);
    // Taking it back always works; a yes is for the command the person was shown, and only that.
    if (allow && !(check?.kind === 'command' && check.run === run)) throw new Error('This command changed meanwhile. Look at it again.');
    if (typeof run !== 'string') throw new Error('No command was named.');
    await this.setAllowed(place.key, run, !!allow);
    this.changed(place.home);
    return this.list(cwd);
  }

  // ── what a turn wrote ──

  /** Which of these lines break which of these checks. A check that could not be tried is a sentence of its own. */
  async match(checks: readonly BanCheck[], files: readonly LinesOf[], signal?: AbortSignal): Promise<{ hits: CheckHit[]; problems: { id: string; text: string }[] }> {
    const pause = slices();
    const tasks = [];
    for (const check of checks) {
      const looksAt = filesOf(check);
      const list: number[] = [];
      for (let i = 0; i < files.length; i++) {
        if (files[i].lines.length && looksAt(files[i].path)) list.push(i);
        await pause();
      }
      tasks.push({ pattern: check.pattern, ignoreCase: check.ignoreCase, files: list });
    }
    if (!tasks.some((t) => t.files.length)) return { hits: [], problems: [] };
    const results = await runPatterns(tasks, files.map((f) => f.lines.map((l) => l.text)), signal);
    const hits: CheckHit[] = [];
    const problems: { id: string; text: string }[] = [];
    results.forEach((r, i) => {
      if (r.hung) problems.push({ id: checks[i].id, text: `The check "${checks[i].id}" takes too long, so it was not tried on this turn.` });
      else if (r.skipped) problems.push({ id: checks[i].id, text: `The check "${checks[i].id}" was not tried on this turn: others took too long.` });
      for (const [f, n] of r.found) {
        const at = files[f].lines[n];
        hits.push({ check: checks[i].id, path: files[f].path, line: at.line, text: hitText(at.text) });
      }
    });
    return { hits, problems };
  }

  // ── proposals ──

  /** Steps with a proposal, by chat: read from the chat once, then kept (a chat can have 100,000 items). */
  private proposed = new WeakMap<SessionRuntime, Set<string>>();

  private proposalsOf(rt: SessionRuntime): CheckProposal[] {
    let ids = this.proposed.get(rt);
    if (!ids) {
      ids = new Set();
      for (const it of rt.items) if (it.type === 'tool' && it.proposal) ids.add(it.id);
      this.proposed.set(rt, ids);
    }
    return [...ids].flatMap((id) => (rt.get(id) as ToolItem | undefined)?.proposal ?? []);
  }

  /** Proposals being tried right now: two calls in one breath count each other. */
  private trying = new WeakMap<SessionRuntime, ProjectCheck[]>();

  /** The agent's `propose_check`: tried, shown on its step, and answered at once. */
  async propose(rt: SessionRuntime, input: unknown, itemId: string | undefined, signal?: AbortSignal): Promise<{ ok: boolean; text: string }> {
    const no = (text: string) => ({ ok: false, text });
    if (this.app.store.state.settings.projectChecks === false) return no('Project checks are switched off.');
    const step = itemId ? rt.get(itemId) : undefined;
    if (step?.type !== 'tool') return no('Devpilot could not find this call in the conversation. Try once more.');
    const o = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
    const say = typeof o.say === 'string' ? o.say : '';
    const kind = o.kind ?? (o.run !== undefined && o.pattern === undefined ? 'command' : 'ban');
    const got = readCheck({ id: checkId(say), say: o.say, kind, pattern: o.pattern, ignoreCase: o.ignore_case ?? undefined, files: o.files, except: o.except, bad: o.bad, good: o.good, run: o.run });
    if ('problem' in got) return no(`Not proposed: the check ${got.problem}.`);
    let check = got.check;

    await this.allowances();
    const place = await this.locate(rt.meta.cwd);
    const read = await this.read(place.home);
    if (read.locked) return no(`Not proposed: ${read.locked} The person has to look at that file first.`);
    const known = read.checks.find((c) => sameCheck(c, check));
    if (known) {
      if (known.off) return no(`The project has this check ("${known.id}") and it is switched off. Leave it to the person.`);
      return no(`The project already has this check ("${known.id}").${known.kind === 'command' && !this.isAllowed(place.key, known.run) ? ' Its command runs once the person allows it in Settings.' : ''} Nothing to do.`);
    }
    const trying = this.trying.get(rt) ?? [];
    this.trying.set(rt, trying);
    const before = this.proposalsOf(rt);
    if (trying.some((c) => sameCheck(c, check)) || before.some((p) => p.state === 'waiting' && sameCheck(p.check, check))) return no('This check is already waiting for the person. Nothing to do.');
    if (before.some((p) => p.state === 'declined' && sameCheck(p.check, check))) return no('The person declined this check. Do not propose it again.');
    if (before.filter((p) => p.state === 'waiting').length + trying.length >= WAITING_MAX) return no(`${WAITING_MAX} proposed checks already wait for the person. Go on without this one.`);
    check = { ...check, id: checkId(say, read.checks.map((c) => c.id)) };

    trying.push(check);
    let trial: CheckTrial;
    try {
      trial = await this.tryCheck(place.root, check, true, signal);
    } finally {
      trying.splice(trying.indexOf(check), 1);
    }
    if (!trial.ok) return no(`Not proposed: ${trial.error} Change it and propose it again.`);
    // The turn was stopped, or its step cut by a rewind, while it was tried.
    if (signal?.aborted || rt.get(step.id)?.type !== 'tool') return no('Stopped.');
    rt.patch<ToolItem>(step.id, { proposal: { state: 'waiting', check, trial, root: place.root } });
    this.proposed.get(rt)!.add(step.id);
    const n = trial.existing ?? 0;
    const today = check.kind === 'command' ? '' : n ? ` ${trial.more ? 'At least ' : ''}${n} ${n === 1 ? 'place breaks' : 'places break'} it today; they were there before and are not yours to fix unless the person asks.` : ' Nothing breaks it today.';
    return { ok: true, text: `Shown to the person, who decides whether the project gets this check.${today} Do not wait for the answer and do not write ${CHECKS_FILE} yourself.` };
  }

  private deciding = new Map<string, Promise<{ ok: boolean; error?: string }>>();

  /** The person's answer to a proposal. Answered already: nothing happens. */
  decide(rt: SessionRuntime, itemId: string, accept: boolean, edited?: unknown): Promise<{ ok: boolean; error?: string }> {
    const key = `${rt.id}:${itemId}`;
    const under = this.deciding.get(key);
    if (under) return under;
    const run = this.decideNow(rt, itemId, accept, edited)
      .catch((err) => ({ ok: false, error: (err as Error).message }))
      .finally(() => this.deciding.delete(key));
    this.deciding.set(key, run);
    return run;
  }

  private async decideNow(rt: SessionRuntime, itemId: string, accept: boolean, edited?: unknown): Promise<{ ok: boolean; error?: string }> {
    const item = rt.get(itemId);
    const proposal = item?.type === 'tool' ? item.proposal : undefined;
    if (!proposal) return { ok: false, error: 'This proposal is not in the chat any more.' };
    if (proposal.state !== 'waiting') return { ok: true };
    const answer = (p: Partial<CheckProposal>) => rt.patch<ToolItem>(itemId, { proposal: { ...proposal, ...p, decidedAt: Date.now() } });
    if (!accept) {
      answer({ state: 'declined' });
      return { ok: true };
    }
    // Read again also when nothing was edited: the step is saved with the chat, and this writes a file.
    const got = readCheck(edited === undefined || edited === null ? proposal.check : edited);
    if ('problem' in got) return { ok: false, error: `The check ${got.problem}.` };
    const place = await this.locate(rt.meta.cwd);
    let { check } = got;
    let { trial } = proposal;
    if (!sameCheck(check, proposal.check) || JSON.stringify(check) !== JSON.stringify(proposal.check)) {
      trial = await this.tryCheck(place.root, check, true);
      if (!trial.ok) return { ok: false, error: trial.error };
    }
    const held = (await this.read(place.home)).checks.find((c) => !c.off && sameCheck(c, check));
    if (held) {
      check = held;
      if (held.kind === 'command') await this.setAllowed(place.key, held.run, true);
    } else check = (await this.put(place, check)).check;
    // The step may have gone (a rewind) while the file was written: the check holds all the same.
    if (rt.get(itemId)) answer({ state: 'added', check, trial });
    return { ok: true };
  }
}

/** The project's text files a check looks at, from its root: git's list where it is a repository, else a bounded walk. */
export async function projectFiles(root: string, wants: (rel: string) => boolean): Promise<{ paths: string[]; more: boolean }> {
  const deadline = performance.now() + SCAN.softMs;
  const pause = slices();
  const paths: string[] = [];
  let more = false;
  if (checkoutTop(root)) {
    const r = await runGit(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { timeoutMs: SCAN.softMs, maxBytes: 8_000_000 });
    if (r.code === 0 || (r.truncated && r.stdout)) {
      const all = r.stdout.split('\0');
      // Cut in the middle of a name.
      if (r.truncated) all.pop();
      more = r.truncated;
      for (const rel of new Set(all)) {
        if (!rel || !wants(rel)) continue;
        if (paths.length >= SCAN.files || performance.now() > deadline) return { paths, more: true };
        paths.push(rel);
        await pause();
      }
      return { paths, more };
    }
  }
  const dirs = [''];
  for (let seen = 0; dirs.length; ) {
    const dir = dirs.shift()!;
    const entries = await readdir(path.join(root, dir), { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      if (++seen > 5 * SCAN.files || paths.length >= SCAN.files || performance.now() > deadline) return { paths, more: true };
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SKIPPED.has(e.name)) dirs.push(rel);
      } else if (e.isFile() && wants(posix(rel))) paths.push(posix(rel));
      await pause();
    }
  }
  return { paths, more };
}

const services = new WeakMap<App, ProjectChecks>();

export function projectChecksOf(app: App): ProjectChecks {
  let s = services.get(app);
  if (!s) services.set(app, (s = new ProjectChecks(app)));
  return s;
}

export function registerProjectChecks(app: App, opts: { userHome?: string } = {}) {
  if (!services.has(app)) services.set(app, new ProjectChecks(app, opts));
  const checks = () => projectChecksOf(app);
  app.register('checks.list', ({ cwd }) => checks().list(cwd));
  app.register('checks.test', ({ cwd, check }) => checks().test(cwd, check));
  app.register('checks.save', ({ cwd, check, replaces }) => checks().save(cwd, check, replaces));
  app.register('checks.remove', ({ cwd, id }) => checks().remove(cwd, String(id ?? '')));
  app.register('checks.allow', ({ cwd, id, run, allow }) => checks().allow(cwd, String(id ?? ''), run, allow === true));
  app.register('checks.decide', ({ sessionId, itemId, accept, check }) => checks().decide(app.runtime(sessionId), String(itemId ?? ''), accept === true, check));
  app.handleOwnTool('propose_check', (rt, input, itemId, signal) => checks().propose(rt, input, itemId, signal));
}
