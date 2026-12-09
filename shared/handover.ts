import type { ProviderId } from './protocol';
import type { ProjectMemory } from './intelligence';

export const HANDOVER_VERSION = 1;
export const HANDOVER_MAX_BYTES = 16_384;

export interface HandoverPolicy {
  enabled: boolean;
  capture: boolean;
  graph: boolean;
  maxBytes: number;
  retention: number;
  fallbackProviders?: Exclude<ProviderId, 'demo'>[];
  continueAfterLimit?: boolean;
  maxAutomaticTransitions?: number;
}

export const DEFAULT_HANDOVER_POLICY: HandoverPolicy = {
  enabled: false, capture: true, graph: true, maxBytes: 12_000, retention: 24,
};

export type TaskStatus = 'active' | 'paused' | 'blocked' | 'awaiting_verification' | 'completed' | 'abandoned';
export type CheckpointReason = 'turn' | 'interrupted' | 'failed' | 'limit' | 'manual' | 'agent' | 'delegate';
export type HandoverState = 'prepared' | 'offering' | 'delivered' | 'uncertain' | 'cancelled' | 'superseded';

export interface TaskRequirement {
  itemId: string;
  text: string;
  source: 'user' | 'specified';
}

export interface HandoverTask {
  id: string;
  sessionId: string;
  objective: TaskRequirement;
  requirements: TaskRequirement[];
  status: TaskStatus;
  owner: ProviderId;
  createdAt: number;
  updatedAt: number;
  revision: number;
}

export interface HandoverWorkspace {
  branch: string;
  worktree: string;
  commit: string;
  fingerprint?: string;
  state: 'clean' | 'dirty' | 'unknown';
  completeness: 'complete' | 'partial' | 'unavailable';
  operation?: 'merge' | 'rebase' | 'cherry-pick';
  changes: WorkspaceChange[];
}

export interface WorkspaceChange {
  path: string;
  previousPath?: string;
  staged?: string;
  working?: string;
  attribution: 'observed' | 'previously_dirty' | 'unknown';
}

export interface CheckpointEvidence {
  id: string;
  itemId: string;
  category: 'test' | 'build' | 'typecheck' | 'lint' | 'command';
  outcome: 'succeeded' | 'failed' | 'interrupted' | 'unknown';
  exitCode?: number;
  fingerprint?: string;
}

export interface TaskProgress {
  text: string;
  state: 'planned' | 'in_progress' | 'implemented' | 'blocked' | 'unknown';
  source: 'todo' | 'agent' | 'delegate';
}

export interface CheckpointReport {
  completed?: string[];
  ongoing?: string[];
  blockers?: string[];
  outstanding?: string[];
  files?: string[];
  symbols?: string[];
}

export interface HandoverCheckpoint {
  id: string;
  taskId: string;
  taskRevision: number;
  sessionId: string;
  sourceTurnId?: string;
  provider: ProviderId;
  model: string;
  createdAt: number;
  reason: CheckpointReason;
  workspace: HandoverWorkspace;
  observedFiles: string[];
  files: string[];
  symbols: string[];
  progress: TaskProgress[];
  evidence: CheckpointEvidence[];
  candidateRequirement?: TaskRequirement;
}

export interface HandoverTransfer {
  id: string;
  taskId: string;
  checkpointId: string;
  sessionId: string;
  from: ProviderId;
  to: ProviderId;
  state: HandoverState;
  reason: 'switch' | 'account' | 'limit';
  createdAt: number;
  updatedAt: number;
  submissionId?: string;
  manifest?: HandoverReceipt;
}

export type HandoverMemory = Pick<ProjectMemory, 'id' | 'kind' | 'title' | 'content' | 'verification' | 'updatedAt'> & {
  path: 'file' | 'file_task' | 'symbol' | 'search'; evidenceIds?: string[];
};

export interface HandoverCode {
  generation: string;
  commit: string;
  complete: boolean;
  files: { path: string; symbols: string[]; dependencies: string[]; tests: string[] }[];
}

export interface HandoverReceipt {
  bytes: number;
  taskRevision: number;
  checkpointId: string;
  memory: { id: string; revision: number }[];
  generation?: string;
  files: string[];
  omitted: string[];
  delta: boolean;
  destinationLeg?: string;
}

export interface HandoverManifest {
  version: typeof HANDOVER_VERSION;
  transfer: HandoverTransfer;
  task: HandoverTask;
  checkpoint: HandoverCheckpoint;
  compatibility: 'same_worktree' | 'changed_workspace' | 'different_worktree' | 'unavailable';
  memory: HandoverMemory[];
  code?: HandoverCode;
  omitted: string[];
  delta: boolean;
}

export interface HandoverOverview {
  policy: HandoverPolicy;
  task?: HandoverTask;
  checkpoint?: HandoverCheckpoint;
  transfers: HandoverTransfer[];
}

export type HandoverTaskEdit =
  | { action: 'start'; objective: string; requirements?: string[] }
  | { action: 'requirement'; text: string }
  | { action: 'status'; status: TaskStatus };
