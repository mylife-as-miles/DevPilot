import type { ProviderId } from './protocol';

export const FAILURE_CATEGORIES = [
  'syntax', 'typecheck', 'missing_symbol', 'invalid_import', 'module_resolution', 'compilation', 'build', 'runtime', 'configuration',
  'unit_test', 'integration_test', 'end_to_end_test', 'assertion', 'timeout', 'flaky_test', 'regression', 'environment_test',
  'dependency_install', 'package_version', 'native_library', 'electron_packaging', 'operating_system', 'database_init',
  'database_lock', 'ci', 'network', 'merge_conflict', 'worktree', 'branch_divergence', 'invalid_landing', 'reverted', 'coordination',
  'authentication', 'usage_limit', 'context_exhaustion', 'transport', 'tool_execution', 'permission', 'cancellation', 'unknown',
] as const;
export type FailureCategory = typeof FAILURE_CATEGORIES[number];
export const TEST_FAILURE_CATEGORIES: ReadonlySet<FailureCategory> = new Set(['unit_test', 'integration_test', 'end_to_end_test', 'assertion']);
export const FAILURE_INTERRUPTION = ['authentication', 'usage_limit', 'context_exhaustion', 'transport', 'permission', 'cancellation'] as const;
export const FAILURE_FINGERPRINT_VERSION = 1;

export interface FailurePolicy { enabled: boolean; capture: boolean; advisories: boolean }
export const DEFAULT_FAILURE_POLICY: FailurePolicy = { enabled: false, capture: true, advisories: false };
export interface FailureSignature {
  fingerprint: string;
  version: typeof FAILURE_FINGERPRINT_VERSION;
  category: FailureCategory;
  diagnostic: string;
}
export interface FailureObservation {
  id: string;
  sessionId: string;
  turnId: string;
  itemId: string;
  provider: ProviderId;
  model: string;
  at: number;
  commit: string;
  environment: string;
  configuration?: string;
  check?: string;
  exitCode?: number;
  /** Present on successful test invocations. True requires an observed passing test. */
  testsExecuted?: boolean;
  source: 'observed' | 'reported';
  outcome: 'failed' | 'passed' | 'reported';
  files: string[];
}
export type EpisodeState = 'open' | 'reopened' | 'verified' | 'confirmed' | 'disputed' | 'archived';
export interface FailureAttempt {
  id: string;
  description: string;
  at: number;
  sessionId: string;
  provider: ProviderId;
  outcome: 'proposed' | 'failed' | 'verified' | 'inconclusive';
  evidenceId?: string;
}
export interface FailureEpisode {
  id: string;
  signature: FailureSignature;
  state: EpisodeState;
  originSessionId: string;
  workItemId?: string;
  branch: string;
  worktree: string;
  updatedAt: number;
  count: number;
  recurrenceOf?: string;
  hypothesis?: string;
  lesson?: string;
  verification?: { evidenceId: string; commit: string; environment: string; configuration?: string; at: number };
}
export interface FailureDetail { episode: FailureEpisode; observations: FailureObservation[]; attempts: FailureAttempt[] }
export interface FailureMatch {
  episode: FailureEpisode;
  via: 'exact' | 'symbol' | 'file' | 'dependency' | 'task' | 'recent';
  applicability: 'same_commit' | 'changed_revision' | 'different_environment' | 'unknown';
}
export interface FailureQuery { diagnostic?: string; fingerprint?: string; files?: string[]; symbol?: string; limit?: number }
export type FailureEdit = { action: 'correct'; hypothesis: string } | { action: 'confirm' | 'dispute' | 'archive' | 'delete' };
export interface FailureAdvisory { ids: string[]; text: string; at: number }
export interface FailureOverview { policy: FailurePolicy; matches: FailureMatch[]; advisory?: FailureAdvisory }
