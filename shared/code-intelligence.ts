import type { CodeIndexStatus, CodeIndexSummary } from './codebase';

export const CODE_BATCH_BYTES = 320_000;
export const CODE_BATCH_FILES = 64;
export const CODE_MAX_FILES = 8_000;
export const CODE_MAX_SOURCE_BYTES = 48 * 1024 * 1024;
export const CODE_MAX_FILE_BYTES = 512 * 1024;
export const CODE_RESULTS = 40;
export const CODE_DEPTH = 5;

export const CODE_LANGUAGES = ['typescript', 'javascript'] as const;
export type CodeLanguage = typeof CODE_LANGUAGES[number];
export type CodeMode = 'committed' | 'effective';
export type CodeLayer = 'committed' | 'staged' | 'working_tree';

export interface CodeRules {
  include: string[];
  exclude: string[];
  untracked: boolean;
}

export interface CodeBuildOptions extends CodeRules {
  mode: CodeMode;
}

export interface CodeIndexPolicy extends CodeRules {
  enabled: boolean;
  automatic: boolean;
  paused: boolean;
  context?: boolean;
}

export const DEFAULT_CODE_POLICY: Readonly<CodeIndexPolicy> = {
  enabled: true, automatic: false, paused: false, context: false, include: [], exclude: [], untracked: false,
};

export interface CodePosition {
  line: number;
  column: number;
}

export interface CodeSourceMeta {
  path: string;
  contentId: string;
  bytes: number;
  language: CodeLanguage;
  layer: CodeLayer;
}

export type CodeChangeKind = 'added' | 'modified' | 'deleted' | 'renamed';
export interface CodeChange {
  path: string;
  previousPath?: string;
  staged?: CodeChangeKind;
  working?: CodeChangeKind;
}

export interface CodeManifest {
  commit: string;
  mode: CodeMode;
  fingerprint: string;
  rulesKey?: string;
  complete: boolean;
  fileCount: number;
  sourceBytes: number;
  changeCount: number;
  changes: CodeChange[];
  excluded: Record<string, number>;
}

export interface CodeSourceCollection {
  manifest: CodeManifest;
  files: (CodeSourceMeta & { text: string })[];
  configs: { path: string; text: string }[];
}

export const SEMANTIC_KINDS = [
  'function', 'class', 'interface', 'type', 'enum', 'variable', 'constant', 'namespace',
  'method', 'constructor', 'property', 'getter', 'setter', 'component',
] as const;
export type SemanticKind = typeof SEMANTIC_KINDS[number];

export interface SemanticSymbol extends CodePosition {
  id: string;
  revision: string;
  name: string;
  qualifiedName: string;
  kind: SemanticKind;
  endLine: number;
  endColumn: number;
  exported: boolean;
  parent?: string;
  signature?: string;
  visibility?: 'public' | 'protected' | 'private';
}

export const CODE_RELATIONS = ['calls', 'references', 'constructs', 'extends', 'implements', 'uses_type'] as const;
export type CodeRelationKind = typeof CODE_RELATIONS[number];
export interface CodeRelation extends CodePosition {
  from: string;
  to: string;
  kind: CodeRelationKind;
}

export interface CodeImport extends CodePosition {
  specifier: string;
  target?: string;
  kind: 'internal' | 'workspace' | 'external' | 'unresolved' | 'dynamic';
  typeOnly: boolean;
  reexport: boolean;
}

export interface SemanticFile extends CodeSourceMeta {
  symbols: SemanticSymbol[];
  imports: CodeImport[];
  relations: CodeRelation[];
  unresolvedCalls: CodePosition[];
  diagnostics: number;
  test: boolean;
  limited?: boolean;
}

export interface CodeGenerationSummary extends CodeIndexSummary {
  generation: string;
  mode: CodeMode;
  fingerprint: string;
  rulesKey?: string;
  complete: boolean;
  edges: number;
  unresolved: number;
  reused: number;
  changes: number;
  changeDetails?: CodeChange[];
  excluded: Record<string, number>;
  languages: CodeLanguage[];
}

export interface CodeProgress {
  stage: 'discovering' | 'analyzing' | 'publishing';
  completed: number;
  total?: number;
}

export interface CodeSymbolResult extends SemanticSymbol {
  path: string;
  layer: CodeLayer;
  language: CodeLanguage;
}

export interface CodeNode {
  path: string;
  id?: string;
  name?: string;
  layer: CodeLayer;
}

export interface CodePath {
  nodes: CodeNode[];
  via: string[];
  directions?: ('incoming' | 'outgoing')[];
  sites?: CodePosition[];
  confidence: 'static' | 'inferred';
}

export interface CodeExplore {
  path?: string;
  symbolId?: string;
  direction?: 'incoming' | 'outgoing' | 'both';
  kinds?: CodeRelationKind[];
  depth?: number;
  limit?: number;
}

export interface CodeImpactResult {
  index: CodeGenerationSummary;
  target: CodeNode;
  paths: CodePath[];
  tests: CodePath[];
  memoryIds: string[];
  unresolved: number;
  truncated: boolean;
  staticOnly: true;
}

export interface CodeFileInspection {
  file: CodeSourceMeta;
  symbols: SemanticSymbol[];
  imports: CodeImport[];
  importers: string[];
  unresolvedCalls: CodePosition[];
  diagnostics: number;
  memoryIds: string[];
  test: boolean;
}

export interface CodeHistoryItem {
  commit: string;
  parents: string[];
  timestamp: number;
  change: CodeChangeKind;
  path: string;
  previousPath?: string;
}

export interface CodeHistoryWindow {
  head: string;
  items: CodeHistoryItem[];
  shallow: boolean;
  limit: number;
}

export interface CodeEvidenceComparison {
  basis: string;
  head: string;
  files: { path: string; state: 'unchanged' | 'changed' | 'removed' | 'unknown' }[];
}

export interface CodeContextDelivery {
  generation: string;
  commit: string;
  at: number;
  paths: string[];
  text: string;
}

export interface CodeMemoryFreshness {
  memoryId: string;
  comparison?: CodeEvidenceComparison;
}

export type CodeProductionStatus = CodeIndexStatus & {
  policy: CodeIndexPolicy;
  progress?: CodeProgress;
  lastError?: string;
};

export interface CodeFileInspectionResult {
  index: CodeGenerationSummary;
  file: CodeFileInspection | null;
}

export interface CodeSymbolInspection {
  index: CodeGenerationSummary;
  symbol: CodeSymbolResult | null;
  memoryIds: string[];
}

export interface CodePublication {
  index: CodeGenerationSummary;
  retired?: string;
}

export type CodeStageRequest =
  | { type: 'code.stage'; generation: string; manifest: CodeManifest }
  | { type: 'code.batch'; generation: string; files: SemanticFile[] }
  | { type: 'code.publish'; generation: string; files: number }
  | { type: 'code.abort'; generation: string }
  | { type: 'code.collect'; generation: string };

export type CodeSemanticRequest =
  | CodeStageRequest
  | { type: 'code.semanticStatus'; mode: CodeMode }
  | { type: 'code.semanticSearch'; mode: CodeMode; query: string; limit: number }
  | { type: 'code.inspect'; mode: CodeMode; path: string }
  | { type: 'code.symbol'; mode: CodeMode; id: string }
  | { type: 'code.impact'; mode: CodeMode; options: CodeExplore }
  | { type: 'code.semanticClear'; mode: CodeMode };

export type CodeSemanticResult =
  | CodeGenerationSummary | CodeSymbolResult[] | CodeFileInspection | CodeSymbolInspection | CodeImpactResult
  | CodePublication | { retired?: string } | { more: boolean } | null;
