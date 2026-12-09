export const MEMORY_KINDS = [
  'architectural_decision', 'project_convention', 'technical_constraint', 'codebase_finding',
  'implementation_summary', 'known_issue', 'verified_solution', 'task_state',
  'rejected_approach', 'developer_preference',
] as const;

export type MemoryKind = typeof MEMORY_KINDS[number];
export type MemoryScope = 'project' | 'branch' | 'worktree';
export type MemoryVerification = 'unverified' | 'agent_reported' | 'tool_verified' | 'user_confirmed' | 'disputed';
export type MemoryLifecycle = 'active' | 'superseded' | 'archived';

export interface MemoryEvidence {
  id: string;
  sourceType: 'agent' | 'turn' | 'user';
  sessionId: string;
  turnId: string;
  itemId: string;
  taskId: string;
  provider: string;
  model: string;
  timestamp: number;
  branch: string;
  commitSha: string;
  parentSessionId?: string;
  verification: MemoryVerification;
}

export interface ProjectMemory {
  id: string;
  kind: MemoryKind;
  title: string;
  content: string;
  scope: MemoryScope;
  verification: MemoryVerification;
  lifecycle: MemoryLifecycle;
  provider: string;
  branch: string;
  commitSha: string;
  createdAt: number;
  updatedAt: number;
  files: string[];
}

export interface MemoryMatch extends ProjectMemory {
  relevance: number;
  via: 'file' | 'task' | 'words' | 'related' | 'recent';
}

export interface MemoryDetail {
  memory: ProjectMemory;
  evidence: MemoryEvidence[];
  symbolIds?: string[];
  related: { id: string; title: string; relation: 'related' | 'supersedes' | 'superseded by' }[];
}

export interface MemoryPolicy {
  enabled: boolean;
  capture: boolean;
  context: boolean;
  maxMemories: number;
  contextChars: number;
}

export interface MemoryStatus {
  project?: string;
  policy: MemoryPolicy;
  status: 'disabled' | 'ready' | 'unavailable';
  total: number;
  providers: string[];
  delivery?: MemoryDelivery;
  lastOperation?: number;
  schema?: number;
  version?: string;
  error?: string;
}

export interface MemorySearch {
  query?: string;
  files?: string[];
  kinds?: MemoryKind[];
  provider?: string;
  limit?: number;
  includeInactive?: boolean;
}

export interface MemoryInput {
  kind: MemoryKind;
  title: string;
  content: string;
  scope?: MemoryScope;
  relatedFiles?: string[];
  relatedMemoryIds?: string[];
  relatedSymbolIds?: string[];
  symbolMode?: 'committed' | 'effective';
  sourceEvidenceIds?: string[];
}

export interface MemoryDelivery {
  ids: string[];
  at: number;
  unavailable?: boolean;
}

export const DEFAULT_MEMORY_POLICY: Readonly<MemoryPolicy> = {
  enabled: false, capture: true, context: true, maxMemories: 8, contextChars: 6500,
};
