import { z } from 'zod';
import { CODE_SYMBOL_KINDS, MAX_CODE_FILES, type CodeFileFacts, type CodeIndexDraft } from '../../shared/codebase';
import {
  CODE_BATCH_FILES, CODE_LANGUAGES, CODE_MAX_FILES, CODE_MAX_FILE_BYTES, CODE_MAX_SOURCE_BYTES, CODE_RELATIONS, SEMANTIC_KINDS,
  type CodeBuildOptions, type CodeEvidenceComparison, type CodeHistoryWindow, type CodeManifest, type CodeProgress, type SemanticFile,
} from '../../shared/code-intelligence';

export const MAX_CODE_WORKER_BYTES = 4 * 1024 * 1024;

export interface CodeWorkerRequest {
  root: string;
  commit: string;
  cached: CodeFileFacts[];
}

export type CodeWorkerReply = { draft: CodeIndexDraft } | { error: string };

export interface SemanticWorkerRequest {
  type: 'analyze';
  root: string;
  commit: string;
  options: CodeBuildOptions;
}

export interface CodeStreamHooks {
  manifest(manifest: CodeManifest): Promise<boolean | void>;
  batch(files: SemanticFile[]): Promise<void>;
  progress?(progress: CodeProgress): void;
}

export type SemanticWorkerReply =
  | { type: 'manifest'; manifest: CodeManifest }
  | { type: 'batch'; files: SemanticFile[] }
  | { type: 'progress'; progress: CodeProgress }
  | { type: 'done' }
  | { type: 'error'; error: string };

export type CodeMetadataReply =
  | { type: 'history'; result: CodeHistoryWindow }
  | { type: 'freshness'; result: CodeEvidenceComparison }
  | { type: 'error'; error: string };

const hash = z.string().regex(/^[\da-f]{64}$/);
const objectId = z.string().regex(/^(?:[\da-f]{40}|[\da-f]{64})$/);
const sourcePath = z.string().min(1).max(300);
const root = z.string().min(1).max(32_768);
const mode = z.enum(['committed', 'effective']);
const layer = z.enum(['committed', 'staged', 'working_tree']);
const count = z.number().int().min(0).max(10_000_000);
const positive = count.min(1);
const name = z.string().min(1).max(160);
const location = { line: positive, column: positive };
const change = z.enum(['added', 'modified', 'deleted', 'renamed']).optional();

export const semanticRequestSchema = z.object({
  type: z.literal('analyze'), root, commit: objectId,
  options: z.object({
    mode, include: z.array(sourcePath).max(32), exclude: z.array(sourcePath).max(32), untracked: z.boolean(),
  }).strict(),
}).strict();

const historyLimit = z.number().int().min(1).max(250);
export const metadataRequestSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('history'), root, commit: objectId, path: sourcePath, limit: historyLimit }).strict(),
  z.object({
    type: z.literal('freshness'), root, commit: objectId, basis: objectId, files: z.array(sourcePath).min(1).max(16),
  }).strict(),
]);
export type CodeMetadataRequest = z.infer<typeof metadataRequestSchema>;

const historyEntry = z.object({
  commit: objectId, parents: z.array(objectId).max(16), timestamp: z.number().int().min(0),
  change: z.enum(['added', 'modified', 'deleted', 'renamed']), path: sourcePath, previousPath: sourcePath.optional(),
}).strict();
export const metadataReplySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('history'), result: z.object({
    head: objectId, items: z.array(historyEntry).max(250), shallow: z.boolean(), limit: historyLimit,
  }).strict() }).strict(),
  z.object({ type: z.literal('freshness'), result: z.object({
    basis: objectId, head: objectId, files: z.array(z.object({
      path: sourcePath, state: z.enum(['unchanged', 'changed', 'removed', 'unknown']),
    }).strict()).max(16),
  }).strict() }).strict(),
  z.object({ type: z.literal('error'), error: z.string().min(1).max(240) }).strict(),
]);

const legacyFile = z.object({
  path: sourcePath, blob: objectId,
  symbols: z.array(z.object({ name, kind: z.enum(CODE_SYMBOL_KINDS), line: positive, exported: z.boolean() }).strict()).max(100),
  imports: z.array(sourcePath).max(100), dependencies: z.array(sourcePath).max(100),
}).strict();
export const legacyRequestSchema = z.object({ root, commit: objectId, cached: z.array(legacyFile).max(MAX_CODE_FILES) }).strict();
export const legacyReplySchema = z.union([
  z.object({ draft: z.object({ commit: objectId, files: z.array(legacyFile).max(MAX_CODE_FILES), parsed: count }).strict() }).strict(),
  z.object({ error: z.string().min(1).max(240) }).strict(),
]);

const manifestSchema = z.object({
  commit: objectId, mode, fingerprint: hash, complete: z.boolean(), fileCount: count.max(CODE_MAX_FILES),
  sourceBytes: z.number().int().min(0).max(CODE_MAX_SOURCE_BYTES),
  changeCount: count, changes: z.array(z.object({
    path: sourcePath, previousPath: sourcePath.optional(), staged: change, working: change,
  }).strict()).max(240),
  excluded: z.record(z.string().min(1).max(72), count),
}).strict();

export const semanticFileSchema = z.object({
  path: sourcePath, contentId: objectId, bytes: count.max(CODE_MAX_FILE_BYTES),
  language: z.enum(CODE_LANGUAGES), layer, diagnostics: count, test: z.boolean(), limited: z.boolean().optional(),
  symbols: z.array(z.object({
    ...location, id: hash, revision: hash, name, qualifiedName: z.string().min(1).max(400), kind: z.enum(SEMANTIC_KINDS),
    endLine: positive, endColumn: positive, exported: z.boolean(), parent: hash.optional(),
    signature: z.string().min(1).max(256).optional(), visibility: z.enum(['public', 'protected', 'private']).optional(),
  }).strict()).max(256),
  imports: z.array(z.object({
    ...location, specifier: sourcePath, target: sourcePath.optional(),
    kind: z.enum(['internal', 'workspace', 'external', 'unresolved', 'dynamic']), typeOnly: z.boolean(), reexport: z.boolean(),
  }).strict()).max(192),
  relations: z.array(z.object({ ...location, from: hash, to: hash, kind: z.enum(CODE_RELATIONS) }).strict()).max(1024),
  unresolvedCalls: z.array(z.object(location).strict()).max(192),
}).strict();

export const semanticReplySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('manifest'), manifest: manifestSchema }).strict(),
  z.object({ type: z.literal('batch'), files: z.array(semanticFileSchema).min(1).max(CODE_BATCH_FILES) }).strict(),
  z.object({ type: z.literal('progress'), progress: z.object({
    stage: z.enum(['discovering', 'analyzing', 'publishing']), completed: count, total: count.optional(),
  }).strict() }).strict(),
  z.object({ type: z.literal('done') }).strict(),
  z.object({ type: z.literal('error'), error: z.string().min(1).max(240) }).strict(),
]);

export function withinMessageLimit(value: unknown, bytes: number) {
  return typeof value === 'string' && value.length <= bytes && Buffer.byteLength(value) <= bytes;
}
