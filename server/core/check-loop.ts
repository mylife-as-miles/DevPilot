import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  asUntilCheck,
  boundHits,
  CHECK_ROUNDS,
  CHECKS_FILE,
  filesOf,
  reportText,
  type BanCheck,
  type CheckHit,
  type ChecksReport,
  type CommandCheck,
} from '../../shared/project-checks';
import { changedAt, proven } from '../../shared/proof';
import type { NoticeItem, TimelineItem, ToolItem, UntilEnd, UntilMark } from '../../shared/protocol';
import { syntheticOf } from '../../shared/synthetic';
import { slices, type ChecksSnapshot, type LinesOf, type ProjectChecks } from '../services/project-checks';
import { DeadlineExceeded, withDeadline } from '../util/deadline';
import { within } from './contain';
import type { SessionRuntime } from './runtime';
import { digest, failureMessage, type CheckOutcome, type CheckRunner } from './until';

/**
 * Runs the project's checks (`shared/project-checks.ts`) over what an agent wrote, after each of its
 * turns, and sends what they find back to it, at most `CHECK_ROUNDS` times in a row: a look that finds
 * nothing, or a message of the person's, starts the count again (an agent that works through a night
 * without one is checked to its end).
 *
 * What counts is what the agent wrote since the last look that came to an end: the steps that edit
 * or write files, its sub-agents' too. A ban finds a line only when one of these steps added it and
 * it still stands in the file. A line that was only moved or indented anew was there before: the
 * same line taken out by these steps, of this file or of another the check looks at, is set against it.
 *
 * The checks are the ones that stood when the first of these turns began, so an agent cannot pass by
 * weakening the file; what the person changes in Devpilot meanwhile holds at once. A project that had
 * no such file then and has one now (a branch checked out, a project just set up) goes by it. Until a look ends
 * clean or gives up, the next one covers the same steps again, so doing nothing is no way out either.
 *
 * Known limits: what a shell command writes (sed, a formatter) is no step that says what it wrote, so
 * a ban does not see it; the command checks run after it whatever files they are for. A script whose
 * words do not say that it writes is not known to have written. What was not looked at when Devpilot
 * closed is not looked at after a restart.
 */

export interface CheckLoopHost {
  /** The kind of chat this is for at all (not the Customize chat, a sub-agent or a read-only one). */
  enabled(rt: SessionRuntime): boolean;
  /** The checks are switched on (`AppSettings.projectChecks`). Off, the file is not read at all. */
  checksOn(rt: SessionRuntime): boolean;
  /** Turns that show no proof are sent back once (`AppSettings.proofAlways`, and the agent has the tool). */
  proofAlways(rt: SessionRuntime): boolean;
  /** A turn runs, or a message, a move or a switch is on its way: nothing may be sent. */
  busy(rt: SessionRuntime): boolean;
  /** What the app does between turns before anything goes out (moving off an account at its cap). */
  settle(rt: SessionRuntime): Promise<void>;
  /** Why the chat's account may not go on (at its cap, nowhere to move); undefined when it may. */
  capped(rt: SessionRuntime): Promise<string | undefined>;
  checks(): ProjectChecks;
  /** A step with its whole diff (a settled one may be held cut). */
  whole(rt: SessionRuntime, item: ToolItem): ToolItem;
  /** Runs an allowed command check (`runCheck` of `until.ts`). */
  run: CheckRunner;
  /** Sends what was found to the agent, as a user item with this mark. */
  send(rt: SessionRuntime, text: string, mark: UntilMark, wanted: () => boolean): Promise<void>;
  /** The turn's end goes on from here: nothing was found, or nothing more is sent. */
  next(rt: SessionRuntime): void;
  /** Only report commands that the project check runner was already authorized to run. */
  evidence?(rt: SessionRuntime, commands: number, checks: 'passed' | 'failed' | 'unverified', changes: readonly string[]): void;
  /** The person's Stop ended a look: the chat rests as after any Stop, and nothing Devpilot decides by itself follows. */
  stopped(rt: SessionRuntime): void;
  log(...args: unknown[]): void;
}

/** Every wait of a look has an end. Tests shorten them. */
export const LOOK = {
  /** One command check. */
  commandMs: 3 * 60_000,
  /** How long a command may take to die after that. */
  graceMs: 15_000,
  readMs: 20_000,
  /** A move to another account, compacting first. */
  settleMs: 10 * 60_000,
  cappedMs: 30_000,
  sendMs: 2 * 60_000,
  /** A round that was sent and began no turn (it waits in the queue): the chat is not being checked any more. */
  startMs: 20_000,
};

/** One file as it is read for a look, and all of them. */
const FILE_BYTES = 1_000_000;
const READ_BYTES = 32_000_000;
/** What the outputs of failed commands may take on the message together. */
const OUTPUT_CHARS = 20_000;
/** How far back "Send again" looks for the person's message when this run of Devpilot knows no earlier look. */
const BACK_MAX = 20_000;

/** Where a look starts: after this item ('' from the chat's start), with the steps before it that had not ended. */
interface From {
  after: string;
  open: Set<string>;
  /** The checks as they stood then. */
  snap?: ChecksSnapshot;
}

interface Look {
  abort: AbortController;
  /** The last item of what is looked at. */
  end: string;
  /** The round is on its way: a turn that begins now is its own. */
  sending?: boolean;
  started?: boolean;
}

interface Chat extends Partial<From> {
  open: Set<string>;
  loading?: Promise<void>;
  /** Rounds sent since the last look that found nothing, or the person's last own message. */
  sent: number;
  /** The one round that asks for proof went out. */
  asked: boolean;
  /** A round is out and its answer not looked at, or the person asked: a look is due whatever was written. */
  due: boolean;
  /** Looked at since the last turn began: asked again, there is nothing to do. */
  over: boolean;
  look?: Look;
  /** What the last look covered, for "Send again"; one that gave up stays until it is asked for or gives up anew. */
  last?: From & { gaveUp: boolean };
  /** What the person was told once in this chat. */
  said: Set<string>;
}

interface Span {
  /** All edit, write and shell step IDs that could have triggered commands in this batch. */
  changes: string[];
  steps: ToolItem[];
  /** Steps still running (a sub-agent in the background): for the next look. */
  open: Set<string>;
  end: string;
  personal: boolean;
  /** When the agent last showed something Devpilot recorded: a claim with nothing under it, or a drawing, is no proof. */
  proofAt?: number;
  /** A command that by its words changes files ran: which ones, no step says. */
  shell: boolean;
  /** The checks file was written, or a command names its folder. */
  touched: boolean;
}

class Stopped extends Error {}

const writes = (it: ToolItem) => it.kind === 'edit' || it.kind === 'write';
const runs = (it: ToolItem) => it.status === 'pending' || it.status === 'running' || it.status === 'awaiting';
const posix = (p: string) => p.replace(/\\/g, '/');
/** When the last of the steps that wrote files ended. */
const lastEdit = (span: Span) => span.steps.reduce((at, it) => Math.max(at, it.endedAt ?? it.ts), 0);
/** Whether the work was shown: a proof from before the last edit says nothing about it. */
const shown = (span: Span) => span.proofAt !== undefined && span.proofAt >= lastEdit(span);
const isChecksFile = (p: string | undefined) => !!p && (posix(p) === CHECKS_FILE || posix(p).endsWith(`/${CHECKS_FILE}`));
const pathsOf = (it: ToolItem) => [...(it.result?.diff?.map((d) => d.path) ?? []), ...(it.detail?.path ? [it.detail.path] : [])];
const touches = (it: ToolItem) => (writes(it) ? pathsOf(it).some(isChecksFile) : it.kind === 'bash' && !!it.detail?.command && it.detail.command.includes(path.posix.dirname(CHECKS_FILE)));

/** The same line wherever it stands: its text without the space around it. */
const keyOf = (line: string) => line.trim();

/** What the steps did to one file. */
interface Written {
  abs: string;
  /** Made by them: every line in it is theirs, also one a formatter wrote anew since. */
  whole: boolean;
  /** Made by a step that does not say its lines: what is taken out of it later was theirs too. */
  unsaid?: boolean;
  /** How often each line was written, and where. */
  added: Map<string, { n: number; near: number[] }>;
  removed: string[];
}

export class CheckLoop {
  private chats = new Map<string, Chat>();
  private disposed = false;

  constructor(private host: CheckLoopHost) {}

  private chat(rt: SessionRuntime): Chat {
    let c = this.chats.get(rt.id);
    if (!c) this.chats.set(rt.id, (c = { open: new Set(), sent: 0, asked: false, due: false, over: false, said: new Set() }));
    return c;
  }

  private on(rt: SessionRuntime) {
    const kind = !this.disposed && this.host.enabled(rt);
    return { checks: kind && this.host.checksOn(rt), proof: kind && this.host.proofAlways(rt) };
  }

  /** A turn started (whoever began it): a look in flight is stale, and what it had to look at waits for this turn's end. */
  turnStarted(rt: SessionRuntime) {
    const c = this.chat(rt);
    c.over = false;
    const { look } = c;
    if (look) {
      // Let go of first: this turn may end before the round's own send says it went out.
      c.look = undefined;
      if (look.sending) look.started = true;
      else look.abort.abort();
    }
    const on = this.on(rt);
    if (!on.checks && !on.proof) return this.skip(rt, c);
    // The first turn seen, or the place was cut by a rewind: from here.
    if (c.after === undefined || (c.after && !rt.get(c.after))) this.skip(rt, c);
    if (!on.checks) c.snap = undefined;
    // What is still to be looked at keeps the checks it was written under.
    else if (!(c.snap || c.loading) || !(c.due || this.span(rt, c).steps.length)) void this.take(rt, c);
  }

  /** Nothing before this counts any more. */
  private skip(rt: SessionRuntime, c: Chat) {
    c.after = endOf(rt);
    c.open = new Set();
    c.snap = undefined;
    c.due = false;
  }

  /** Reads the checks as they stand now, at the head of a turn. */
  private take(rt: SessionRuntime, c: Chat): Promise<void> {
    c.snap = undefined;
    const loading: Promise<void> = this.host
      .checks()
      .load(rt.meta.cwd)
      .then(
        (snap) => {
          if (c.loading === loading) c.snap = snap;
        },
        (err) => this.host.log('project checks could not be read', (err as Error).message),
      )
      .finally(() => {
        if (c.loading === loading) c.loading = undefined;
      });
    c.loading = loading;
    return loading;
  }

  /** The steps to look at. Walks back from the end to where the last look ended, never over the whole chat. */
  private span(rt: SessionRuntime, from: Pick<Chat, 'after' | 'open'>): Span {
    const out: Span = { changes: [], steps: [], open: new Set(), end: endOf(rt), personal: false, shell: false, touched: false };
    const take = (it: ToolItem) => {
      if (it.kind === 'proof' && it.proof?.claims.some(proven)) out.proofAt = Math.max(out.proofAt ?? 0, it.proof.at);
      if (it.kind !== 'bash' && !writes(it)) return;
      if (it.kind === 'bash') {
        if (it.status !== 'done' && it.status !== 'error') return;
        out.touched ||= touches(it);
        if (changedAt(it) !== undefined) {
          out.changes.push(it.id);
          out.shell = true;
        }
        return;
      }
      if (runs(it)) out.open.add(it.id);
      else if (it.status === 'done') {
        out.changes.push(it.id);
        out.steps.push(it);
        out.touched ||= touches(it);
      }
    };
    let round = false;
    for (let i = rt.items.length - 1; i >= 0; i--) {
      const it = rt.items[i];
      if (it.id === from.after) break;
      if (it.type === 'tool') take(it);
      else if (it.type === 'user' && !it.parentId) {
        if (it.until?.project) round = true;
        else if (it.until) continue;
        else if (!round && !out.personal && it.state !== 'queued' && !syntheticOf(it)) out.personal = true;
      }
    }
    for (const id of from.open) {
      const it = rt.get(id);
      if (it?.type === 'tool') take(it);
    }
    out.steps.reverse();
    return out;
  }

  /** What there is to look at now, if anything. No side effects: `owes` and `turnEnded` share it. */
  private dueNow(rt: SessionRuntime, c: Chat | undefined): Span | undefined {
    const on = this.on(rt);
    if ((!on.checks && !on.proof) || !c || c.over || c.after === undefined || (c.after && !rt.get(c.after))) return undefined;
    const span = this.span(rt, c);
    if (c.due) return span;
    if (on.checks && span.touched) return span;
    if (!span.steps.length && !span.shell) return undefined;
    if (on.proof && span.steps.length && !shown(span)) return span;
    if (!on.checks) return undefined;
    // Not read yet (a very short turn): the look finds out.
    if (c.loading) return span;
    if (!c.snap) return undefined;
    const checks = this.host.checks();
    // Of what the shell wrote nobody knows the lines: only a command can look at it.
    return checks.now(c.snap).some((k) => span.steps.length > 0 || k.kind === 'command') || checks.appeared(c.snap, rt.meta.cwd) ? span : undefined;
  }

  /**
   * Whether the chat should say that its checks run once this turn has ended. Asked while the turn is
   * still ending: it changes nothing. A look that may turn out to have nothing to do says nothing yet.
   */
  owes(rt: SessionRuntime): boolean {
    const c = this.chats.get(rt.id);
    if (c?.look) return true;
    const span = this.dueNow(rt, c);
    return !!span && !this.unread(rt, c!, span);
  }

  /** The look is only to find out: a very short turn ended before the checks were read, and there may be none. */
  private unread(rt: SessionRuntime, c: Chat, span: Span): boolean {
    return !!c.loading && !c.due && !span.touched && !(this.on(rt).proof && span.steps.length && !shown(span));
  }

  /**
   * A turn ended normally and nothing waits in the queue. True when there is something to look at:
   * the look runs, and `host.next` follows it unless it sent something. False: nothing changed files,
   * nothing to do, the caller goes on by itself. Asked again for the same turn it answers false.
   */
  turnEnded(rt: SessionRuntime): boolean {
    const c = this.chats.get(rt.id);
    if (!c) return false;
    if (c.look) return true;
    const span = this.dueNow(rt, c);
    if (!span) {
      // A turn that wrote nothing is over; one asked about twice keeps what it owes.
      if (!c.over) this.skipTo(rt, c);
      return false;
    }
    this.start(rt, c, span);
    return true;
  }

  /** The turn had nothing to look at: the next look starts after it (with the steps that still run). */
  private skipTo(rt: SessionRuntime, c: Chat) {
    if (c.after === undefined || (c.after && !rt.get(c.after))) return this.skip(rt, c);
    const { open, end, personal } = this.span(rt, c);
    if (personal) Object.assign(c, { sent: 0, asked: false });
    c.after = end;
    c.open = open;
  }

  looking(rt: SessionRuntime): boolean {
    return !!this.chats.get(rt.id)?.look;
  }

  /**
   * The person's own Stop. A look ends, a running command with it, also one whose round is on its way
   * (the app drops that message); a round that is being answered ends the rounds, and what it was sent
   * for is not sent again by itself ("Send again" does). What the stopped turn wrote is looked at
   * after the next one. True: a look ended here, and `host.stopped` follows.
   */
  stop(rt: SessionRuntime): boolean {
    const c = this.chats.get(rt.id);
    if (!c) return false;
    if (c.due && c.after !== undefined && !(c.after && !rt.get(c.after))) {
      let i = rt.items.length - 1;
      const sent = (it: TimelineItem) => it.type === 'user' && !!it.until?.project;
      while (i >= 0 && rt.items[i].id !== c.after && !sent(rt.items[i])) i--;
      c.last = { after: c.after, open: c.open, snap: c.snap, gaveUp: true };
      c.after = i >= 0 && sent(rt.items[i]) ? rt.items[i].id : endOf(rt);
      c.open = new Set();
    }
    c.due = false;
    const ended = this.drop(rt, c);
    // After the Stop has run its course.
    if (ended) setTimeout(() => !this.disposed && this.chats.get(rt.id) === c && !c.look && this.host.stopped(rt), 0);
    return ended;
  }

  /**
   * The end of the chat was taken away (a rewind): a look at what is gone ends at once, with its command
   * and a round of it that is on its way. `round`: one that waited in the queue was taken out.
   */
  pruned(rt: SessionRuntime, round = false) {
    const c = this.chats.get(rt.id);
    if (!c) return;
    const gone = !!c.look?.end && !rt.get(c.look.end);
    if (gone) this.drop(rt, c);
    // Nobody answers it any more: what the next turn writes has its own rounds.
    if (gone || round) Object.assign(c, { due: false, sent: 0, asked: false });
  }

  /** Lets go of a look in flight; whoever ends it says what follows. */
  private drop(rt: SessionRuntime, c: Chat): boolean {
    const { look } = c;
    c.look = undefined;
    look?.abort.abort();
    if (rt.meta.checking) rt.update({ checking: undefined });
    return !!look;
  }

  /** `checks.run`: the person asks for another go at the chat's last turn, its rounds counted anew. */
  async again(rt: SessionRuntime): Promise<{ ok: boolean; error?: string }> {
    const on = this.on(rt);
    if (!on.checks && !on.proof) return { ok: false, error: 'Project checks are switched off here.' };
    const c = this.chat(rt);
    if (c.look) return { ok: false, error: 'The checks are running.' };
    if (this.host.busy(rt)) return { ok: false, error: 'The chat is working. Try again when it is done.' };
    const known = c.last && (!c.last.after || rt.get(c.last.after)) ? c.last : undefined;
    const from: From = known ? { after: known.after, open: new Set([...known.open, ...c.open]), snap: known.snap } : { after: beforeLastMessage(rt), open: c.open };
    const span = this.span(rt, from);
    if (!span.steps.length && !span.shell) return { ok: false, error: 'Nothing the agent wrote is left to check.' };
    Object.assign(c, from, { sent: 0, asked: false, due: true });
    // Their file as it is now, unless the agent changed it: then as it stood before that.
    if (on.checks && !(span.touched && from.snap)) void this.take(rt, c);
    this.start(rt, c, { ...span, personal: false });
    return { ok: true };
  }

  closed(rt: SessionRuntime) {
    const c = this.chats.get(rt.id);
    if (!c) return;
    this.chats.delete(rt.id);
    this.drop(rt, c);
  }

  dispose() {
    this.disposed = true;
    for (const c of this.chats.values()) {
      const { look } = c;
      c.look = undefined;
      look?.abort.abort();
    }
    this.chats.clear();
  }

  // ── a look ──

  private start(rt: SessionRuntime, c: Chat, span: Span) {
    const look: Look = { abort: new AbortController(), end: span.end };
    c.look = look;
    c.over = true;
    if (!rt.meta.checking && !this.unread(rt, c, span)) rt.update({ checking: Date.now() });
    void this.run(rt, c, look, span)
      .catch((err) => {
        // What was not looked at stays owed: the next turn's end looks again.
        if (!(err instanceof Stopped)) this.host.log('project checks:', (err as Error).message);
        return false;
      })
      .then((sent) => {
        // Ended from outside (a turn began, the person's Stop, a close): they went on from there.
        if (c.look !== look) return;
        c.look = undefined;
        if (!sent) {
          rt.update({ checking: undefined });
          this.host.next(rt);
        } else if (!look.started) {
          // The round's own turn clears it as it begins. One that waits somewhere first is no look.
          setTimeout(() => {
            if (!look.started && !c.look && !rt.turnActive && rt.meta.checking && this.chats.get(rt.id) === c) rt.update({ checking: undefined });
          }, LOOK.startMs).unref?.();
        }
      });
  }

  /** One look from start to end. True: a round was sent. */
  private async run(rt: SessionRuntime, c: Chat, look: Look, span: Span): Promise<boolean> {
    const { signal } = look.abort;
    const live = () => {
      // Also when a rewind took away what is being looked at.
      if (signal.aborted || c.look !== look || (span.end && !rt.get(span.end))) throw new Stopped();
    };
    const began = Date.now();
    const on = this.on(rt);
    if (span.personal) Object.assign(c, { sent: 0, asked: false });

    if (on.checks && !c.snap) await withDeadline(c.loading ?? this.take(rt, c), LOOK.readMs, 'Reading the checks');
    live();
    const service = this.host.checks();
    const was = c.snap;
    if (on.checks && was && service.appeared(was, rt.meta.cwd)) c.snap = await withDeadline(service.load(rt.meta.cwd), LOOK.readMs, 'Reading the checks');
    live();
    const { snap } = c;
    if (!rt.meta.checking && on.checks && snap && service.now(snap).some((k) => span.steps.length > 0 || k.kind === 'command')) rt.update({ checking: began });
    const problems: string[] = [];
    const says = new Map<string, string>();

    // What the steps wrote, and which files they touched.
    const written = await this.written(rt, span.steps, signal);
    live();
    const hits: CheckHit[] = [];
    const failed: NonNullable<ChecksReport['commands']> = [];
    let edited = false;
    let commands = 0;
    let incomplete = false;
    if (on.checks && snap) {
      const now = service.now(snap);
      const bans = now.filter((k): k is BanCheck => k.kind === 'ban');
      const { files, changed } = await this.standing(written, snap.root, bans, signal);
      const lines = files.map((f) => f.lines).filter((f) => f.lines.length);
      if (lines.length) {
        const got = await service.match(bans, lines, signal);
        problems.push(...got.problems.map((p) => p.text));
        hits.push(...newHits(got.hits, files, bans));
      }
      live();
      const applies = (k: CommandCheck) => span.shell || changed.some(filesOf(k));
      const allowed = (k: CommandCheck) => service.now(snap).some(n => n.kind === 'command' && n.id === k.id && n.run === k.run);
      for (const k of now) {
        if (k.kind !== 'command' || !applies(k)) continue;
        // Taken back while another command ran.
        if (!allowed(k)) {
          incomplete = true;
          continue;
        }
        const o = await this.command(k, snap.root, signal);
        live();
        if (!o.missing) commands++;
        if (o.aborted) incomplete = true;
        if (o.missing) problems.push(`The check "${k.id}" could not run its command: ${k.run}`);
        else if (o.code !== 0 || o.timedOut) failed.push(result(k, o));
      }
      if (span.touched) {
        const is = await withDeadline(service.load(rt.meta.cwd), LOOK.readMs, 'Reading the checks');
        edited = service.differs(was ?? snap, is);
      }
      // A withheld or revoked check is not a successful check, even if another command passed.
      if (commands && snap.checks.some(k => k.kind === 'command' && applies(k) && !allowed(k))) incomplete = true;
      for (const k of now) says.set(k.id, k.say);
    }
    live();

    const found = hits.length > 0 || failed.length > 0;
    const noProof = !found && on.proof && !shown(span) && (await this.wrote(rt, written, snap?.root));
    live();
    this.host.evidence?.(rt, commands, found ? 'failed' :
      !commands || span.open.size || incomplete || edited || problems.length || noProof ? 'unverified' : 'passed', span.changes);
    const shorter = Math.max(400, Math.floor(OUTPUT_CHARS / Math.max(1, failed.length)));
    const untold = problems.filter((p) => !c.said.has(p));
    const round = () => c.sent + (c.asked ? 1 : 0);
    const report = (): ChecksReport => ({
      round: round(),
      // The round that asks for proof comes on top, and is the last one unless something breaks in it.
      rounds: noProof ? round() : CHECK_ROUNDS + (c.asked ? 1 : 0),
      ...boundHits(hits),
      says: Object.fromEntries([...new Set([...hits.map((h) => h.check), ...failed.map((f) => f.id)])].map((id) => [id, says.get(id) ?? id])),
      ...(failed.length ? { commands: failed.map((f) => (f.output && f.output.length > shorter ? { ...f, output: `${f.output.slice(0, shorter - 1)}…` } : f)) } : {}),
      ...(noProof ? { noProof } : {}),
      ...(edited ? { edited } : {}),
      ...(untold.length ? { problems: untold } : {}),
    });
    const close = (end?: Extract<UntilEnd, 'passed' | 'rounds' | 'cap' | 'stopped'>, reason?: string) => {
      const project = report();
      if (end === 'passed' && (!on.checks || (c.asked && !c.sent))) project.proof = true;
      for (const p of untold) c.said.add(p);
      rt.add<NoticeItem>({
        type: 'notice',
        variant: 'info',
        text: reportText(project, end, reason),
        until: { ...(end ? { end, check: asUntilCheck(project, Date.now() - began) } : {}), project },
      });
      this.covered(c, span, end !== 'passed' && end !== undefined);
      return false;
    };

    if (!found && !noProof) {
      if (c.due) close('passed');
      else if (edited || untold.length) close();
      else this.covered(c, span, false);
      // Clean: what is found from here on has its own rounds.
      Object.assign(c, { sent: 0, asked: false });
      return false;
    }
    if (found ? c.sent >= CHECK_ROUNDS : c.asked) return close('rounds');

    // Right before it goes out: the chat may have moved on, or its account reached the person's cap.
    await withDeadline(this.host.settle(rt), LOOK.settleMs, 'The move before a round').catch((err) => this.host.log('project checks:', (err as Error).message));
    live();
    if (this.host.busy(rt)) return false;
    const capped = await withDeadline(this.host.capped(rt), LOOK.cappedMs, 'Reading the limits').catch(() => undefined);
    live();
    if (capped) return close('cap', capped);
    if (this.host.busy(rt)) return false;

    if (found) c.sent++;
    else c.asked = true;
    const wasDue = c.due;
    c.due = true;
    look.sending = true;
    const project = report();
    const check = asUntilCheck(project, Date.now() - began);
    const sending = this.host.send(rt, failureMessage(check), { check, project }, () => !look.abort.signal.aborted);
    try {
      await withDeadline(sending, LOOK.sendMs, 'Sending what the checks found');
    } catch (err) {
      this.host.log('project checks: could not send what they found', (err as Error).message);
      // Its turn began all the same, or it is still on its way: nothing is said twice.
      if (look.started || (err instanceof DeadlineExceeded && err.work === sending)) return true;
      if (c.look !== look) throw new Stopped();
      if (found) c.sent--;
      else c.asked = false;
      c.due = wasDue;
      return close('stopped');
    }
    for (const p of untold) c.said.add(p);
    return true;
  }

  /** The look came to its end: the next one starts after what it covered. */
  private covered(c: Chat, span: Span, gaveUp: boolean) {
    if (gaveUp || c.due || !c.last?.gaveUp) c.last = { after: c.after ?? '', open: c.open, snap: c.snap, gaveUp };
    c.after = span.end;
    c.open = span.open;
    c.due = false;
  }

  /** What the steps did, file by file, in the order they did it. */
  private async written(rt: SessionRuntime, steps: ToolItem[], signal: AbortSignal): Promise<Map<string, Written>> {
    const files = new Map<string, Written>();
    const pause = slices();
    const at = (p: string) => {
      const abs = path.resolve(rt.meta.cwd, p);
      let w = files.get(abs);
      if (!w) files.set(abs, (w = { abs, whole: false, added: new Map(), removed: [] }));
      return w;
    };
    const add = (w: Written, line: string, n: number) => {
      const key = keyOf(line);
      if (!key) return;
      const known = w.added.get(key);
      if (!known) w.added.set(key, { n: 1, near: [n] });
      else {
        known.n++;
        if (known.near.length < 50) known.near.push(n);
      }
    };
    for (const step of steps) {
      if (signal.aborted) throw new Stopped();
      const it = this.host.whole(rt, step);
      const diffs = it.result?.diff ?? [];
      for (const d of diffs) {
        if (!d.path) continue;
        const w = at(d.path);
        if (d.status === 'added') {
          w.whole = true;
          w.unsaid = !d.hunks?.some((h) => h.lines.length);
        }
        for (const h of d.hunks ?? []) {
          let line = h.newStart;
          for (const l of h.lines) {
            if (l[0] === '+') add(w, l.slice(1), line++);
            else if (l[0] === '-') w.removed.push(l.slice(1).replace(/\r$/, ''));
            else if (l[0] !== '\\') line++;
          }
        }
      }
      const d = it.detail ?? {};
      if (!diffs.length && d.path) {
        const w = at(d.path);
        if (typeof d.content === 'string') d.content.split('\n').forEach((l, i) => add(w, l, i + 1));
        if (typeof d.newText === 'string') d.newText.split('\n').forEach((l) => add(w, l, d.range?.[0] ?? 0));
        if (typeof d.oldText === 'string') w.removed.push(...d.oldText.split('\n'));
      }
      await pause();
    }
    return files;
  }

  /** Whether a file of the project was written at all, the checks' own aside (a note in a temporary folder needs no proof). */
  private async wrote(rt: SessionRuntime, written: Map<string, Written>, known?: string): Promise<boolean> {
    const root = known ?? (await withDeadline(this.host.checks().rootOf(rt.meta.cwd), LOOK.readMs, 'Finding the project'));
    for (const w of written.values()) if (!isChecksFile(w.abs) && within(root, await realOf(w.abs))) return true;
    return false;
  }

  /**
   * The files as they are now: which of the written lines still stand (a line's number is below zero
   * for one that was taken out), and every changed path from the root.
   */
  private async standing(written: Map<string, Written>, root: string, bans: BanCheck[], signal: AbortSignal) {
    const looks = bans.map(filesOf);
    const files: Looked[] = [];
    const changed: string[] = [];
    const pause = slices();
    // What was written anywhere: a line taken out of one file and written in another was moved.
    const all = [...written.values()];
    const whole = all.some((w) => w.whole);
    const added = new Set(all.flatMap((w) => [...w.added.keys()]));
    let bytes = 0;
    for (const w of all) {
      if (signal.aborted) throw new Stopped();
      const real = await realOf(w.abs);
      // Another folder's file is another project's. (A line shows in a report only when a step of this chat wrote it.)
      if (!within(root, real)) continue;
      const rel = posix(path.relative(root, real));
      if (!rel || rel.startsWith('.git/')) continue;
      changed.push(rel);
      if (!looks.some((f) => f(rel))) continue;
      const lines: LinesOf['lines'] = (w.unsaid ? [] : w.removed.filter((l) => keyOf(l) && (whole || added.has(keyOf(l))))).map((text, i) => ({ line: -1 - i, text }));
      const text = (w.whole || w.added.size) && bytes <= READ_BYTES ? await readPlain(real) : null;
      bytes += text?.length ?? 0;
      text?.split('\n').forEach((raw, i) => {
        const l = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
        if (keyOf(l) && (w.whole || w.added.has(keyOf(l)))) lines.push({ line: i + 1, text: l });
      });
      files.push({ lines: { path: rel, lines }, written: w });
      await pause();
    }
    return { files, changed };
  }

  /** One command at a time across the app: a laptop that runs several test suites at once crawls. */
  private gate: Promise<unknown> = Promise.resolve();

  private async command(k: CommandCheck, root: string, signal: AbortSignal): Promise<CheckOutcome> {
    const before = this.gate;
    let free!: () => void;
    this.gate = before.then(() => new Promise<void>((r) => (free = r)));
    const stopped = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new Stopped()), { once: true }));
    stopped.catch(() => {});
    const own = new AbortController();
    const onAbort = () => own.abort();
    signal.addEventListener('abort', onAbort, { once: true });
    let timedOut = false;
    let timer: NodeJS.Timeout | undefined;
    try {
      if (signal.aborted) throw new Stopped();
      await Promise.race([before, stopped]);
      const started = Date.now();
      timer = setTimeout(() => {
        timedOut = true;
        own.abort();
      }, LOOK.commandMs);
      const ran = await withDeadline(this.host.run(k.run, root, own.signal), LOOK.commandMs + LOOK.graceMs, 'The command').catch(
        (err): CheckOutcome => (timedOut ? { code: null, output: '', durationMs: Date.now() - started } : { code: null, output: (err as Error).message, durationMs: Date.now() - started, missing: true }),
      );
      return timedOut ? { ...ran, code: null, timedOut: true, aborted: undefined, missing: undefined } : ran;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      // Whether its turn came or not: the next one in the line goes on after the ones before it.
      void before.then(() => free());
    }
  }
}

/** The last item a look can start after: a waiting message may still move, so never the person's. '' in a chat with none. */
function endOf(rt: SessionRuntime): string {
  for (let i = rt.items.length - 1; i >= 0; i--) if (rt.items[i].type !== 'user') return rt.items[i].id;
  return '';
}

/** Where the turn of the person's last message begins, looked for a bounded way back. */
function beforeLastMessage(rt: SessionRuntime): string {
  let i = rt.items.length - 1;
  const stop = Math.max(0, i - BACK_MAX);
  for (; i > stop; i--) {
    const it = rt.items[i];
    if (it.type === 'user' && !it.parentId && !it.until && it.state !== 'queued' && !syntheticOf(it)) break;
  }
  return i > 0 ? rt.items[i - 1].id : '';
}

interface Looked {
  lines: LinesOf;
  written: Written;
}

/**
 * The places that are new: of the lines a check finds, as many as were written more often than they
 * were taken out (the ones that broke the check already), over all the files it is for together, the
 * ones nearest to where they were written.
 */
function newHits(hits: CheckHit[], files: Looked[], bans: BanCheck[]): CheckHit[] {
  const byPath = new Map(files.map((f) => [f.lines.path, { ...f, text: new Map(f.lines.lines.map((l) => [l.line, l.text])) }]));
  const scope = new Map(bans.map((k) => [k.id, files.filter((f) => filesOf(k)(f.lines.path)).map((f) => f.written.added)]));
  const groups = new Map<string, { room: number; here: { h: CheckHit; far: number }[] }>();
  for (const h of hits) {
    const f = byPath.get(h.path)!;
    const key = keyOf(f.text.get(h.line) ?? '');
    const id = JSON.stringify([h.check, key]);
    let g = groups.get(id);
    if (!g) groups.set(id, (g = { room: (scope.get(h.check) ?? []).reduce((n, added) => n + (added.get(key)?.n ?? 0), 0), here: [] }));
    if (h.line < 0) {
      g.room--;
      continue;
    }
    const near = f.written.added.get(key)?.near;
    // In a file of theirs, and no step wrote it so: a formatter did.
    if (!near) g.room++;
    g.here.push({ h, far: near ? Math.min(...near.map((at) => Math.abs(at - h.line))) : 0 });
  }
  const out: CheckHit[] = [];
  for (const g of groups.values()) {
    if (g.room <= 0) continue;
    out.push(...(g.here.length <= g.room ? g.here : g.here.sort((a, b) => a.far - b.far).slice(0, g.room)).map((x) => x.h));
  }
  const order = new Map(hits.map((h, i) => [h, i]));
  return out.sort((a, b) => order.get(a)! - order.get(b)!);
}

/** A path with the links on its way followed, also of a file that is gone. */
async function realOf(abs: string): Promise<string> {
  let at = abs;
  for (let rest = ''; ; ) {
    const real = await realpath(at).catch(() => null);
    if (real) return path.join(real, rest);
    const up = path.dirname(at);
    if (up === at) return abs;
    rest = path.join(path.basename(at), rest);
    at = up;
  }
}

/** A text file's content; null for anything else, and for one too large. */
async function readPlain(file: string): Promise<string | null> {
  try {
    const st = await stat(file);
    if (!st.isFile() || st.size > FILE_BYTES) return null;
    const buf = await readFile(file);
    return buf.subarray(0, 8192).includes(0) ? null : buf.toString('utf8');
  } catch {
    return null;
  }
}

/** A failed command as an `/until` check's result. */
function result(k: CommandCheck, o: CheckOutcome): NonNullable<ChecksReport['commands']>[number] {
  const d = digest(o.output);
  return {
    id: k.id,
    command: k.run,
    round: 1,
    rounds: 1,
    passed: false,
    exitCode: o.code,
    ...(d.failing ? { failing: d.failing } : {}),
    ...(d.passing ? { passing: d.passing } : {}),
    ...(o.timedOut ? { timedOut: true } : {}),
    durationMs: o.durationMs,
    ...(d.text ? { output: d.text } : {}),
  };
}
