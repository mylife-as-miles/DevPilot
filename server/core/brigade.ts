import {AgentMemory, type MemoryAction} from '../../shared/agent-memory';
import { existsSync } from 'node:fs';
import { ScheduleQueue, type Reservation, type ScheduleOp } from '../../shared/scheduler';
import { randomUUID } from 'node:crypto';
import { canDispatch } from '../../shared/verification/index';
import { changedAt } from '../../shared/proof';
import { scheduledTask, brigadeReady, sameRevision, type BrigadeEvidence, type BrigadeMethods, type BrigadeRevision, type BrigadeTask, type BrigadeUnit } from '../../shared/brigade';
import type { LaneLandResult, SessionLane, ToolItem, UserItem } from '../../shared/protocol';
import { syntheticOf } from '../../shared/synthetic';
import { repoRoot } from '../services/git';
import { brigadeSnapshot } from '../services/git-lanes';
import { checkerOf, NO_PROBLEMS, type TurnChecks } from './check';
import type { SessionRuntime } from './runtime';
import { runCheck, type CheckRunner } from './until';

interface Host {
  memoryFile?: () => string;
  scheduleFile?: () => string;
  sessions: Map<string, SessionRuntime>;
  stops?: (rt: SessionRuntime) => number;
  open: (coordinator: SessionRuntime, unit: BrigadeUnit, task: BrigadeTask) => Promise<SessionRuntime>;
  hydrate: (worker: SessionRuntime) => Promise<void>;
  dispatch: (worker: SessionRuntime, text: string, id: string) => Promise<void>;
  checks: TurnChecks;
  test?: CheckRunner;
  land: (worker: SessionRuntime, revision: BrigadeRevision) => Promise<LaneLandResult>;
}

const failure = (error: unknown) => error instanceof Error ? error.message : String(error);
const contains = (scope: string, file: string) => file === scope || file.startsWith(scope + '/');
const overlaps = (a: string[], b: string[]) => a.some(left => b.some(right => contains(left.toLowerCase(), right.toLowerCase()) || contains(right.toLowerCase(), left.toLowerCase())));

/** Hosts can copy the assignment into session metadata when opening a worker. */
function sameAssignment(current: BrigadeTask | undefined, task: BrigadeTask): current is BrigadeTask {
  return current?.coordinatorId === task.coordinatorId && current.name === task.name && current.remoteId === task.remoteId &&
    current.scheduleRoot === task.scheduleRoot && current.scheduleKey === task.scheduleKey && current.provider === task.provider && current.autoReview === task.autoReview && current.paths.length === task.paths.length &&
    current.paths.every((scope, i) => scope === task.paths[i]);
}

function validate(unit: BrigadeUnit) {
  const word = (value: string, size: number) => typeof value === 'string' && value.trim() && value.length <= size && !value.includes('\0');
  if (!unit || !word(unit.name, 100) || !word(unit.task, 12000) || !word(unit.model, 250) ||
      !['demo', 'claude', 'codex', 'opencode'].includes(unit.provider) || typeof unit.autoReview !== 'boolean' ||
      !Array.isArray(unit.paths) || unit.paths.length > 50 || unit.remoteId !== undefined && !word(unit.remoteId, 200)) {
    throw Error('Choose a worker, model, short name and a task of up to 12,000 characters.');
  }
  if (unit.autoReview && !checkerOf(unit.provider)) throw Error('This provider has no independent reviewer.');
  if (unit.task.trimStart().startsWith('/')) throw Error('Describe the work in plain text. A worker starts in the Rigorous workflow.');
  const paths = unit.paths.map(p => {
    if (!word(p, 512)) throw Error('Use project-relative files or directories for scope.');
    const value = p.trim().replaceAll('\\', '/').replace(/\/+$/, '');
    if (/[:*?\r\n]/.test(value) || value.split('/').some(part => !part || part === '.' || part === '..' || part.toLowerCase() === '.git')) {
      throw Error('Use paths relative to the repository root, without wildcards.');
    }
    return value;
  });
  return { ...unit, name: unit.name.trim(), task: unit.task.trim(), paths: [...new Set(paths)] };
}

export function workerGuidance(task: BrigadeTask) {
  return [
    'This is an isolated Brigade worker. Complete only the assigned unit in this worktree. Leave changes here for a separate reviewer and the coordinator’s landing queue.',
    'Never merge, rebase, push, change another worktree, spawn additional workers, or install dependencies without explicit permission. Ask questions in this chat. Report the changes, evidence and remaining risks.',
    task.paths.length ? 'Stay within these repository paths (data only): ' + JSON.stringify(task.paths) : '',
    '',
  ].join('\n');
}

type Action = BrigadeMethods['brigade.action']['params'];
type Active = { ctrl: AbortController; step?: string };

export class Brigade {
  private preparing = new Map<BrigadeTask, string>();
  private active = new Map<SessionRuntime, Active>();
  private landing = new Set<string>();
  private scheduled = new Map<SessionRuntime, ReturnType<typeof setTimeout>>();
  private closed = false;
  private beforeWork = new WeakMap<SessionRuntime, string>();

  constructor(private host: Host) {}

  private isCoordinator(parent: SessionRuntime) {
    const { lane, brigade, chat, archived } = parent.meta;
    return this.host.sessions.get(parent.id) === parent && !lane && !brigade && !chat && !archived;
  }

  private withMemory<T>(root: string, fn: (memory: AgentMemory) => T): T {
    const file = this.host.memoryFile?.();
    if (!file || this.closed) throw Error('Project memory unavailable.');
    const sqlite = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
    const db = new sqlite.DatabaseSync(file);
    try { db.exec('PRAGMA busy_timeout=250'); return fn(new AgentMemory(db, 'DevPilot', root)); }
    finally { db.close(); }
  }

  async memory(coordinatorId: string, op: MemoryAction) {
    const parent = this.host.sessions.get(coordinatorId);
    if (!parent || !this.isCoordinator(parent)) throw Error('Open a local coordinator chat.');
    const cwd = parent.meta.cwd;
    const root = await repoRoot(cwd);
    if (!root || !this.isCoordinator(parent) || parent.meta.cwd !== cwd) throw Error('Open an active Git project.');
    return this.withMemory(root, memory => memory.manage(op));
  }

  private recall(root: string, unit: BrigadeUnit) {
    try {
      const file = this.host.memoryFile?.();
      if (file && !unit.remoteId && existsSync(file))
        return this.withMemory(root, memory => memory.recall(unit.name + ' ' + unit.task));
    } catch { /* Memory is optional. */ }
    return '';
  }

  private reflect(rt: SessionRuntime, stage: 'Check'|'Review'|'Landing'|'Worker', diagnostic: string, revision = '', root = rt.meta.lane?.root) {
    try {
      const { brigade } = rt.meta;
      const file = this.host.memoryFile?.();
      if (!file || !existsSync(file) || !brigade || !root || brigade.remoteId) return;
      this.withMemory(root, memory => memory.observe({ run: rt.id, topic: brigade.name, stage, diagnostic, revision }));
    } catch { /* Recording cannot invalidate a native result. */ }
  }

  private withSchedule<T>(use: (queue: ScheduleQueue) => T): T {
    const file = this.host.scheduleFile?.();
    if (!file || this.closed) throw Error('The scheduling service is unavailable.');
    const sqlite = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
    const db = new sqlite.DatabaseSync(file);
    try {
      db.exec('PRAGMA busy_timeout=250');
      return use(new ScheduleQueue(db, canDispatch, 4));
    } finally { db.close(); }
  }

  private reservations(root: string): Reservation[] {
    const workers: Reservation[] = [];
    const tickets = new Set<string>();
    for (const { meta } of this.host.sessions.values()) {
      const task = meta.brigade;
      if (!task || (meta.lane?.root ?? task.scheduleRoot) !== root) continue;
      if (task.scheduleKey) tickets.add(task.scheduleKey);
      workers.push({ ticket: task.scheduleKey, paths: task.paths, state: task.outcome ?? 'busy' });
    }
    for (const [task, folder] of this.preparing) {
      if (folder === root && (!task.scheduleKey || !tickets.has(task.scheduleKey))) {
        workers.push({ ticket: task.scheduleKey, paths: task.paths, state: 'busy' });
      }
    }
    return workers;
  }

  async schedule(coordinatorId: string, op?: ScheduleOp) {
    const parent = this.host.sessions.get(coordinatorId);
    if (!parent || !this.isCoordinator(parent)) throw Error('Open a local coordinator chat.');
    const cwd = parent.meta.cwd;
    const root = await repoRoot(cwd);
    if (!root || this.closed || !this.isCoordinator(parent) || parent.meta.cwd !== cwd) throw Error('Open an active Git project.');
    return this.withSchedule(queue => queue.board(root, this.reservations(root), op));
  }

  private signal(root: string, event: 'checks.passed' | 'change.saved', ticket?: string) {
    const file = this.host.scheduleFile?.();
    if (!file || this.closed || !existsSync(file)) return;
    // An unavailable optional queue cannot invalidate a completed native check or landing.
    try { this.withSchedule(queue => queue.signal(root, event, ticket)); }
    catch { console.warn('[brigade] Could not record the scheduling event.'); }
  }

  async start(coordinatorId: string, input: BrigadeUnit) {
    const unit = validate(input);
    const parent = this.host.sessions.get(coordinatorId);
    if (!parent || !this.isCoordinator(parent)) {
      throw Error('Open a project chat outside a worktree to coordinate workers.');
    }
    const cwd = parent.meta.cwd;
    // A previous stop can remain latched until the next personal turn. Only a new stop revokes this request.
    const stops = this.host.stops?.(parent);
    const held = parent.stopRequested;
    const cancelled = () => this.closed || this.host.stops?.(parent) !== stops || !held && parent.stopRequested;
    const root = await repoRoot(cwd);
    if (!root || cancelled() || !this.isCoordinator(parent) || parent.meta.cwd !== cwd) throw Error('Open a project with an active Git checkout.');
    const task: BrigadeTask = {
      coordinatorId, name: unit.name, paths: unit.paths, provider: unit.provider, autoReview: unit.autoReview,
      ...(unit.remoteId && { remoteId: unit.remoteId }),
      ...(unit.scheduleKey && { scheduleKey: unit.scheduleKey, scheduleRoot: root }),
    };
    // Reserve before the first asynchronous launch. Two windows cannot claim the same scope.
    const reserve = (other: BrigadeTask, folder: string) => {
      if (task.remoteId && task.remoteId === other.remoteId) throw Error('This remote unit already has a worker.');
      if (folder !== root || other.outcome) return;
      if (task.coordinatorId === other.coordinatorId && other.name.toLowerCase() === task.name.toLowerCase()) throw Error('This worker name is already in use.');
      if (overlaps(task.paths, other.paths)) throw Error('The requested scope overlaps ' + other.name + '.');
    };
    for (const [other, folder] of this.preparing) reserve(other, folder);
    for (const { meta } of this.host.sessions.values()) if (meta.brigade) reserve(meta.brigade, meta.lane?.root ?? '');
    if (unit.scheduleKey !== undefined) {
      if (!unit.scheduleKey || unit.remoteId !== undefined) throw Error('Choose a scheduled unit in the local backlog.');
      this.withSchedule(queue => queue.claim(root, this.reservations(root), unit.scheduleKey!, job =>
        job.name === unit.name && JSON.stringify(job.paths) === JSON.stringify(unit.paths) &&
        unit.task === scheduledTask(job)));
    }
    this.preparing.set(task, root);
    try {
      let worker: SessionRuntime;
      try {
        worker = await this.host.open(parent, unit, task);
      } catch (error) {
        const key = task.scheduleKey;
        if (key && !this.closed && ![...this.host.sessions.values()].some(rt => rt.meta.brigade?.scheduleKey === key)) {
          this.withSchedule(queue => queue.failedBeforeOpen(root, key));
        }
        throw error;
      }
      if (!worker.meta.lane || this.closed) throw Error('The worker could not enter a separate Git worktree.');
      const assignment = worker.meta.brigade;
      try {
        // The worker is visible while its lane opens. A stop or a change to either chat can revoke this launch.
        if (!canDispatch({
          cancelled: cancelled() || worker.stopRequested || !!this.host.stops?.(worker) || !!assignment?.outcome,
          prerequisitesMet: this.isCoordinator(parent) && parent.meta.cwd === cwd && worker.meta.lane.root === root && !worker.meta.archived,
          ownsSlot: this.host.sessions.get(worker.id) === worker && this.preparing.get(task) === root,
          approved: sameAssignment(assignment, task) && worker.meta.provider === unit.provider && worker.meta.model === unit.model,
        })) throw Error('The worker was stopped or the assignment changed during startup.');
        await this.host.dispatch(worker, '/poteto-mode rigorous ' + unit.task + this.recall(root, unit), randomUUID());
      } catch (err) {
        // The worker exists. Keep the launch discoverable instead of asking for a duplicate spend.
        if (this.host.sessions.get(worker.id) === worker && worker.meta.brigade === assignment && sameAssignment(assignment, task) && !assignment.outcome) {
          worker.update({ brigade: { ...assignment, autoReview: false } });
          worker.notice('error', 'Could not deliver the assignment. Check this chat before retrying.', failure(err));
        }
      }
      return { sessionId: worker.id };
    } finally {
      this.preparing.delete(task);
    }
  }

  /** On restart retain evidence but never rerun a shell command or spend another review. */
  restore(task: BrigadeTask) {
    const recover = (value?: BrigadeEvidence) => value?.state === 'running'
      ? { ...value, state: 'failed' as const, detail: 'Interrupted by restart. Verify again.' } : value;
    return { ...task, autoReview: false, review: recover(task.review), check: recover(task.check) };
  }

  turnStarted(rt: SessionRuntime) {
    const task = rt.meta.brigade;
    if (!task || task.outcome) return;
    this.cancel(rt);
    const file = this.host.scheduleFile?.();
    if (file && existsSync(file)) this.beforeWork.set(rt, rt.items.at(-1)?.id ?? '');
    if (task.check || task.review || task.queuedAt) rt.update({ brigade: { ...task, check: undefined, review: undefined, queuedAt: undefined } });
  }

  /** A turn that failed, was stopped or has a message waiting behind it uses up the automatic review. Any other keeps it for `atRest`. */
  turnEnded(rt: SessionRuntime, failed: boolean, diagnostic?: string) {
    const task = rt.meta.brigade;
    if (failed && diagnostic && !rt.stopRequested && task && !task.outcome && rt.meta.lane)
      this.reflect(rt, 'Worker', diagnostic);
    const before = this.beforeWork.get(rt);
    this.beforeWork.delete(rt);
    if (before !== undefined && !failed && !rt.stopRequested && !this.closed && task && !task.outcome && rt.meta.lane) {
      for (let i = rt.items.length - 1; i >= 0; i--) {
        const step = rt.items[i];
        if (step.id === before) break;
        if (step.type === 'tool' && step.status === 'done' && changedAt(step) !== undefined) {
          this.signal(rt.meta.lane.root, 'change.saved');
          break;
        }
      }
    }
    if (task?.autoReview && !task.outcome && (failed || rt.queue.length || rt.stopRequested || this.closed)) rt.update({ brigade: { ...task, autoReview: false } });
  }

  /**
   * The worker's turn is over and nothing goes out by itself any more: the project's checks have
   * looked, and what they sent back is answered. A review begun before that would read work about
   * to change, and end with the turn that changes it.
   */
  atRest(rt: SessionRuntime) {
    const { brigade: task, lane } = rt.meta;
    if (!task?.autoReview || task.outcome || !lane || this.scheduled.has(rt)) return;
    // Wait for the host to settle its status.
    this.scheduled.set(rt, setTimeout(() => {
      this.scheduled.delete(rt);
      const current = rt.meta.brigade;
      if (!canDispatch({
        cancelled: this.closed || rt.stopRequested || !!current?.outcome,
        prerequisitesMet: rt.meta.lane?.path === lane.path && !rt.turnActive && !rt.meta.checking && !rt.queue.length && !rt.meta.archived,
        ownsSlot: this.host.sessions.get(rt.id) === rt && current === task,
        approved: current?.autoReview === true,
      })) return;
      // Used up before any provider call.
      rt.update({ brigade: { ...task, autoReview: false } });
      if (!task.review) void this.act({ sessionId: rt.id, action: 'review' });
    }, 0));
  }

  cancel(rt: SessionRuntime) {
    clearTimeout(this.scheduled.get(rt));
    this.scheduled.delete(rt);
    const pending = this.active.get(rt);
    if (!pending) return;
    pending.ctrl.abort();
    if (pending.step) this.host.checks.stop(rt, pending.step);
  }

  dispose() {
    this.closed = true;
    for (const rt of this.scheduled.keys()) this.cancel(rt);
    for (const rt of this.active.keys()) this.cancel(rt);
  }

  private stable(rt: SessionRuntime, lane: SessionLane) {
    if (this.closed || this.host.sessions.get(rt.id) !== rt || rt.meta.lane?.path !== lane.path || rt.turnActive ||
        ['running', 'awaiting', 'starting'].includes(rt.meta.status) || rt.meta.checking || rt.meta.background || rt.meta.commands || rt.meta.serving || rt.queue.length) {
      throw Error('Wait for the worker, its queue, project checks and background tasks to stop.');
    }
    if (rt.meta.provider !== rt.meta.brigade?.provider || rt.items.some(i => i.type === 'notice' && i.agentSwitch)) {
      throw Error('The worker changed providers. An independent reviewer cannot be confirmed.');
    }
  }

  private async revision(rt: SessionRuntime, lane: SessionLane, review = false) {
    this.stable(rt, lane);
    const snapshot = await brigadeSnapshot(lane, review);
    this.stable(rt, lane);
    const paths = rt.meta.brigade!.paths;
    if (paths.length && snapshot.files.some(file => !paths.some(scope => contains(scope, file)))) {
      throw Error('The changes extend outside this unit’s assigned paths.');
    }
    return snapshot;
  }

  private invalidate(rt: SessionRuntime, task: BrigadeTask, detail: string) {
    // Never restore stale evidence if another turn or a discard took ownership during the Git read.
    if (this.host.sessions.get(rt.id) !== rt || rt.meta.brigade !== task || task.outcome) return;
    const expire = (e?: BrigadeEvidence) => e?.state === 'passed' ? { ...e, state: 'failed' as const, detail } : e;
    rt.update({ brigade: { ...task, queuedAt: undefined, check: expire(task.check), review: expire(task.review) } });
  }

  private async verifiedRevision(rt: SessionRuntime, lane: SessionLane, task: BrigadeTask, expected = task.check?.revision) {
    this.stable(rt, lane);
    try {
      const { revision } = await this.revision(rt, lane);
      if (rt.meta.brigade !== task || !sameRevision(expected, revision)) {
        throw Error('The verified changes or target moved. Verify again.');
      }
      return revision;
    } catch (err) {
      this.invalidate(rt, task, failure(err));
      throw err;
    }
  }

  private async verify(rt: SessionRuntime, lane: SessionLane, kind: 'check' | 'review', command?: string) {
    if (kind === 'check' && (typeof command !== 'string' || !command.trim() || command.length > 2000 || command.includes('\0'))) {
      throw Error('Enter a trusted local test command.');
    }
    const task = rt.meta.brigade!;
    const pending: Active = { ctrl: new AbortController() };
    this.active.set(rt, pending);
    const at = Date.now();
    let checkOutput: string | undefined;
    const evidence: BrigadeEvidence = { state: 'running', at, detail: kind === 'check' ? 'Running checks' : 'Preparing review' };
    const save = () => rt.update({ brigade: { ...rt.meta.brigade!, [kind]: { ...evidence }, queuedAt: undefined } });
    save();
    try {
      const snapshot = await this.revision(rt, lane, kind === 'review');
      if (await repoRoot(rt.meta.cwd) !== lane.path) throw Error('This worker has left its assigned worktree.');
      this.stable(rt, lane);
      if (pending.ctrl.signal.aborted) throw Error('Verification cancelled.');
      evidence.revision = snapshot.revision;
      const other = kind === 'check' ? task.review : task.check;
      if (other?.state === 'passed' && !sameRevision(other.revision, snapshot.revision)) {
        this.invalidate(rt, rt.meta.brigade!, 'The verified changes or target moved. Verify again.');
      }
      if (kind === 'check') {
        const result = await (this.host.test ?? runCheck)(command!, rt.meta.cwd, pending.ctrl.signal);
        if (result.aborted || pending.ctrl.signal.aborted) throw Error('Check stopped.');
        const passed = result.code === 0 && !result.timedOut && !result.missing;
        checkOutput = command + '\n' + result.output.slice(-2500);
        if (!passed) throw Error(result.timedOut ? 'Check timed out.' : 'Check failed. See the worker chat.');
        evidence.detail = 'Passed in ' + result.durationMs + ' ms';
      } else {
        const asks = rt.items.filter((i): i is UserItem => i.type === 'user' && !i.parentId && !i.until && i.state === 'sent' && !syntheticOf(i));
        // Delivered steering updates the requirements without starting a new turn.
        const anchor = asks.findLast(i => !i.steered);
        if (!anchor) throw Error('Complete a worker turn before review.');
        const reviewer = checkerOf(task.provider);
        if (!reviewer) throw Error('No independent reviewer is available.');
        const result = this.host.checks.start(rt, anchor.id, undefined, 'Verify this complete work unit against its original assignment and subsequent instructions.', {
          diff: snapshot.diff, files: snapshot.files, requests: asks.map(a => a.text),
        });
        if (!result.ok || !result.itemId) throw Error(result.error ?? 'The independent review could not start.');
        pending.step = result.itemId;
        evidence.itemId = result.itemId;
        evidence.reviewer = reviewer;
        evidence.detail = 'Reviewing the complete lane';
        save();
        await this.host.checks.finished(result.itemId);
        const step = rt.get<ToolItem>(result.itemId);
        if (step?.status !== 'done' || step.check?.agent !== reviewer) throw Error('Review incomplete. Inspect the worker chat.');
        if (step.result?.text?.trim() !== NO_PROBLEMS) throw Error('The reviewer reported findings. Inspect the worker chat.');
        evidence.detail = reviewer === 'demo' ? 'Scripted review. Cannot authorize landing.' : 'No findings';
      }
      if (pending.ctrl.signal.aborted) throw Error('Verification cancelled.');
      await this.verifiedRevision(rt, lane, rt.meta.brigade!, snapshot.revision);
      if (pending.ctrl.signal.aborted) throw Error('Verification cancelled.');
      evidence.state = evidence.reviewer === 'demo' ? 'simulated' : 'passed';
    } catch (err) {
      evidence.state = 'failed';
      evidence.detail = failure(err);
      throw err;
    } finally {
      this.active.delete(rt);
      if (!this.closed && this.host.sessions.get(rt.id) === rt && !rt.meta.brigade?.outcome && rt.meta.brigade?.[kind]?.at === at) {
        save();
        if (evidence.state === 'failed' && !pending.ctrl.signal.aborted)
          this.reflect(rt, kind === 'check' ? 'Check' : 'Review', evidence.detail + ' ' + (checkOutput ?? ''), evidence.revision?.tree);
        if (kind === 'check' && evidence.state === 'passed') this.signal(lane.root, 'checks.passed');
        if (checkOutput !== undefined) {
          const passed = evidence.state === 'passed';
          rt.notice(passed ? 'info' : 'error', passed ? 'Brigade check passed' : 'Brigade check failed', checkOutput);
        }
      }
    }
  }

  async act({ sessionId, action, command }: Action) {
    try {
      const rt = this.host.sessions.get(sessionId);
      if (!rt?.meta.brigade || !rt.meta.lane || rt.meta.brigade.outcome) throw Error('This worker has no open lane.');
      if (action === 'cancel') {
        this.cancel(rt);
        return { ok: true };
      }
      // A cold chat may still be loading when a second window stops verification or starts a turn.
      if (this.active.has(rt) || this.landing.has(rt.meta.lane.root)) throw Error('A verification or landing is in progress.');
      const loading = { ctrl: new AbortController() };
      this.active.set(rt, loading);
      try {
        await this.host.hydrate(rt);
        if (loading.ctrl.signal.aborted) throw Error('Worker action cancelled.');
      } finally {
        this.active.delete(rt);
      }
      const { lane, brigade: task } = rt.meta;
      if (!lane || !task || task.outcome) throw Error('This worker has no open lane.');
      if (this.landing.has(lane.root)) throw Error('A landing is in progress.');
      if (action === 'withdraw') {
        rt.update({ brigade: { ...task, queuedAt: undefined } });
      } else if (action === 'review' || action === 'check') {
        this.stable(rt, lane);
        await this.verify(rt, lane, action, command);
      } else if (action === 'queue' || action === 'land') {
        if (!brigadeReady(task)) throw Error('A passing check and independent review must cover the same revision.');
        this.landing.add(lane.root);
        try {
          const revision = await this.verifiedRevision(rt, lane, task);
          const queue = [...this.host.sessions.values()].filter(r => r.meta.lane?.root === lane.root && r.meta.brigade?.queuedAt && !r.meta.brigade.outcome)
            .sort((a, b) => a.meta.brigade!.queuedAt! - b.meta.brigade!.queuedAt!);
          if (action === 'queue') {
            if (!task.queuedAt) rt.update({ brigade: { ...task, queuedAt: Math.max(Date.now(), (queue.at(-1)?.meta.brigade?.queuedAt ?? 0) + 1) } });
          } else {
            if (queue[0] !== rt) throw Error('Only the first worker in this repository’s queue can land.');
            const result = await this.host.land(rt, revision);
            if (!result.ok) {
              // A commit hook can move the revision. A transient checkout conflict can leave it intact.
              await this.verifiedRevision(rt, lane, task);
              throw Error(result.error ?? 'The lane did not land.');
            }
            rt.update({ brigade: { ...task, outcome: 'landed', queuedAt: undefined } });
            this.reflect(rt, 'Landing', '', revision.tree, lane.root);
            this.signal(lane.root, 'change.saved', task.scheduleKey);
            // The next worker on this branch needs fresh evidence against the new target.
            for (const other of queue.slice(1)) {
              const waiting = other.meta.brigade;
              if (waiting?.queuedAt && other.meta.lane?.from === lane.from) {
                this.invalidate(other, waiting, 'The target advanced. Update the worker branch and verify again.');
              }
            }
          }
        } finally {
          this.landing.delete(lane.root);
        }
      } else throw Error('Choose a Brigade action.');
      return { ok: true };
    } catch (err) {
      return { ok: false, error: failure(err) };
    }
  }
}
