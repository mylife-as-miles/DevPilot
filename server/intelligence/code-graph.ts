import type { Connection, ParamValue } from '@relate/relate';
import {
  CODE_SYMBOL_KINDS, MAX_CODE_EDGES, MAX_CODE_FILES, MAX_CODE_FILE_IMPORTS, MAX_CODE_FILE_SYMBOLS, MAX_CODE_RESULTS,
  MAX_CODE_SYMBOLS, type CodeFileFacts, type CodeFileView, type CodeIndexDraft, type CodeIndexSummary, type CodeSymbol,
  type CodeSymbolMatch,
} from '../../shared/codebase';
import type { GraphScope } from './graph';
import { SCHEMA } from './schema';
import { digest, relativeFile, safeText } from './scope';

type Params = Record<string, ParamValue>;
const MAX_CODE_VIEWS = 8;
const ROW_BATCH = 160;
const GIT_OBJECT_ID = /^(?:[a-f\d]{40}|[a-f\d]{64})$/i;
const SYMBOL_FIELDS = 's.name AS name, s.kind AS kind, s.line AS line, s.exported AS exported';
const VIEW_FILES = 'MATCH (:CodeIndex {id:$view})-[:INDEXES_CODE_FILE]->(c:CodeFile)';
const CURRENT_FILES = 'MATCH (:CodeIndex {id:$view, commit:$commit})-[:INDEXES_CODE_FILE]->(c:CodeFile)';

export class CodeGraph {
  private readonly view: string;

  constructor(private db: Connection, private scope: GraphScope) {
    this.view = digest(scope.branchKey, scope.worktree);
  }

  private async query<T>(cypher: string, params: Params = {}): Promise<T[]> {
    return (await this.db.queryAsync(cypher, { ...this.scope, view: this.view, ...params })).rows as unknown as T[];
  }

  private async insert(cypher: string, rows: ParamValue[]) {
    for (let start = 0; start < rows.length; start += ROW_BATCH) {
      await this.query(cypher, { rows: rows.slice(start, start + ROW_BATCH) });
    }
  }

  async status(): Promise<CodeIndexSummary | null> {
    return (await this.query<CodeIndexSummary>(`
      MATCH (i:CodeIndex {id:$view}) RETURN i.commit AS commit, i.fileCount AS files, i.symbolCount AS symbols,
        i.parsed AS parsed, i.indexedAt AS indexedAt`))[0] ?? null;
  }

  async inventory(): Promise<CodeFileFacts[]> {
    const rows = await this.query<Pick<CodeFileFacts, 'path' | 'blob' | 'imports'>>(`
      ${VIEW_FILES} RETURN c.path AS path, c.blob AS blob, c.imports AS imports ORDER BY path LIMIT $limit`, { limit: MAX_CODE_FILES });
    if (!rows.length) return [];
    const files = new Map<string, CodeFileFacts>(rows.map(row => [row.path, { ...row, symbols: [], dependencies: [] }]));
    const symbols = await this.query<CodeSymbol & { path: string }>(`
      ${VIEW_FILES}-[:DECLARES]->(s:CodeSymbol)
      RETURN c.path AS path, ${SYMBOL_FIELDS} ORDER BY path, line, name, kind, exported LIMIT $limit`, { limit: MAX_CODE_SYMBOLS });
    for (const { path, ...symbol } of symbols) files.get(path)?.symbols.push(symbol);
    const dependencies = await this.query<{ source: string; target: string }>(`
      ${VIEW_FILES}-[:IMPORTS]->(target:CodeFile {view:$view})
      RETURN c.path AS source, target.path AS target ORDER BY source, target LIMIT $limit`, { limit: MAX_CODE_EDGES });
    for (const { source, target } of dependencies) files.get(source)?.dependencies.push(target);
    return [...files.values()];
  }

  private checkDraft(draft: CodeIndexDraft) {
    if (draft.commit !== this.scope.commit || !GIT_OBJECT_ID.test(draft.commit) || draft.files.length > MAX_CODE_FILES ||
      !Number.isInteger(draft.parsed) || draft.parsed < 0 || draft.parsed > draft.files.length) throw new Error('Invalid code index snapshot.');
    const paths = new Set(draft.files.map(file => file.path));
    if (paths.size !== draft.files.length) throw new Error('A code index snapshot contains duplicate files.');
    let symbols = 0;
    let imports = 0;
    let edges = 0;
    for (const file of draft.files) {
      if (relativeFile(file.path) !== file.path || !GIT_OBJECT_ID.test(file.blob) || file.symbols.length > MAX_CODE_FILE_SYMBOLS ||
        file.imports.length > MAX_CODE_FILE_IMPORTS || file.dependencies.length > MAX_CODE_FILE_IMPORTS) throw new Error('Invalid code index file.');
      for (const symbol of file.symbols) {
        safeText(symbol.name, 160);
        if (!CODE_SYMBOL_KINDS.includes(symbol.kind) || !Number.isSafeInteger(symbol.line) || symbol.line < 1 ||
          typeof symbol.exported !== 'boolean') throw new Error('Invalid code index symbol.');
      }
      for (const specifier of file.imports) safeText(specifier, 300);
      if (file.dependencies.some(path => !paths.has(path))) throw new Error('A code dependency is outside the indexed snapshot.');
      symbols += file.symbols.length;
      imports += file.imports.length;
      edges += file.dependencies.length;
    }
    if (symbols > MAX_CODE_SYMBOLS || imports > MAX_CODE_EDGES || edges > MAX_CODE_EDGES) throw new Error('The code index exceeds the project graph limits.');
    return symbols;
  }

  async save(draft: CodeIndexDraft): Promise<CodeIndexSummary> {
    const symbols = this.checkDraft(draft);
    const views = await this.query<{ id: string; sequence: number }>(`
      MATCH (i:CodeIndex) RETURN i.id AS id, i.sequence AS sequence ORDER BY sequence, id LIMIT $limit`, { limit: MAX_CODE_VIEWS });
    const retired = views.some(view => view.id === this.view) ? this.view : views.length === MAX_CODE_VIEWS ? views[0].id : undefined;
    const retiredPaths = retired ? await this.remove(retired) : [];
    const indexedAt = Date.now();
    const summary = { commit: draft.commit, files: draft.files.length, symbols, parsed: draft.parsed, indexedAt };
    await this.query(`
      MERGE (p:Project {id:$projectId}) ON CREATE SET p.name = $project, p.createdAt = $indexedAt, p.schemaVersion = $schema
      CREATE (i:CodeIndex {id:$view, commit:$commit, branchKey:$branchKey, worktree:$worktree, fileCount:$files,
        symbolCount:$symbols, parsed:$parsed, indexedAt:$indexedAt, sequence:$sequence})
      CREATE (p)-[:HAS_CODE_INDEX]->(i)`, { ...summary, sequence: (views.at(-1)?.sequence ?? 0) + 1, schema: SCHEMA });
    const ids = new Map(draft.files.map(file => [file.path, this.fileId(file.path)]));
    await this.insert(`
      MATCH (i:CodeIndex {id:$view}) UNWIND $rows AS row
      MERGE (f:File {id:row.path}) SET f.relativePath = row.path, f.basename = last(split(row.path, '/'))
      CREATE (c:CodeFile {id:row.id, view:$view, path:row.path, blob:row.blob, imports:row.imports})
      CREATE (i)-[:INDEXES_CODE_FILE]->(c) CREATE (c)-[:IS_FILE]->(f)`,
    draft.files.map(file => ({ id: ids.get(file.path)!, path: file.path, blob: file.blob, imports: file.imports })));
    await this.insert(`
      UNWIND $rows AS row MATCH (c:CodeFile {id:row.file})
      CREATE (s:CodeSymbol {id:row.id, name:row.name, lookup:row.lookup, kind:row.kind, line:row.line, exported:row.exported})
      CREATE (c)-[:DECLARES]->(s)`,
    draft.files.flatMap(file => file.symbols.map((symbol, index) => ({
      ...symbol, id: digest(ids.get(file.path)!, String(index)), file: ids.get(file.path)!, lookup: symbol.name.normalize('NFKC').toLowerCase(),
    }))));
    await this.insert(`
      UNWIND $rows AS row MATCH (source:CodeFile {id:row.source}), (target:CodeFile {id:row.target})
      CREATE (source)-[:IMPORTS]->(target)`,
    draft.files.flatMap(file => [...new Set(file.dependencies)].map(path => ({ source: ids.get(file.path)!, target: ids.get(path)! }))));
    if (retiredPaths.length) await this.pruneFiles(retiredPaths);
    return summary;
  }

  private fileId(path: string) {
    return digest(this.view, path);
  }

  async symbols(query: string, limit: number): Promise<CodeSymbolMatch[]> {
    if (!query.trim()) return [];
    return this.query<CodeSymbolMatch>(`
      ${CURRENT_FILES}-[:DECLARES]->(s:CodeSymbol) WHERE s.lookup CONTAINS $query
      RETURN c.path AS path, ${SYMBOL_FIELDS}
      ORDER BY CASE WHEN s.lookup = $query THEN 0 WHEN s.lookup STARTS WITH $query THEN 1 ELSE 2 END,
        exported DESC, name, path, line, kind LIMIT $limit`, {
      query: safeText(query, 160).toLowerCase(), limit: Math.max(1, Math.min(MAX_CODE_RESULTS, Math.trunc(limit) || 1)),
    });
  }

  async file(path: string, memoryScope: string): Promise<CodeFileView | null> {
    if (relativeFile(path) !== path) return null;
    const id = this.fileId(path);
    const [file] = await this.query<{ path: string }>(`${CURRENT_FILES} WHERE c.id = $id RETURN c.path AS path`, { id });
    if (!file) return null;
    const symbols = await this.query<CodeSymbol>(`
      MATCH (:CodeFile {id:$id})-[:DECLARES]->(s:CodeSymbol) RETURN ${SYMBOL_FIELDS}
      ORDER BY line, name, kind, exported LIMIT $limit`, { id, limit: MAX_CODE_FILE_SYMBOLS });
    const dependencies = await this.query<{ path: string }>(`
      MATCH (:CodeFile {id:$id})-[:IMPORTS]->(c:CodeFile {view:$view}) RETURN c.path AS path ORDER BY path LIMIT $limit`,
    { id, limit: MAX_CODE_RESULTS });
    const importers = await this.query<{ path: string }>(`
      MATCH (:CodeFile {id:$id})<-[:IMPORTS]-(c:CodeFile {view:$view}) RETURN c.path AS path ORDER BY path LIMIT $limit`,
    { id, limit: MAX_CODE_RESULTS });
    const memoryIds = new Set<string>();
    for (const pattern of ['<-[:RELATES_TO]-(m:Memory)', '<-[:MODIFIED]-(:Task)-[:PRODUCED_MEMORY]->(m:Memory)']) {
      const rows = await this.query<{ id: string }>(`
        MATCH (:CodeFile {id:$id})-[:IS_FILE]->(:File)${pattern}
        WHERE ${memoryScope} AND m.lifecycle = 'active' AND m.verification <> 'disputed'
        RETURN DISTINCT m.id AS id, m.updatedAt AS updatedAt ORDER BY updatedAt DESC, id LIMIT $limit`,
      { id, limit: MAX_CODE_RESULTS });
      for (const row of rows) memoryIds.add(row.id);
    }
    return { path, symbols, dependencies: dependencies.map(row => row.path), importers: importers.map(row => row.path),
      memoryIds: [...memoryIds].slice(0, MAX_CODE_RESULTS) };
  }

  private async remove(view: string) {
    const paths = await this.query<{ path: string }>(`${VIEW_FILES} RETURN c.path AS path LIMIT $limit`, { view, limit: MAX_CODE_FILES });
    await this.query(`${VIEW_FILES}-[:DECLARES]->(s:CodeSymbol) DETACH DELETE s`, { view });
    await this.query(`${VIEW_FILES} DETACH DELETE c`, { view });
    await this.query('MATCH (i:CodeIndex {id:$view}) DETACH DELETE i', { view });
    return paths.map(row => row.path);
  }

  async pruneFiles(paths?: string[]) {
    const files = paths ? 'UNWIND $paths AS path MATCH (f:File {id:path})' : 'MATCH (f:File)';
    await this.query(`
      ${files} OPTIONAL MATCH (f)--(remaining)
      WITH f, count(remaining) AS uses WHERE uses = 0 DELETE f`, paths ? { paths } : {});
  }

  async clear(): Promise<null> {
    const paths = await this.remove(this.view);
    if (paths.length) await this.pruneFiles(paths);
    return null;
  }
}
