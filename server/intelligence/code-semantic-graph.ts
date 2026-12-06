import type { Connection, ParamValue } from '@relate/relate';
import {
  CODE_BATCH_BYTES, CODE_BATCH_FILES, CODE_LANGUAGES, CODE_MAX_FILE_BYTES, CODE_MAX_FILES, CODE_MAX_SOURCE_BYTES,
  CODE_RELATIONS, SEMANTIC_KINDS, type CodeGenerationSummary, type CodeManifest, type CodeMode, type CodePosition,
  type CodePublication, type CodeSemanticRequest, type CodeSemanticResult, type CodeStageRequest, type SemanticFile,
} from '../../shared/code-intelligence';
import type { GraphScope } from './graph';
import { SemanticReader, type ReadRequest } from './code-semantic-read';
import { digest, relativeFile, safeText } from './scope';

export type SemanticQuery = <T>(cypher: string, params?: Record<string, ParamValue>) => Promise<T[]>;
export type GenerationState = 'staging' | 'published' | 'revoked';

interface Staged {
  id: string;
  view: string;
  state: GenerationState;
  mode: CodeMode;
  commit: string;
  files: number;
  bytes: number;
  metadata: number;
  symbols: number;
  edges: number;
  unresolved: number;
  reused: number;
  languages: SemanticFile['language'][];
  limited: boolean;
  manifest: string;
  summary: string | null;
}

const MAX_VIEWS = 16;
const MAX_GENERATIONS = 36;
const MAX_METADATA = 48 * 1024 * 1024;
const PROJECT_METADATA = 256 * 1024 * 1024;
const COLLECT_FILES = 12;
const ROW_BATCH = 128;
const ID = /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;
const COMMIT = /^[a-f\d]{40}(?:[a-f\d]{24})?$/i;

function count(n: number, max = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(n) && n >= 0 && n <= max;
}

function position(value: CodePosition) {
  if (!count(value.line) || !value.line || !count(value.column) || !value.column) throw new Error('Invalid code position.');
}

function filePath(path: string) {
  if (relativeFile(path) !== path) throw new Error('Invalid code index path.');
}

function validateFile(file: SemanticFile) {
  filePath(file.path);
  safeText(file.contentId, 180);
  if (!count(file.bytes, CODE_MAX_FILE_BYTES) || !CODE_LANGUAGES.includes(file.language) ||
      !['committed', 'staged', 'working_tree'].includes(file.layer) || !count(file.diagnostics) ||
      typeof file.test !== 'boolean' || file.limited !== undefined && typeof file.limited !== 'boolean') throw new Error('Invalid code index file.');
  for (const symbol of file.symbols) {
    safeText(symbol.id, 180);
    safeText(symbol.revision, 180);
    safeText(symbol.name, 180);
    safeText(symbol.qualifiedName, 260);
    if (symbol.parent) safeText(symbol.parent, 180);
    if (symbol.signature) safeText(symbol.signature, 500);
    position(symbol);
    position({ line: symbol.endLine, column: symbol.endColumn });
    if (!SEMANTIC_KINDS.includes(symbol.kind) || typeof symbol.exported !== 'boolean' ||
        symbol.visibility && !['public', 'protected', 'private'].includes(symbol.visibility)) throw new Error('Invalid indexed declaration.');
  }
  for (const relation of file.relations) {
    position(relation);
    safeText(relation.to, 180);
    safeText(relation.from, 180);
    if (!CODE_RELATIONS.includes(relation.kind)) throw new Error('Invalid indexed code relation.');
  }
  for (const item of file.imports) {
    position(item);
    safeText(item.specifier, 300);
    if (item.target !== undefined) filePath(item.target);
    if (!['internal', 'workspace', 'external', 'unresolved', 'dynamic'].includes(item.kind) ||
        typeof item.typeOnly !== 'boolean' || typeof item.reexport !== 'boolean') throw new Error('Invalid indexed import.');
  }
  for (const item of file.unresolvedCalls) position(item);
}

export class SemanticGraph {
  private readonly scopeId: string;
  private readonly query: SemanticQuery;

  constructor(db: Connection, private scope: GraphScope, private memoryScope: string) {
    this.scopeId = digest(scope.branchKey, scope.worktree);
    this.query = async <T>(cypher: string, params: Record<string, ParamValue> = {}) =>
      (await db.queryAsync(cypher, { ...scope, scopeId: this.scopeId, ...params })).rows as unknown as T[];
  }

  private viewId(mode: CodeMode) {
    if (mode !== 'committed' && mode !== 'effective') throw new Error('Invalid code index mode.');
    return digest(this.scopeId, mode);
  }

  async maintain() {
    const [garbage] = await this.query<{ id: string }>(`
      MATCH (g:SemanticGeneration {state:'revoked'}) RETURN g.id AS id ORDER BY g.startedAt, id LIMIT 1`);
    if (garbage) await this.collectGeneration(garbage.id);
  }

  async write(request: CodeStageRequest | Extract<CodeSemanticRequest, { type: 'code.semanticClear' }>): Promise<CodeSemanticResult> {
    if ('generation' in request && !ID.test(request.generation)) throw new Error('Invalid code index generation.');
    switch (request.type) {
      case 'code.stage': return this.stage(request.generation, request.manifest);
      case 'code.batch': return this.batch(request.generation, request.files);
      case 'code.publish': return this.publish(request.generation, request.files);
      case 'code.abort': return this.abort(request.generation);
      case 'code.collect': return this.collect(request.generation);
      case 'code.semanticClear': return this.clear(request.mode);
    }
  }

  async read(request: ReadRequest): Promise<CodeSemanticResult> {
    const view = await this.view(this.viewId(request.mode));
    if (!view?.active) return null;
    const [row] = await this.query<{ summary: string }>(`
      MATCH (g:SemanticGeneration {id:$id, scopeId:$scopeId, state:'published'}) RETURN g.summary AS summary`, { id: view.active });
    if (!row) return null;
    const summary = JSON.parse(row.summary) as CodeGenerationSummary;
    if (request.type === 'code.semanticStatus') return summary;
    if (summary.commit !== this.scope.commit) return null;
    return new SemanticReader(this.query, summary, this.memoryScope).read(request);
  }

  private async generation(id: string) {
    return (await this.query<Staged>(`
      MATCH (g:SemanticGeneration {id:$id, scopeId:$scopeId})
      RETURN g.id AS id, g.view AS view, g.mode AS mode, g.commit AS commit, g.state AS state, g.files AS files,
        g.bytes AS bytes, g.metadata AS metadata, g.symbols AS symbols, g.edges AS edges, g.unresolved AS unresolved,
        g.reused AS reused, g.languages AS languages, g.limited AS limited, g.manifest AS manifest, g.summary AS summary`, { id }))[0];
  }

  private async building(id: string) {
    const row = await this.generation(id);
    if (row?.state !== 'staging' || row.commit !== this.scope.commit) throw new Error('This code index build is no longer current.');
    return row;
  }

  private async view(id: string) {
    return (await this.query<{ id: string; active: string; pending: string }>(`
      MATCH (v:SemanticView {id:$id}) RETURN v.id AS id, v.active AS active, v.pending AS pending`, { id }))[0];
  }

  private async stage(id: string, manifest: CodeManifest) {
    if (!COMMIT.test(manifest.commit) || manifest.commit !== this.scope.commit || typeof manifest.complete !== 'boolean' ||
        !count(manifest.fileCount, CODE_MAX_FILES) || !count(manifest.sourceBytes, CODE_MAX_SOURCE_BYTES) ||
        !count(manifest.changeCount) || Object.keys(manifest.excluded).length > 64) throw new Error('Invalid code index manifest.');
    safeText(manifest.fingerprint, 180);
    if (manifest.rulesKey && !/^[a-f\d]{64}$/.test(manifest.rulesKey)) throw new Error('Invalid code indexing rules.');
    for (const [key, value] of Object.entries(manifest.excluded)) {
      safeText(key, 80);
      if (!count(value)) throw new Error('Invalid code exclusion count.');
    }
    if (!Array.isArray(manifest.changes) || manifest.changes.length > 240 || manifest.changes.length > manifest.changeCount) {
      throw new Error('Invalid code change manifest.');
    }
    for (const change of manifest.changes) {
      filePath(change.path);
      if (change.previousPath) filePath(change.previousPath);
      const allowed = ['added', 'modified', 'deleted', 'renamed'];
      if (change.staged && !allowed.includes(change.staged) || change.working && !allowed.includes(change.working)) {
        throw new Error('Invalid code change state.');
      }
    }
    const view = this.viewId(manifest.mode);
    const previous = await this.view(view);
    const [budget] = await this.query<{ total: number }>('MATCH (g:SemanticGeneration) RETURN count(g) AS total');
    if (budget.total >= MAX_GENERATIONS) throw new Error('The project has too many retained code generations.');
    let retired = previous?.pending || undefined;
    if (!previous) {
      const [views] = await this.query<{ total: number }>('MATCH (v:SemanticView) RETURN count(v) AS total');
      if (views.total >= MAX_VIEWS) {
        const [old] = await this.query<{ id: string; active: string }>(`
          MATCH (v:SemanticView {pending:''}) RETURN v.id AS id, v.active AS active ORDER BY v.updatedAt, id LIMIT 1`);
        if (!old) throw new Error('All code views are indexing. Try again shortly.');
        retired = old.active || undefined;
        await this.query('MATCH (v:SemanticView {id:$id}) DELETE v', { id: old.id });
      }
    }
    if (retired) await this.revoke(retired);
    if (!retired) {
      const [garbage] = await this.query<{ id: string }>(`
        MATCH (g:SemanticGeneration {scopeId:$scopeId, state:'revoked'}) RETURN g.id AS id ORDER BY g.startedAt, id LIMIT 1`);
      retired = garbage?.id;
    }
    await this.query(`
      MERGE (v:SemanticView {id:$view}) ON CREATE SET v.active = ''
      SET v.pending = $id, v.updatedAt = $now
      CREATE (g:SemanticGeneration {id:$id, view:$view, scopeId:$scopeId, mode:$mode, commit:$commit,
        state:'staging', startedAt:$now, manifest:$manifest, files:0, bytes:0, metadata:0, symbols:0, edges:0,
        unresolved:0, reused:0, languages:[], limited:false})`,
    { id, view, mode: manifest.mode, now: Date.now(), manifest: JSON.stringify(manifest) });
    return retired ? { retired } : {};
  }

  private async insert(cypher: string, rows: ParamValue[]) {
    for (let start = 0; start < rows.length; start += ROW_BATCH) {
      await this.query(cypher, { rows: rows.slice(start, start + ROW_BATCH) });
    }
  }

  private async batch(id: string, files: SemanticFile[]): Promise<null> {
    if (!files.length || files.length > CODE_BATCH_FILES || Buffer.byteLength(JSON.stringify(files)) > CODE_BATCH_BYTES) {
      throw new Error('The code graph batch exceeds its limit.');
    }
    const generation = await this.building(id);
    if (new Set(files.map(file => file.path)).size !== files.length) throw new Error('The code graph batch repeats a file.');
    const prepared = files.map(file => {
      validateFile(file);
      if (generation.mode === 'committed' && file.layer !== 'committed') throw new Error('Invalid committed code layer.');
      const { layer: _layer, relations, ...facts } = file;
      const payload = JSON.stringify(facts);
      // Sites persist as native graph relationships. Copying their string IDs and locations into
      // the file payload also would charge and store the same information twice.
      const artifact = digest(payload, JSON.stringify(relations));
      return { file, payload, artifact, entry: digest(id, file.path), metadata: Buffer.byteLength(payload) + relations.length * 48 };
    });
    const entries = await this.query<{ entry: string; artifact: string; layer: string }>(`
      UNWIND $ids AS id MATCH (e:SemanticEntry {id:id})-[:USES_ARTIFACT]->(a:SemanticArtifact)
      RETURN e.id AS entry, a.id AS artifact, e.layer AS layer`, { ids: prepared.map(row => row.entry) });
    const byEntry = new Map(entries.map(row => [row.entry, row]));
    const fresh = prepared.filter(row => {
      const prior = byEntry.get(row.entry);
      if (!prior) return true;
      if (prior.artifact !== row.artifact || prior.layer !== row.file.layer) throw new Error('This code generation already contains another revision of that file.');
      return false;
    });
    if (!fresh.length) return null;
    const manifest = JSON.parse(generation.manifest) as CodeManifest;
    const bytes = generation.bytes + fresh.reduce((sum, row) => sum + row.file.bytes, 0);
    const addedMetadata = fresh.reduce((sum, row) => sum + row.metadata, 0);
    const [budget] = await this.query<{ metadata: number }>('MATCH (g:SemanticGeneration) RETURN sum(g.metadata) AS metadata');
    if (generation.files + fresh.length > manifest.fileCount || bytes > manifest.sourceBytes) {
      throw new Error('The code generation exceeded its declared manifest.');
    }
    if (generation.metadata + addedMetadata > MAX_METADATA || budget.metadata + addedMetadata > PROJECT_METADATA) {
      throw new Error('The code generation exceeds the project metadata budget. Index fewer directories.');
    }
    const cached = await this.query<{ id: string }>(`
      UNWIND $ids AS id MATCH (a:SemanticArtifact {id:id}) RETURN a.id AS id`, { ids: fresh.map(row => row.artifact) });
    const reused = new Set(cached.map(row => row.id));
    const artifacts = fresh.filter(row => !reused.has(row.artifact));
    await this.insert(`UNWIND $rows AS row CREATE (:SemanticArtifact {id:row.id, payload:row.payload})`,
      artifacts.map(row => ({ id: row.artifact, payload: row.payload })));
    await this.insert(`
      UNWIND $rows AS row MATCH (g:SemanticGeneration {id:row.generation}), (a:SemanticArtifact {id:row.artifact})
      MERGE (f:File {id:row.path}) SET f.relativePath = row.path, f.basename = last(split(row.path, '/'))
      CREATE (e:SemanticEntry {id:row.id, path:row.path, layer:row.layer, language:row.language, test:row.test,
        metadata:row.metadata, unresolved:row.unresolved})
      CREATE (g)-[:HAS_SEMANTIC_ENTRY]->(e) CREATE (e)-[:USES_ARTIFACT]->(a) CREATE (e)-[:ANCHORS_FILE]->(f)`,
    fresh.map(({ file, entry, artifact, metadata }) => ({ generation: id, artifact, id: entry, path: file.path,
      layer: file.layer, language: file.language, test: file.test, metadata, unresolved: file.unresolvedCalls.length })));
    await this.insert(`
      UNWIND $rows AS row MATCH (a:SemanticArtifact {id:row.artifact})
      MERGE (i:SemanticIdentity {id:row.id})
      CREATE (d:SemanticDeclaration {name:row.name, lookup:row.lookup, line:row.line, column:row.column,
        exported:row.exported, payload:row.payload})
      CREATE (a)-[:DECLARES_SEMANTIC]->(d) CREATE (d)-[:REPRESENTS]->(i)`,
    artifacts.flatMap(({ file, artifact }) => file.symbols.map(symbol => ({ artifact, id: symbol.id, name: symbol.name,
      lookup: (symbol.name + ' ' + symbol.qualifiedName).normalize('NFKC').toLowerCase(),
      line: symbol.line, column: symbol.column, exported: symbol.exported, payload: JSON.stringify(symbol) }))));
    await this.insert(`
      UNWIND $rows AS row MATCH (a:SemanticArtifact {id:row.artifact})
      MERGE (source:SemanticIdentity {id:row.from}) MERGE (target:SemanticIdentity {id:row.to})
      CREATE (s:SemanticSite {kind:row.kind, line:row.line, column:row.column})
      CREATE (a)-[:OBSERVED_SITE]->(s) CREATE (s)-[:SITE_FROM]->(source) CREATE (s)-[:SITE_TO]->(target)`,
    artifacts.flatMap(({ file, artifact }) => file.relations.map(relation => ({ artifact, ...relation }))));
    await this.insert(`
      UNWIND $rows AS row MATCH (a:SemanticArtifact {id:row.artifact})
      CREATE (i:SemanticImport {target:row.target, kind:row.kind, line:row.line, column:row.column, typeOnly:row.typeOnly, reexport:row.reexport})
      CREATE (a)-[:OBSERVED_IMPORT]->(i)`,
    artifacts.flatMap(({ file, artifact }) => file.imports.filter(item => item.target &&
      (item.kind === 'internal' || item.kind === 'workspace')).map(item => ({ ...item, target: item.target!, artifact }))));
    await this.query(`
      MATCH (g:SemanticGeneration {id:$id})
      SET g.files = $files, g.bytes = $bytes, g.metadata = $metadata, g.symbols = $symbols, g.edges = $edges,
        g.unresolved = $unresolved, g.reused = $reused, g.languages = $languages, g.limited = $limited`, {
      id, files: generation.files + fresh.length, bytes, metadata: generation.metadata + addedMetadata,
      symbols: generation.symbols + fresh.reduce((total, row) => total + row.file.symbols.length, 0),
      edges: generation.edges + fresh.reduce((total, { file }) => total + file.relations.length +
        file.imports.filter(item => item.target && (item.kind === 'internal' || item.kind === 'workspace')).length, 0),
      unresolved: generation.unresolved + fresh.reduce((total, { file }) => total + file.unresolvedCalls.length, 0),
      reused: generation.reused + reused.size,
      languages: [...new Set([...generation.languages, ...fresh.map(row => row.file.language)])].sort(),
      limited: generation.limited || fresh.some(row => row.file.limited),
    });
    return null;
  }

  private async publish(id: string, files: number): Promise<CodePublication> {
    const prior = await this.generation(id);
    if (prior?.state === 'published' && prior.summary && prior.commit === this.scope.commit && prior.files === files) {
      return { index: JSON.parse(prior.summary) as CodeGenerationSummary };
    }
    const g = await this.building(id);
    const manifest = JSON.parse(g.manifest) as CodeManifest;
    const view = await this.view(g.view);
    if (view?.pending !== id || files !== manifest.fileCount || files !== g.files || g.bytes !== manifest.sourceBytes) {
      throw new Error('The code generation is incomplete.');
    }
    const retired = view.active || undefined;
    if (retired) await this.revoke(retired);
    const index: CodeGenerationSummary = {
      generation: id, mode: g.mode, commit: g.commit, fingerprint: manifest.fingerprint, rulesKey: manifest.rulesKey,
      complete: manifest.complete && !g.limited,
      files, symbols: g.symbols, parsed: files, reused: g.reused, edges: g.edges, unresolved: g.unresolved,
      indexedAt: Date.now(), changes: manifest.changeCount, changeDetails: manifest.changes, excluded: manifest.excluded, languages: g.languages,
    };
    await this.query(`
      MATCH (v:SemanticView {id:$view}), (g:SemanticGeneration {id:$id})
      SET v.active = $id, v.pending = '', v.updatedAt = $now, g.state = 'published', g.summary = $summary`,
    { view: g.view, id, now: index.indexedAt, summary: JSON.stringify(index) });
    return retired ? { index, retired } : { index };
  }

  private async revoke(id: string) {
    await this.query("MATCH (g:SemanticGeneration {id:$id}) SET g.state = 'revoked'", { id });
  }

  private async abort(id: string): Promise<null> {
    const row = await this.generation(id);
    if (row?.state !== 'staging') return null;
    await this.revoke(id);
    await this.query("MATCH (v:SemanticView {id:$view, pending:$id}) SET v.pending = ''", { view: row.view, id });
    return null;
  }

  private async clear(mode: CodeMode) {
    const view = await this.view(this.viewId(mode));
    if (!view) return {};
    if (view.active) await this.revoke(view.active);
    if (view.pending) await this.revoke(view.pending);
    await this.query('MATCH (v:SemanticView {id:$id}) DELETE v', { id: view.id });
    const retired = view.active || view.pending;
    return retired ? { retired } : {};
  }

  private async collect(id: string) {
    const row = await this.generation(id);
    if (row?.state !== 'revoked') return { more: false };
    return this.collectGeneration(id);
  }

  private async collectGeneration(id: string) {
    const entries = await this.query<{ id: string; path: string; artifact: string; metadata: number }>(`
      MATCH (:SemanticGeneration {id:$id, state:'revoked'})-[:HAS_SEMANTIC_ENTRY]->(e:SemanticEntry)-[:USES_ARTIFACT]->(a:SemanticArtifact)
      RETURN e.id AS id, e.path AS path, a.id AS artifact, e.metadata AS metadata LIMIT $limit`, { id, limit: COLLECT_FILES + 1 });
    const chunk = entries.slice(0, COLLECT_FILES);
    if (chunk.length) {
      await this.query(`UNWIND $ids AS id MATCH (e:SemanticEntry {id:id}) DETACH DELETE e`, { ids: chunk.map(row => row.id) });
      const unshared = await this.query<{ id: string }>(`
        UNWIND $ids AS id MATCH (a:SemanticArtifact {id:id}) OPTIONAL MATCH (a)<-[:USES_ARTIFACT]-(e:SemanticEntry)
        WITH a, count(e) AS uses WHERE uses = 0 RETURN DISTINCT a.id AS id`, { ids: chunk.map(row => row.artifact) });
      if (unshared.length) await this.collectArtifacts(unshared.map(row => row.id));
      await this.query(`
        UNWIND $paths AS path MATCH (f:File {id:path}) OPTIONAL MATCH (f)--(related)
        WITH f, count(related) AS uses WHERE uses = 0 DELETE f`, { paths: chunk.map(row => row.path) });
    }
    const more = entries.length > COLLECT_FILES;
    if (more) await this.query('MATCH (g:SemanticGeneration {id:$id}) SET g.metadata = g.metadata - $bytes',
      { id, bytes: chunk.reduce((sum, row) => sum + row.metadata, 0) });
    else await this.query("MATCH (g:SemanticGeneration {id:$id, state:'revoked'}) DELETE g", { id });
    return { more };
  }

  private async collectArtifacts(ids: string[]) {
    const identities = await this.query<{ id: string }>(`
      UNWIND $ids AS id MATCH (:SemanticArtifact {id:id})--()--(i:SemanticIdentity) RETURN DISTINCT i.id AS id`, { ids });
    for (const [edge, label] of [['DECLARES_SEMANTIC', 'SemanticDeclaration'], ['OBSERVED_SITE', 'SemanticSite'],
      ['OBSERVED_IMPORT', 'SemanticImport']] as const) {
      await this.query(`UNWIND $ids AS id MATCH (:SemanticArtifact {id:id})-[:${edge}]->(n:${label}) DETACH DELETE n`, { ids });
    }
    await this.query('UNWIND $ids AS id MATCH (a:SemanticArtifact {id:id}) DELETE a', { ids });
    await this.insert(`
      UNWIND $rows AS id MATCH (i:SemanticIdentity {id:id}) OPTIONAL MATCH (i)--(site)
      WITH i, count(site) AS uses WHERE uses = 0 DELETE i`, identities.map(row => row.id));
  }
}
