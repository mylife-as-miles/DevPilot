import type { Connection, ParamValue } from '@relate/relate';
import type { CodeFileFacts, CodeFileView, CodeIndexDraft, CodeIndexSummary, CodeSymbolMatch } from '../../shared/codebase';
import type { CodeHistoryWindow, CodeMode, CodeSemanticRequest, CodeSemanticResult } from '../../shared/code-intelligence';
import type { MemoryDetail, MemoryEvidence, MemoryInput, MemoryMatch, ProjectMemory } from '../../shared/intelligence';
import { CodeGraph } from './code-graph';
import { CodeHistoryGraph, type CodeHistoryRequest } from './code-history-graph';
import { linkMemorySymbols, memorySymbolIds, pruneOrphanMemorySymbols } from './code-symbol-memory';
import type { HandoverGraphRequest, HandoverGraphResult } from './handover-graph';
import { FailureGraph, type FailureGraphRequest, type FailureGraphResult } from './failure-graph';
import { SemanticGraph } from './code-semantic-graph';
import { digest, visibleText, type ProjectScope } from './scope';
import { RELATE_VERSION, SCHEMA } from './schema';

export interface GraphScope {
  projectId: string;
  project: string;
  branchKey: string;
  branch: string;
  worktree: string;
  commit: string;
}

export function graphScope(scope: ProjectScope): GraphScope {
  return {
    projectId: scope.id, project: visibleText(scope.name), branch: visibleText(scope.branch), commit: scope.commitSha,
    branchKey: scope.branch === 'detached' ? scope.commitSha : digest(scope.branch), worktree: scope.worktree,
  };
}

export interface Draft {
  id: string;
  hash: string;
  kind: MemoryInput['kind'];
  title: string;
  content: string;
  scope: ProjectMemory['scope'];
  files: string[];
  modified: string[];
  related: string[];
  terms: string[];
  task: string;
  taskTitle: string;
  observedAt?: number;
  clearEpoch?: number;
  outcome: string;
  evidence: MemoryEvidence[];
  replaces?: string;
  relatedSymbols?: string[];
  symbolMode?: CodeMode;
}

export type GraphRequest =
  | { type: 'status' }
  | { type: 'clearEpoch' }
  | { type: 'save'; draft: Draft }
  | { type: 'search'; terms: string[]; files: string[]; kinds: string[]; provider: string; limit: number; inactive: boolean }
  | { type: 'detail'; id: string }
  | { type: 'change'; id: string; action: 'confirm' | 'archive' | 'forget' | 'dispute'; evidence?: MemoryEvidence }
  | { type: 'clear'; at?: number }
  | { type: 'code.inventory' }
  | { type: 'code.save'; draft: CodeIndexDraft }
  | { type: 'code.status' }
  | { type: 'code.symbols'; query: string; limit: number }
  | { type: 'code.file'; path: string }
  | { type: 'code.clear' }
  | HandoverGraphRequest
  | FailureGraphRequest
  | CodeSemanticRequest
  | CodeHistoryRequest;

export type SavedMemory = { id: string; disposition: 'created' | 'merged' | 'superseded' };
export type GraphStats = { total: number; providers: string[]; version: string; schema: number };
export type ClearEpoch = { clearEpoch: number };
export type GraphResult = SavedMemory | GraphStats | ClearEpoch | MemoryMatch[] | MemoryDetail |
  CodeFileFacts[] | CodeIndexSummary | CodeSymbolMatch[] | CodeFileView | CodeSemanticResult | CodeHistoryWindow | HandoverGraphResult | FailureGraphResult;

type Params = Record<string, ParamValue>;
const SCOPE = `(m.scope = 'project' OR (m.scope = 'branch' AND m.branchKey = $branchKey)
  OR (m.scope = 'worktree' AND m.worktree = $worktree AND m.branchKey = $branchKey))`;
const ACTIVE = `${SCOPE} AND ($inactive OR m.lifecycle = 'active')
  AND (size($kinds) = 0 OR m.kind IN $kinds) AND ($provider = '' OR $provider IN m.providers)`;
const MEMORY = `m.id AS id, m.kind AS kind, m.title AS title, m.content AS content, m.scope AS scope,
  m.verification AS verification, m.lifecycle AS lifecycle, m.provider AS provider,
  m.branch AS branch, m.commitSha AS commitSha, m.createdAt AS createdAt, m.updatedAt AS updatedAt, m.files AS files`;

const VERIFY_WEIGHT: Record<ProjectMemory['verification'], number> = {
  unverified: 0, agent_reported: 1, tool_verified: 4, user_confirmed: 6, disputed: -10,
};

export class DatabaseTransactionError extends Error {}

export class ProjectGraph {
  constructor(private db: Connection, private scope: GraphScope) {}

  private async query<T>(cypher: string, params: Params = {}): Promise<T[]> {
    return (await this.db.queryAsync(cypher, { ...this.scope, ...params })).rows as unknown as T[];
  }

  private async atomic<T>(run: () => Promise<T>): Promise<T> {
    this.db.begin();
    try {
      const result = await run();
      this.db.commit();
      return result;
    } catch (err) {
      try { this.db.rollback(); }
      catch { throw new DatabaseTransactionError('The RelateDB transaction could not be rolled back.', { cause: err }); }
      throw err;
    }
  }

  private code() {
    return new CodeGraph(this.db, this.scope);
  }

  async execute(request: GraphRequest): Promise<GraphResult> {
    switch (request.type) {
      case 'status': {
        const [row] = await this.query<{ total: number }>('MATCH (m:Memory) RETURN count(m) AS total');
        const providers = await this.query<{ provider: string }>(
          'MATCH (a:Agent)-[:CONTRIBUTED]->(:Memory) RETURN DISTINCT a.id AS provider ORDER BY provider LIMIT 12',
        );
        return { total: row?.total ?? 0, providers: providers.map(r => r.provider), version: RELATE_VERSION, schema: SCHEMA };
      }
      case 'clearEpoch': return { clearEpoch: (await this.clearFence()).clearEpoch };
      case 'save': return this.atomic(() => this.save(request.draft));
      case 'search': return this.search(request);
      case 'detail': return this.detail(request.id);
      case 'change': return this.atomic(() => this.change(request));
      case 'clear': return this.atomic(async () => {
        const { clearEpoch, clearedAt } = await this.clearFence();
        await this.query('MERGE (p:Project {id:$projectId}) SET p.clearEpoch = $clearEpoch, p.clearedAt = $clearedAt', {
          clearEpoch: clearEpoch + 1, clearedAt: Math.max(clearedAt, request.at ?? Date.now()),
        });
        await this.query('MATCH (m:Memory) MERGE (:Forgotten {id: m.id})');
        for (const label of ['Evidence', 'Memory', 'Task', 'Session', 'Agent', 'Term']) {
          await this.query(`MATCH (n:${label}) DETACH DELETE n`);
        }
        await this.query(`
          MATCH (c:Commit) OPTIONAL MATCH (c)--(d)
          WITH c, count(d) AS uses WHERE uses = 0 DETACH DELETE c`);
        await pruneOrphanMemorySymbols(this.db);
        await this.code().pruneFiles();
        return null;
      });
      case 'code.inventory': return this.code().inventory();
      case 'code.save': return this.atomic(() => this.code().save(request.draft));
      case 'code.status': return this.code().status();
      case 'code.symbols': return this.code().symbols(request.query, request.limit);
      case 'code.file': return this.code().file(request.path, SCOPE);
      case 'code.clear': return this.atomic(async () => {
        await new CodeHistoryGraph(this.db, this.scope).clearView();
        return this.code().clear();
      });
      case 'code.historyRead':
        return new CodeHistoryGraph(this.db, this.scope).read(request.path, request.limit);
      case 'code.historySave':
        return this.atomic(() => new CodeHistoryGraph(this.db, this.scope).save(request.path, request.window));
      case 'code.stage': {
        const semantic = new SemanticGraph(this.db, this.scope, SCOPE);
        // Maintenance remains committed if the next build cannot be opened.
        await this.atomic(() => semantic.maintain());
        return this.atomic(() => semantic.write(request));
      }
      case 'code.batch': case 'code.publish': case 'code.abort': case 'code.collect': case 'code.semanticClear':
        return this.atomic(() => new SemanticGraph(this.db, this.scope, SCOPE).write(request));
      case 'code.semanticStatus': case 'code.semanticSearch': case 'code.inspect': case 'code.symbol': case 'code.impact':
        return new SemanticGraph(this.db, this.scope, SCOPE).read(request);
      case 'handover.overview': case 'handover.memory':
      case 'handover.task': case 'handover.checkpoint': case 'handover.prepare': case 'handover.transition': case 'handover.owner': {
        // Keep schema initialization out of the first memory lookup's deadline.
        // Load before opening a write transaction, then reuse the module in this owner.
        const { HandoverGraph } = await import('./handover-graph');
        const handover = new HandoverGraph(this.db, this.scope, SCOPE);
        if (request.type === 'handover.overview' || request.type === 'handover.memory') return handover.read(request);
        return this.atomic(() => handover.write(request));
      }
      case 'failure.search': case 'failure.detail':
        return new FailureGraph(this.db, this.scope).execute(request);
      case 'failure.observe': case 'failure.attempt': case 'failure.edit': case 'failure.clear':
        return this.atomic(() => new FailureGraph(this.db, this.scope).execute(request));
    }
  }

  private async clearFence() {
    const [row] = await this.query<{ clearEpoch: number | null; clearedAt: number | null }>(`
      MATCH (p:Project {id:$projectId}) RETURN p.clearEpoch AS clearEpoch, p.clearedAt AS clearedAt`);
    return { clearEpoch: row?.clearEpoch ?? 0, clearedAt: row?.clearedAt ?? 0 };
  }

  private async byId(id: string) {
    return (await this.query<ProjectMemory>(`MATCH (m:Memory {id: $id}) WHERE ${SCOPE} RETURN ${MEMORY}`, { id }))[0];
  }

  private async save(draft: Draft): Promise<SavedMemory> {
    const { id, files, modified, related, terms, evidence, replaces, task, taskTitle, outcome, observedAt, clearEpoch,
      relatedSymbols, symbolMode, ...content } = draft;
    const replacement = replaces ? await this.byId(replaces) : undefined;
    if (replaces && (!replacement || id === replaces || replacement.lifecycle !== 'active')) throw new Error('Choose an active memory and enter a correction.');
    // byId already limits branch and worktree memories to the caller's current applicability.
    if (replacement && replacement.scope !== draft.scope) throw new Error('Choose an active memory and keep its original scope when correcting it.');
    for (const other of related) {
      if (other === id || !await this.byId(other)) throw new Error('A related memory is outside the current project scope.');
    }
    const current = await this.byId(id);
    const tombstone = (await this.query('MATCH (d:Forgotten {id:$id}) RETURN d.id AS id', { id }))[0];
    const first = evidence[0];
    if (first.sourceType !== 'user') {
      if (tombstone) throw new Error('That memory was deleted.');
      const fence = await this.clearFence();
      // The origin stamp also covers turns whose scope lookup reached the owner after Clear.
      if ((clearEpoch ?? 0) !== fence.clearEpoch || observedAt !== undefined && observedAt <= fence.clearedAt) {
        throw new Error('That memory belongs to a turn before the project was cleared.');
      }
    }
    if (tombstone) await this.query('MATCH (d:Forgotten {id:$id}) DELETE d', { id });
    if (current?.lifecycle !== undefined && current.lifecycle !== 'active') throw new Error('That memory is archived or superseded.');
    const timestamp = first.timestamp;
    await this.query(`
      MERGE (p:Project {id: $projectId}) ON CREATE SET p.createdAt = $at
      SET p.name = $project, p.updatedAt = $at, p.schemaVersion = $schema
      MERGE (m:Memory {id: $id})
      ON CREATE SET m.kind = $kind, m.title = $title, m.content = $content, m.contentHash = $hash,
        m.scope = $scope, m.branch = $branch, m.commitSha = $commit, m.branchKey = $branchKey,
        m.worktree = $worktree, m.lifecycle = 'active', m.verification = $verification,
        m.provider = $provider, m.createdAt = $at, m.sourceType = $sourceType, m.schemaVersion = $schema
      SET m.updatedAt = $revision, m.files = $files, m.providers = $providers
      MERGE (p)-[:HAS_MEMORY]->(m)`, {
      id, ...content, at: timestamp, schema: SCHEMA, provider: first.provider, verification: first.verification,
      revision: current ? Math.max(timestamp, current.updatedAt + 1) : timestamp,
      sourceType: first.sourceType, files: [...new Set([...(current?.files ?? []), ...files])].slice(0, 32),
      providers: [...new Set([...(await this.contributors(id)), ...evidence.map(e => e.provider)])],
    });
    await this.query(`
      MATCH (m:Memory {id:$id})
      MERGE (t:Task {id:$task})
      ON CREATE SET t.title = $taskTitle, t.createdAt = $at
      SET t.updatedAt = $at
      MERGE (t)-[:PRODUCED_MEMORY]->(m)
      MERGE (m)-[:ABOUT_TASK]->(t)`, { id, task, taskTitle, at: timestamp });
    if (outcome) await this.query('MATCH (t:Task {id:$task}) SET t.status = $outcome', { task, outcome });
    for (const item of evidence) await this.linkEvidence(id, item);
    if (files.length) await this.query(`
      MATCH (m:Memory {id:$id}) UNWIND $items AS file
      MERGE (f:File {id:file}) SET f.relativePath = file, f.basename = last(split(file, '/'))
      MERGE (m)-[:RELATES_TO]->(f)`, { id, items: files });
    if (modified.length) await this.query(`
      MATCH (t:Task {id:$task}) UNWIND $items AS file
      MERGE (f:File {id:file}) SET f.relativePath = file, f.basename = last(split(file, '/'))
      MERGE (t)-[:MODIFIED]->(f)`, { task, items: modified });
    if (terms.length) await this.query(`
      MATCH (m:Memory {id:$id}) UNWIND $terms AS term
      MERGE (w:Term {id:term}) MERGE (w)-[:INDEXES]->(m)`, { id, terms });
    if (related.length) await this.query(`
      MATCH (m:Memory {id:$id}) UNWIND $related AS related
      MATCH (other:Memory {id:related}) MERGE (m)-[:RELATED_TO]->(other)`, { id, related });
    if (relatedSymbols?.length) await linkMemorySymbols(this.db, this.scope, id, relatedSymbols, symbolMode);
    if (replacement) await this.query(`
      MATCH (m:Memory {id:$id}), (old:Memory {id:$replaces})
      SET old.lifecycle = 'superseded', old.updatedAt = $revision
      MERGE (m)-[:SUPERSEDES]->(old)`, { id, replaces: replacement.id, revision: Math.max(timestamp, replacement.updatedAt + 1) });
    return { id, disposition: replaces ? 'superseded' : current ? 'merged' : 'created' };
  }

  private async contributors(id: string) {
    return (await this.query<{ id: string }>(
      'MATCH (a:Agent)-[:CONTRIBUTED]->(:Memory {id:$id}) RETURN DISTINCT a.id AS id LIMIT 12', { id },
    )).map(r => r.id);
  }

  private async linkEvidence(id: string, item: MemoryEvidence) {
    const data: Params = { ...item, id, evidence: item.id, parent: item.parentSessionId ?? '' };
    delete data.parentSessionId;
    await this.query(`
      MATCH (p:Project {id:$projectId}), (m:Memory {id:$id}), (t:Task {id:$taskId})
      MERGE (a:Agent {id:$provider}) SET a.provider = $provider
      MERGE (s:Session {id:$sessionId})
      ON CREATE SET s.createdAt = $timestamp, s.branch = $branch, s.worktree = $worktree
      SET s.updatedAt = $timestamp, s.model = $model
      MERGE (e:Evidence {id:$evidence})
      ON CREATE SET e.sourceType = $sourceType, e.sessionId = $sessionId, e.turnId = $turnId,
        e.itemId = $itemId, e.taskId = $taskId, e.provider = $provider, e.model = $model,
        e.timestamp = $timestamp, e.branch = $branch, e.commitSha = $commitSha,
        e.parentSessionId = $parent, e.verification = $verification
      MERGE (p)-[:HAS_SESSION]->(s) MERGE (s)-[:USES_AGENT]->(a)
      MERGE (s)-[:EXECUTED_TASK]->(t) MERGE (a)-[:CONTRIBUTED]->(m)
      MERGE (m)-[:SUPPORTED_BY]->(e) MERGE (e)-[:FROM_SESSION]->(s)`, data);
    if (item.commitSha) await this.query(`
      MATCH (e:Evidence {id:$evidence}) MERGE (c:Commit {id:$commitSha})
      ON CREATE SET c.sha = $commitSha, c.branch = $branch
      MERGE (e)-[:AT_COMMIT]->(c)`, data);
    if (item.parentSessionId) await this.query(`
      MATCH (p:Project {id:$projectId}), (s:Session {id:$sessionId})
      MERGE (parent:Session {id:$parent})
      MERGE (p)-[:HAS_SESSION]->(parent) MERGE (parent)-[:DELEGATED_TO]->(s)`, data);
  }

  private async search(request: Extract<GraphRequest, { type: 'search' }>): Promise<MemoryMatch[]> {
    const params = { ...request, files: request.files, inactive: request.inactive };
    const hits = new Map<string, MemoryMatch>();
    const collect = (rows: (ProjectMemory & { matches?: number })[], via: MemoryMatch['via'], weight: number) => {
      for (const { matches, ...row } of rows) {
        const current = hits.get(row.id);
        const bonus = (matches ?? 1) * weight;
        if (current) current.relevance += bonus;
        else hits.set(row.id, {
          ...row, via, relevance: bonus + VERIFY_WEIGHT[row.verification] +
            (row.commitSha && row.commitSha === this.scope.commit ? 2 : 0) +
            1 / (1 + Math.max(0, Date.now() - row.updatedAt) / 86_400_000),
        });
      }
    };
    if (params.files.length) {
      collect(await this.query(`UNWIND $files AS file
        MATCH (:File {id:file})<-[:RELATES_TO]-(m:Memory) WHERE ${ACTIVE}
        RETURN DISTINCT ${MEMORY} LIMIT 60`, params), 'file', 16);
      collect(await this.query(`UNWIND $files AS file
        MATCH (:File {id:file})<-[:MODIFIED]-(:Task)-[:PRODUCED_MEMORY]->(m:Memory) WHERE ${ACTIVE}
        RETURN DISTINCT ${MEMORY} LIMIT 60`, params), 'task', 10);
    }
    const names = params.files.filter(file => !file.includes('/'));
    if (names.length) collect(await this.query(`UNWIND $names AS name
      MATCH (:File {basename:name})<-[:MODIFIED]-(:Task)-[:PRODUCED_MEMORY]->(m:Memory) WHERE ${ACTIVE}
      RETURN DISTINCT ${MEMORY} LIMIT 50`, { ...params, names }), 'task', 8);
    if (names.length) collect(await this.query(`UNWIND $names AS name
      MATCH (:File {basename:name})<-[:RELATES_TO]-(m:Memory) WHERE ${ACTIVE}
      RETURN DISTINCT ${MEMORY} LIMIT 50`, { ...params, names }), 'file', 12);
    if (params.terms.length) collect(await this.query(`UNWIND $terms AS term
      MATCH (:Term {id:term})-[:INDEXES]->(m:Memory) WHERE ${ACTIVE}
      RETURN ${MEMORY}, count(DISTINCT term) AS matches ORDER BY matches DESC, updatedAt DESC LIMIT 80`, params), 'words', 4);
    if (!params.terms.length && !params.files.length) collect(await this.query(`
      MATCH (m:Memory) WHERE ${ACTIVE} RETURN ${MEMORY} ORDER BY updatedAt DESC LIMIT 60`, params), 'recent', 0);
    if (hits.size && (params.terms.length || params.files.length)) {
      const roots = [...hits.values()].sort((a, b) => b.relevance - a.relevance).slice(0, 8).map(hit => hit.id);
      collect(await this.query(`UNWIND $roots AS id
        MATCH (:Memory {id:id})-[:RELATED_TO]-(m:Memory) WHERE ${ACTIVE}
        RETURN DISTINCT ${MEMORY} LIMIT 30`, { ...params, roots }), 'related', 3);
    }
    return [...hits.values()].sort((a, b) => b.relevance - a.relevance || b.updatedAt - a.updatedAt || a.id.localeCompare(b.id)).slice(0, request.limit);
  }

  private async detail(id: string): Promise<MemoryDetail | null> {
    const memory = await this.byId(id);
    if (!memory) return null;
    const evidence = await this.query<MemoryEvidence>(`
      MATCH (:Memory {id:$id})-[:SUPPORTED_BY]->(e:Evidence)
      RETURN e.id AS id, e.sessionId AS sessionId, e.turnId AS turnId, e.taskId AS taskId,
        e.itemId AS itemId, e.timestamp AS timestamp, e.sourceType AS sourceType, e.provider AS provider,
        e.model AS model, e.branch AS branch, e.commitSha AS commitSha, e.verification AS verification,
        e.parentSessionId AS parentSessionId ORDER BY timestamp DESC LIMIT 20`, { id });
    const related: MemoryDetail['related'] = [];
    for (const [pattern, relation] of [
      ['(origin)-[:RELATED_TO]-(m:Memory)', 'related'],
      ['(origin)-[:SUPERSEDES]->(m:Memory)', 'supersedes'],
      ['(origin)<-[:SUPERSEDES]-(m:Memory)', 'superseded by'],
    ] as const) {
      const rows = await this.query<{id: string; title: string}>(`
        MATCH (origin:Memory {id:$id}) MATCH ${pattern} WHERE ${SCOPE} RETURN m.id AS id, m.title AS title LIMIT 12`, { id });
      related.push(...rows.map(row => ({ ...row, relation })));
    }
    const symbols = await memorySymbolIds(this.db, id);
    return { memory, evidence, related, ...(symbols.length ? { symbolIds: symbols } : {}) };
  }

  private async change(request: Extract<GraphRequest, { type: 'change' }>): Promise<null> {
    const { id, action } = request;
    const current = await this.byId(id);
    if (!current) throw new Error('Memory is outside the current project scope.');
    const at = request.evidence?.timestamp ?? Date.now();
    const revision = Math.max(at, current.updatedAt + 1);
    if (action === 'confirm' || action === 'dispute') {
      const verification = action === 'confirm' ? 'user_confirmed' : 'disputed';
      await this.query('MATCH (m:Memory {id:$id}) SET m.verification = $verification, m.updatedAt = $revision', { id, verification, revision });
      if (request.evidence) {
        // Confirmation belongs to the current reviewer, while retaining the original task and evidence.
        await this.query(`
          MATCH (m:Memory {id:$id})
          MERGE (e:Evidence {id:$evidence})
          SET e.sourceType = 'user', e.provider = 'user', e.model = '', e.sessionId = $sessionId,
            e.taskId = '', e.turnId = '', e.itemId = '', e.branch = $branch, e.commitSha = $commit,
            e.parentSessionId = '', e.timestamp = $at, e.verification = $verification
          MERGE (m)-[:SUPPORTED_BY]->(e)`, { id, evidence: request.evidence.id, sessionId: request.evidence.sessionId, verification, at });
      }
    } else if (action === 'archive') {
      await this.query("MATCH (m:Memory {id:$id}) SET m.lifecycle = 'archived', m.updatedAt = $revision", { id, revision });
    } else {
      await this.query('MERGE (:Forgotten {id:$id})', { id });
      const symbols = await memorySymbolIds(this.db, id);
      const files = await this.query<{ file: string }>('MATCH (:Memory {id:$id})-[:RELATES_TO]->(f:File) RETURN f.id AS file', { id });
      const terms = await this.query<{term: string}>('MATCH (t:Term)-[:INDEXES]->(:Memory {id:$id}) RETURN t.id AS term', { id });
      await this.query('MATCH (:Memory {id:$id})-[:SUPPORTED_BY]->(e:Evidence) DETACH DELETE e', { id });
      await this.query('MATCH (m:Memory {id:$id}) DETACH DELETE m', { id });
      if (symbols.length) await pruneOrphanMemorySymbols(this.db, symbols);
      if (files.length) await this.query(`
        UNWIND $files AS file MATCH (f:File {id:file}) OPTIONAL MATCH (f)--(remaining)
        WITH f, count(remaining) AS uses WHERE uses = 0 DELETE f`, { files: files.map(row => row.file) });
      if (terms.length) await this.query(`
        UNWIND $terms AS term MATCH (t:Term {id:term}) OPTIONAL MATCH (t)-[:INDEXES]->(remaining:Memory)
        WITH t, count(remaining) AS uses WHERE uses = 0 DELETE t`, { terms: terms.map(t => t.term) });
    }
    return null;
  }
}
