import type { CodeFileFacts, CodeIndexDraft } from '../../shared/codebase';

export const MAX_CODE_WORKER_BYTES = 4 * 1024 * 1024;

export interface CodeWorkerRequest {
  root: string;
  commit: string;
  cached: CodeFileFacts[];
}

export type CodeWorkerReply = { draft: CodeIndexDraft } | { error: string };
