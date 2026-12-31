import type {MemoryAction,MemoryView} from './agent-memory';
import type { ScheduleOp, ScheduleView } from './scheduler';
import type { ProviderId } from './protocol';

/** A unit is authorized at launch. Only the receiving computer can attach a remote ID. */
export interface BrigadeUnit {
  name: string;
  task: string;
  provider: ProviderId;
  model: string;
  /** File or directory scopes relative to the repository root. Empty means no reserved paths. */
  paths: string[];
  /** One independent review of the first completed turn, never an automatic retry. */
  autoReview: boolean;
  remoteId?: string;
  scheduleKey?: string;
}

/** A dirty lane is identified by its tree, not the timestamp of the temporary snapshot commit. */
export interface BrigadeRevision {
  head: string;
  tree: string;
  base: string;
}

export interface BrigadeEvidence {
  state: 'running' | 'passed' | 'failed' | 'simulated';
  at: number;
  revision?: BrigadeRevision;
  detail: string;
  itemId?: string;
  reviewer?: ProviderId;
}

/** Stored with each ordinary worker chat, so the board can be restored without starting agents. */
export interface BrigadeTask {
  coordinatorId: string;
  name: string;
  paths: string[];
  provider: ProviderId;
  autoReview: boolean;
  remoteId?: string;
  scheduleKey?: string;
  scheduleRoot?: string;
  review?: BrigadeEvidence;
  check?: BrigadeEvidence;
  queuedAt?: number;
  outcome?: 'landed' | 'discarded';
}

export type BrigadeAction = 'review' | 'check' | 'cancel' | 'queue' | 'withdraw' | 'land';

export function scheduledTask(job: { task: string; criteria: string }) {
  return job.task + '\n\nAcceptance criteria\n' + job.criteria;
}

export interface BrigadeMethods {
  'brigade.memory': {params:{coordinatorId:string;op:MemoryAction};result:MemoryView};
  'brigade.schedule': { params: { coordinatorId: string; op?: ScheduleOp }; result: ScheduleView };
  'brigade.start': { params: { coordinatorId: string; unit: BrigadeUnit }; result: { sessionId: string } };
  'brigade.action': { params: { sessionId: string; action: BrigadeAction; command?: string }; result: { ok: boolean; error?: string } };
}

export function sameRevision(a?: BrigadeRevision, b?: BrigadeRevision) {
  return !!a && !!b && a.head === b.head && a.tree === b.tree && a.base === b.base;
}

export function brigadeReady(task: BrigadeTask) {
  return task.check?.state === 'passed' && task.review?.state === 'passed' &&
    ((task.provider === 'claude' && task.review.reviewer === 'codex') || (task.provider === 'codex' && task.review.reviewer === 'claude')) &&
    sameRevision(task.review.revision, task.check.revision);
}
