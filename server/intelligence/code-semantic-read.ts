import {
  CODE_DEPTH, CODE_RELATIONS, CODE_RESULTS, type CodeExplore, type CodeFileInspection, type CodeGenerationSummary,
  type CodeImpactResult, type CodeLayer, type CodeNode, type CodePath, type CodePosition, type CodeSemanticRequest,
  type CodeSemanticResult, type CodeSymbolResult, type SemanticFile, type SemanticSymbol,
} from '../../shared/code-intelligence';
import type { SemanticQuery } from './code-semantic-graph';
import { symbolLinkedMemoryIds, type SymbolMemoryAnchors } from './code-symbol-memory';
import { digest, relativeFile, safeText } from './scope';

export type ReadRequest = Exclude<Extract<CodeSemanticRequest, { mode: unknown }>, { type: 'code.semanticClear' }>;

type Node = CodeNode & { test: boolean; unresolved: number };
type Neighbor = Node & CodePosition & { origin: string; via: string };
type StoredSymbol = { payload: string; path: string; layer: CodeLayer; language: SemanticFile['language']; test: boolean; unresolved: number };
type Visited = { key: string; path: CodePath };

const GEN = '(g:SemanticGeneration {id:$generation, state:\'published\'})';
const ENTRIES = `${GEN}-[:HAS_SEMANTIC_ENTRY]->(e:SemanticEntry)`;
const SYMBOLS = `${ENTRIES}-[:USES_ARTIFACT]->(:SemanticArtifact)-[:DECLARES_SEMANTIC]->(d:SemanticDeclaration)`;
const SYMBOL_FIELDS = 'd.payload AS payload, e.path AS path, e.layer AS layer, e.language AS language, e.test AS test, e.unresolved AS unresolved';
const EDGE_LIMIT = CODE_RESULTS * 8;

function bounded(value: number | undefined, fallback: number, max: number) {
  return Number.isFinite(value) ? Math.min(max, Math.max(1, Math.trunc(value!))) : fallback;
}

function symbolResult(row: StoredSymbol): CodeSymbolResult {
  return { ...(JSON.parse(row.payload) as SemanticSymbol), path: row.path, layer: row.layer, language: row.language };
}

function node(value: CodeNode): CodeNode {
  const { path, id, name, layer } = value;
  return { path, layer, ...(id ? { id } : {}), ...(name ? { name } : {}) };
}

export class SemanticReader {
  constructor(private query: SemanticQuery, private index: CodeGenerationSummary, private memoryScope: string) {}

  async read(request: ReadRequest): Promise<CodeSemanticResult> {
    switch (request.type) {
      case 'code.semanticStatus': return this.index;
      case 'code.semanticSearch': return this.search(request.query, request.limit);
      case 'code.inspect': return this.file(request.path);
      case 'code.symbol': {
        const row = await this.symbol(request.id);
        return { index: this.index, symbol: row ? symbolResult(row) : null,
          memoryIds: row ? await this.memories([row.path], { symbols: [request.id] }) : [] };
      }
      case 'code.impact': return this.impact(request.options);
    }
  }

  private async search(text: string, limit: number): Promise<CodeSymbolResult[]> {
    if (!text.trim()) return [];
    const query = safeText(text, 160).toLowerCase();
    const rows = await this.query<StoredSymbol>(`
      MATCH ${SYMBOLS} WHERE d.lookup CONTAINS $query
      RETURN ${SYMBOL_FIELDS} ORDER BY CASE WHEN toLower(d.name) = $query THEN 0
        WHEN toLower(d.name) STARTS WITH $query THEN 1 ELSE 2 END,
        d.exported DESC, d.name, path, d.line, d.column LIMIT $limit`,
    { generation: this.index.generation, query, limit: bounded(limit, 20, CODE_RESULTS) });
    return rows.map(symbolResult);
  }

  private async symbol(id: string): Promise<StoredSymbol | undefined> {
    safeText(id, 180);
    return (await this.query<StoredSymbol>(`
      MATCH ${SYMBOLS}-[:REPRESENTS]->(:SemanticIdentity {id:$id})
      RETURN ${SYMBOL_FIELDS} ORDER BY path, d.line, d.column LIMIT 1`, { generation: this.index.generation, id }))[0];
  }

  private async file(path: string): Promise<CodeFileInspection | null> {
    if (relativeFile(path) !== path) return null;
    const params = { generation: this.index.generation, entry: digest(this.index.generation, path), path };
    const [row] = await this.query<{ payload: string; layer: CodeLayer }>(`
      MATCH ${ENTRIES}-[:USES_ARTIFACT]->(a:SemanticArtifact) WHERE e.id = $entry
      RETURN a.payload AS payload, e.layer AS layer`, params);
    if (!row) return null;
    const importers = await this.query<{ path: string }>(`
      MATCH ${ENTRIES}-[:USES_ARTIFACT]->(:SemanticArtifact)-[:OBSERVED_IMPORT]->(:SemanticImport {target:$path})
      RETURN DISTINCT e.path AS path ORDER BY path LIMIT $limit`, { ...params, limit: CODE_RESULTS });
    const { contentId, bytes, language, symbols, imports, unresolvedCalls, diagnostics, test } = JSON.parse(row.payload) as SemanticFile;
    return { file: { path, layer: row.layer, contentId, bytes, language }, symbols, imports,
      importers: importers.map(result => result.path), unresolvedCalls, diagnostics, test, memoryIds: await this.memories([path]) };
  }

  private async memories(paths: string[], symbolFilter?: SymbolMemoryAnchors) {
    const direct = symbolFilter ? await symbolLinkedMemoryIds(this.query, this.memoryScope, this.index.generation, symbolFilter) : [];
    const ids = new Set(direct);
    for (const pattern of ['<-[:RELATES_TO]-(m:Memory)', '<-[:MODIFIED]-(:Task)-[:PRODUCED_MEMORY]->(m:Memory)']) {
      const rows = await this.query<{ id: string }>(`
        UNWIND $paths AS path MATCH (:File {id:path})${pattern}
        WHERE ${this.memoryScope} AND m.lifecycle = 'active' AND m.verification <> 'disputed'
        RETURN DISTINCT m.id AS id, m.updatedAt AS updatedAt ORDER BY updatedAt DESC, id LIMIT $limit`,
      { paths, limit: CODE_RESULTS });
      for (const row of rows) ids.add(row.id);
    }
    return [...ids].slice(0, CODE_RESULTS);
  }

  private async target(options: CodeExplore): Promise<Node | undefined> {
    if (options.path && options.symbolId) throw new Error('Choose one code impact target.');
    if (options.symbolId) {
      const row = await this.symbol(options.symbolId);
      if (!row) return;
      const { path, layer, id, name } = symbolResult(row);
      return { path, layer, id, name, test: row.test, unresolved: row.unresolved };
    }
    if (!options.path || relativeFile(options.path) !== options.path) return;
    return (await this.query<Node>(`
      MATCH ${ENTRIES} WHERE e.id = $entry
      RETURN e.path AS path, e.layer AS layer, e.test AS test, e.unresolved AS unresolved`,
    { generation: this.index.generation, entry: digest(this.index.generation, options.path) }))[0];
  }

  private async impact(options: CodeExplore): Promise<CodeImpactResult | null> {
    const target = await this.target(options);
    if (!target) return null;
    const maxDepth = bounded(options.depth, 3, CODE_DEPTH);
    const limit = bounded(options.limit, 20, CODE_RESULTS);
    const direction = options.direction ?? 'incoming';
    if (!['incoming', 'outgoing', 'both'].includes(direction)) throw new Error('Choose a valid traversal direction.');
    const kinds = options.kinds ?? [...CODE_RELATIONS];
    if (kinds.some(kind => !CODE_RELATIONS.includes(kind))) throw new Error('Choose valid code relationships.');
    const root = target.id ?? target.path;
    const seen = new Set([root]);
    const paths: CodePath[] = [];
    const tests: CodePath[] = [];
    let frontier: Visited[] = [{ key: root, path: { nodes: [node(target)], via: [], sites: [], confidence: 'static' } }];
    let truncated = false;
    for (let depth = 0; depth <= maxDepth && frontier.length; depth++) {
      const keys = frontier.map(row => row.key);
      const incoming = direction !== 'outgoing' ? await this.neighbors(keys, 'incoming', !!target.id, kinds) : [];
      const outgoing = direction !== 'incoming' ? await this.neighbors(keys, 'outgoing', !!target.id, kinds) : [];
      truncated ||= incoming.length === EDGE_LIMIT || outgoing.length === EDGE_LIMIT;
      const parents = new Map(frontier.map(row => [row.key, row.path]));
      const next: Visited[] = [];
      const steps = [
        ...incoming.map(neighbor => ({ neighbor, direction: 'incoming' as const })),
        ...outgoing.map(neighbor => ({ neighbor, direction: 'outgoing' as const })),
      ];
      for (const { neighbor, direction } of steps) {
        const key = neighbor.id ?? neighbor.path;
        const previous = parents.get(neighbor.origin);
        if (seen.has(key) || !previous) continue;
        if (seen.size > limit || depth === maxDepth) { truncated = true; break; }
        const path: CodePath = { nodes: [...previous.nodes, node(neighbor)], via: [...previous.via, neighbor.via],
          directions: [...(previous.directions ?? []), direction],
          sites: [...previous.sites!, { line: neighbor.line, column: neighbor.column }], confidence: 'static' };
        seen.add(key);
        (neighbor.test ? tests : paths).push(path);
        next.push({ key, path });
      }
      frontier = next;
    }
    const reached = [target, ...[...paths, ...tests].flatMap(path => path.nodes)];
    const files = [...new Set(reached.map(item => item.path))].slice(0, CODE_RESULTS);
    const symbols = [...new Set(reached.flatMap(item => item.id ? [item.id] : []))];
    return { index: this.index, target: node(target), paths, tests,
      memoryIds: await this.memories(files, target.id ? { symbols } : { paths: files }),
      unresolved: target.unresolved, truncated, staticOnly: true };
  }

  private async neighbors(keys: string[], direction: 'incoming' | 'outgoing', symbols: boolean,
      kinds: CodeExplore['kinds']): Promise<Neighbor[]> {
    const incoming = direction === 'incoming';
    const params = { generation: this.index.generation, keys, limit: EDGE_LIMIT };
    if (!symbols) {
      if (incoming) return this.query<Neighbor>(`
        UNWIND $keys AS key
        MATCH (site:SemanticImport {target:key})<-[:OBSERVED_IMPORT]-(:SemanticArtifact)
          <-[:USES_ARTIFACT]-(target:SemanticEntry)<-[:HAS_SEMANTIC_ENTRY]-${GEN}
        RETURN key AS origin, target.path AS path, target.layer AS layer, target.test AS test, target.unresolved AS unresolved,
          'imports' AS via, site.line AS line, site.column AS column ORDER BY origin, path, line, column LIMIT $limit`, params);
      return this.query<Neighbor>(`
        UNWIND $keys AS key
        MATCH ${ENTRIES}-[:USES_ARTIFACT]->(:SemanticArtifact)-[:OBSERVED_IMPORT]->(site:SemanticImport)
        WHERE e.path = key
        MATCH (g)-[:HAS_SEMANTIC_ENTRY]->(target:SemanticEntry) WHERE target.path = site.target
        RETURN key AS origin, target.path AS path, target.layer AS layer, target.test AS test, target.unresolved AS unresolved,
          'imports' AS via, site.line AS line, site.column AS column ORDER BY origin, path, line, column LIMIT $limit`, params);
    }
    const [originEdge, destEdge] = incoming ? ['SITE_TO', 'SITE_FROM'] : ['SITE_FROM', 'SITE_TO'];
    return this.query<Neighbor>(`
      UNWIND $keys AS key
      MATCH (:SemanticIdentity {id:key})<-[:${originEdge}]-(site:SemanticSite)<-[:OBSERVED_SITE]-(:SemanticArtifact)
        <-[:USES_ARTIFACT]-(observed:SemanticEntry)<-[:HAS_SEMANTIC_ENTRY]-${GEN}
      WHERE site.kind IN $kinds
      MATCH (site)-[:${destEdge}]->(identity:SemanticIdentity)<-[:REPRESENTS]-(d:SemanticDeclaration)
        <-[:DECLARES_SEMANTIC]-(:SemanticArtifact)<-[:USES_ARTIFACT]-(target:SemanticEntry)<-[:HAS_SEMANTIC_ENTRY]-(g)
      RETURN key AS origin, target.path AS path, target.layer AS layer, target.test AS test, target.unresolved AS unresolved,
        identity.id AS id, d.name AS name, site.kind AS via, site.line AS line, site.column AS column
      ORDER BY origin, path, id, via, line, column LIMIT $limit`, { ...params, kinds: kinds ?? [] });
  }
}
