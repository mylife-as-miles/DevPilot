import type { Connection } from '@relate/relate';
import { CODE_RESULTS, type CodeMode } from '../../shared/code-intelligence';
import type { ProjectMemory } from '../../shared/intelligence';
import type { GraphScope } from './graph';
import type { SemanticQuery } from './code-semantic-graph';
import { digest, safeText } from './scope';

const MAX_MEMORY_SYMBOLS = 16;
export type SymbolMemoryAnchors = { symbols: string[] } | { paths: string[] };

/** The caller holds the database owner's write transaction for the memory save. */
export async function linkMemorySymbols(db: Connection, scope: GraphScope, memoryId: string, ids: readonly string[],
    mode: CodeMode = 'committed'): Promise<void> {
  if (!ids.length) return;
  const symbols = [...new Set(ids)];
  if (symbols.length > MAX_MEMORY_SYMBOLS || symbols.some(id => safeText(id, 180) !== id)) {
    throw new Error('A related memory symbol is invalid or exceeds the link limit.');
  }
  if (mode !== 'effective' && mode !== 'committed') throw new Error('That memory needs a valid codebase mode.');
  const [memory] = (await db.queryAsync(`
    MATCH (m:Memory {id:$id}) RETURN m.scope AS scope, m.branchKey AS branch, m.worktree AS worktree`,
  { id: memoryId })).rows as unknown as { scope: ProjectMemory['scope']; branch: string; worktree: string }[];
  const applicable = memory?.scope === 'project' || memory?.branch === scope.branchKey &&
    (memory.scope === 'branch' || memory.scope === 'worktree' && memory.worktree === scope.worktree);
  if (!applicable) {
    throw new Error('That memory is outside the current project scope.');
  }
  if (mode === 'effective' && memory.scope !== 'worktree') {
    throw new Error('That memory needs worktree scope to link symbols from effective code.');
  }
  const scopeId = digest(scope.branchKey, scope.worktree);
  const [index] = (await db.queryAsync('MATCH (v:SemanticView {id:$id}) RETURN v.active AS active',
    { id: digest(scopeId, mode) })).rows;
  if (!scope.commit || typeof index?.active !== 'string' || !index.active) {
    throw new Error('That memory needs a current codebase index before linking symbols.');
  }
  const known = (await db.queryAsync(`
    UNWIND $symbols AS symbol
    MATCH (:SemanticIdentity {id:symbol})<-[:REPRESENTS]-(:SemanticDeclaration)<-[:DECLARES_SEMANTIC]-(:SemanticArtifact)
      <-[:USES_ARTIFACT]-(:SemanticEntry)<-[:HAS_SEMANTIC_ENTRY]-(:SemanticGeneration {
        id:$generation, scopeId:$scopeId, mode:$mode, commit:$commit, state:'published'})
    RETURN DISTINCT symbol AS id`, { generation: index.active, scopeId, mode, commit: scope.commit, symbols })).rows;
  if (known.length !== symbols.length) throw new Error('A related memory symbol is missing from the current codebase index.');

  const existing = await memorySymbolIds(db, memoryId);
  if (new Set([...existing, ...symbols]).size > MAX_MEMORY_SYMBOLS) throw new Error('That memory already has too many symbol links.');
  await db.queryAsync(`
    MATCH (m:Memory {id:$id}) UNWIND $symbols AS symbol MATCH (i:SemanticIdentity {id:symbol})
    MERGE (m)-[:RELATES_TO_SYMBOL]->(i)`, { id: memoryId, symbols });
}

export async function memorySymbolIds(db: Connection, memoryId: string): Promise<string[]> {
  const rows = (await db.queryAsync(`
    MATCH (:Memory {id:$id})-[:RELATES_TO_SYMBOL]->(i:SemanticIdentity) RETURN DISTINCT i.id AS id LIMIT $limit`,
  { id: memoryId, limit: MAX_MEMORY_SYMBOLS + 1 })).rows as unknown as { id: string }[];
  return rows.map(row => row.id);
}

/** Run after the corresponding memory links have been deleted. */
export async function pruneOrphanMemorySymbols(db: Connection, ids?: string[]): Promise<void> {
  if (ids && !ids.length) return;
  const identities = ids ? 'UNWIND $ids AS id MATCH (i:SemanticIdentity {id:id})' : 'MATCH (i:SemanticIdentity)';
  await db.queryAsync(`
    ${identities} OPTIONAL MATCH (i)--(remaining)
    WITH i, count(remaining) AS uses WHERE uses = 0 DELETE i`, ids ? { ids } : {});
}

export async function symbolLinkedMemoryIds(query: SemanticQuery, memoryScope: string, generation: string,
    filter: SymbolMemoryAnchors): Promise<string[]> {
  const ids = 'symbols' in filter ? filter.symbols : filter.paths.map(path => digest(generation, path));
  if (!ids.length) return [];
  const active = '(:SemanticGeneration {id:$generation, state:\'published\'})';
  const declarations = 'symbols' in filter ? `
    MATCH (i:SemanticIdentity {id:anchor})<-[:REPRESENTS]-(:SemanticDeclaration)<-[:DECLARES_SEMANTIC]-(:SemanticArtifact)
      <-[:USES_ARTIFACT]-(:SemanticEntry)<-[:HAS_SEMANTIC_ENTRY]-${active}` : `
    MATCH ${active}-[:HAS_SEMANTIC_ENTRY]->(:SemanticEntry {id:anchor})-[:USES_ARTIFACT]->(:SemanticArtifact)
      -[:DECLARES_SEMANTIC]->(:SemanticDeclaration)-[:REPRESENTS]->(i:SemanticIdentity)`;
  const rows = await query<{ id: string }>(`
    UNWIND $ids AS anchor ${declarations}
    MATCH (i)<-[:RELATES_TO_SYMBOL]-(m:Memory)
    WHERE ${memoryScope} AND m.lifecycle = 'active' AND m.verification <> 'disputed'
    RETURN DISTINCT m.id AS id, m.updatedAt AS updatedAt ORDER BY updatedAt DESC, id LIMIT $limit`,
  { ids: ids.slice(0, CODE_RESULTS), generation, limit: CODE_RESULTS });
  return rows.map(row => row.id);
}
