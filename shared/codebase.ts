import type { CodeSymbolResult, SemanticSymbol } from './code-intelligence';

export const MAX_CODE_FILES = 350;
export const MAX_CODE_SYMBOLS = 4000;
export const MAX_CODE_FILE_SYMBOLS = 100;
export const MAX_CODE_FILE_IMPORTS = 100;
export const MAX_CODE_RESULTS = 40;
export const MAX_CODE_EDGES = 3500;

export const CODE_SYMBOL_KINDS = ['function', 'class', 'interface', 'type', 'enum', 'variable', 'namespace'] as const;

export interface CodeSymbol {
  name: string;
  kind: typeof CODE_SYMBOL_KINDS[number];
  line: number;
  exported: boolean;
}

export interface CodeFileFacts {
  path: string;
  blob: string;
  symbols: CodeSymbol[];
  imports: string[];
  dependencies: string[];
}

export interface CodeIndexDraft {
  commit: string;
  files: CodeFileFacts[];
  parsed: number;
}

export interface CodeIndexSummary {
  commit: string;
  files: number;
  symbols: number;
  parsed: number;
  indexedAt: number;
}

export type CodeSymbolMatch = CodeSymbol & { path: string } | CodeSymbolResult;

export interface CodeFileView {
  path: string;
  symbols: (CodeSymbol | SemanticSymbol)[];
  dependencies: string[];
  importers: string[];
  memoryIds: string[];
}

export type CodeIndexStatus =
  | { state: 'disabled' | 'not-indexed'; currentCommit?: string }
  | { state: 'unavailable'; error: string }
  | { state: 'ready' | 'stale'; currentCommit: string; index: CodeIndexSummary };

export interface CodeSearchResult {
  index: CodeIndexSummary;
  matches: CodeSymbolMatch[];
}

export interface CodeFileResult {
  index: CodeIndexSummary;
  file: CodeFileView | null;
}
