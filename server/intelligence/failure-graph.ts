import type { Connection, ParamValue } from '@relate/relate';
import { TEST_FAILURE_CATEGORIES } from '../../shared/failures';
import type { FailureAttempt, FailureDetail, FailureEdit, FailureEpisode, FailureMatch, FailureObservation, FailureSignature } from '../../shared/failures';
import type { GraphScope } from './graph';
import { digest } from './scope';

export type FailureGraphRequest =
  | { type: 'failure.observe'; observation: FailureObservation; signature?: FailureSignature }
  | { type: 'failure.search'; fingerprint?: string; diagnostic?: string; files: string[]; symbol?: string; sessionId: string; environment: string; configuration?: string; limit: number; related: boolean; semantic?: boolean }
  | { type: 'failure.detail'; id: string }
  | { type: 'failure.attempt'; id: string; attempt: FailureAttempt; evidence?: string }
  | { type: 'failure.edit'; id: string; edit: FailureEdit; at: number }
  | { type: 'failure.clear'; at: number };

export type FailureGraphResult = FailureMatch[] | FailureDetail | { id: string } | null;
type Req<K> = Extract<FailureGraphRequest, { type: K }>;
type Row = { payload: string };
const MATCH = '(e:FailureEpisode {id:$id, scope:$scopeKey})';
const MAX_EPISODES = 300;
const MAX_OBSERVATIONS = 64;
const MAX_ATTEMPTS = 20;
const VERIFIABLE = new Set(['syntax', 'typecheck', 'missing_symbol', 'invalid_import', 'module_resolution', 'compilation', 'build',
  ...TEST_FAILURE_CATEGORIES, 'electron_packaging']);

export class FailureGraph {
  private readonly scopeKey: string;
  constructor(private db: Connection, private scope: GraphScope) {
    this.scopeKey = digest(scope.projectId, scope.branchKey, scope.worktree);
  }

  private async query<T>(cypher: string, params: Record<string, ParamValue> = {}): Promise<T[]> {
    return (await this.db.queryAsync(cypher, { ...this.scope, scopeKey: this.scopeKey, ...params })).rows as unknown as T[];
  }

  private async load(id: string) {
    const [row] = await this.query<Row>(`MATCH ${MATCH} RETURN e.payload AS payload`, { id });
    return row ? JSON.parse(row.payload) as FailureEpisode : undefined;
  }

  private async update(episode: FailureEpisode) {
    await this.query(`MATCH ${MATCH} SET e.payload=$payload, e.updatedAt=$at, e.state=$state`,
      { id: episode.id, payload: JSON.stringify(episode), at: episode.updatedAt, state: episode.state });
  }

  private async activeTask(sessionId: string) {
    const [row] = await this.query<{ id: string }>(`
      MATCH (s:HandoverSession {id:$session})-[:TRACKS_WORK]->(task:WorkItem)
      WHERE s.activeTask=task.id RETURN task.id AS id LIMIT 1`, { session: digest(this.scope.projectId, this.scope.branchKey, this.scope.worktree, sessionId) });
    return row?.id;
  }

  async execute(request: FailureGraphRequest): Promise<FailureGraphResult> {
    switch (request.type) {
      case 'failure.search': return this.search(request);
      case 'failure.detail': return this.detail(request.id);
      case 'failure.observe': return this.observe(request);
      case 'failure.attempt': return this.attempt(request);
      case 'failure.edit': return this.edit(request);
      case 'failure.clear': return this.clear(request.at);
    }
  }

  private async observe({ observation, signature }: Req<'failure.observe'>) {
    const { id: observationId, at, check, sessionId, environment, outcome } = observation;
    const [fact] = await this.query<{ episode: string }>(
      'MATCH (o:FailureObservation {id:$observationId, scope:$scopeKey}) RETURN o.episode AS episode', { observationId });
    if (fact) return { id: fact.episode };
    const [fence] = await this.query<{ at: number }>('MATCH (f:FailureFence {id:$projectId}) RETURN f.at AS at');
    if (fence && at <= fence.at || (await this.query('MATCH (:FailureRetired {id:$observationId}) RETURN 1', { observationId })).length) return null;

    let episode: FailureEpisode | undefined;
    if (outcome === 'passed' && check) {
      const [row] = await this.query<Row>(`MATCH (e:FailureEpisode {scope:$scopeKey, check:$check, environment:$environment})
        WHERE e.state IN ['open','reopened'] RETURN e.payload AS payload ORDER BY e.updatedAt DESC LIMIT 1`, { check, environment });
      if (row) episode = JSON.parse(row.payload) as FailureEpisode;
    } else if (signature) {
      const task = await this.activeTask(sessionId);
      const id = digest('failure episode', this.scopeKey, signature.fingerprint, check ?? 'reported', environment, task ?? sessionId);
      episode = await this.load(id);
      if (!episode) {
        const [capacity] = await this.query<{ total: number }>('MATCH (e:FailureEpisode) RETURN count(e) AS total');
        if ((capacity?.total ?? 0) >= MAX_EPISODES) throw new Error('The project failure history is full. Remove an old episode to continue.');
        const [prior] = await this.query<{ id: string }>(`
          MATCH (sig:FailureSignature {id:$fingerprint})<-[:MATCHES_SIGNATURE]-(old:FailureEpisode {scope:$scopeKey, check:$check, environment:$environment})
          WHERE old.state IN ['verified','confirmed'] RETURN old.id AS id ORDER BY old.updatedAt DESC LIMIT 1`,
        { fingerprint: signature.fingerprint, check: check ?? '', environment });
        episode = { id, originSessionId: sessionId, signature, state: 'open', branch: this.scope.branch, worktree: this.scope.worktree,
          count: 0, updatedAt: at, ...(task ? { workItemId: task } : {}), ...(prior ? { recurrenceOf: prior.id } : {}) };
        await this.query(`
          MERGE (p:Project {id:$projectId})
          MERGE (sig:FailureSignature {id:$fingerprint})
          CREATE (e:FailureEpisode {id:$id, scope:$scopeKey, check:$check, environment:$environment, state:'open', updatedAt:$at, payload:$payload})
          CREATE (p)-[:HAS_FAILURE]->(e) CREATE (e)-[:MATCHES_SIGNATURE]->(sig)`,
        { id, fingerprint: signature.fingerprint, check: check ?? '', environment, at, payload: JSON.stringify(episode) });
        if (task) await this.query(`MATCH ${MATCH}, (t:WorkItem {id:$task}) CREATE (e)-[:OCCURRED_DURING]->(t)`, { id, task });
        if (prior) await this.query(`MATCH ${MATCH}, (old:FailureEpisode {id:$prior}) CREATE (e)-[:RECURRENCE_OF]->(old)`, { id, prior: prior.id });
      }
    }
    if (!episode || episode.state === 'archived') return null;
    const id = episode.id;
    const [count] = await this.query<{ total: number }>(`MATCH ${MATCH}-[:HAS_OBSERVATION]->(o:FailureObservation) RETURN count(o) AS total`, { id });
    if ((count?.total ?? 0) >= MAX_OBSERVATIONS) return null;
    await this.query(`MATCH ${MATCH}
      CREATE (o:FailureObservation {id:$observationId, scope:$scopeKey, episode:$id, itemId:$itemId, sessionId:$sessionId,
        at:$at, check:$check, environment:$environment, outcome:$outcome, payload:$payload})
      CREATE (e)-[:HAS_OBSERVATION]->(o)
      MERGE (s:Session {id:$sessionId}) MERGE (o)-[:OBSERVED_IN]->(s)`,
    { id, observationId, sessionId, environment, check: check ?? '', outcome, itemId: observation.itemId, at, payload: JSON.stringify(observation) });
    if (observation.commit) await this.query(`MATCH (o:FailureObservation {id:$observationId})
      MERGE (c:Commit {id:$sha}) ON CREATE SET c.sha=$sha, c.branch=$branch MERGE (o)-[:AT_COMMIT]->(c)`, { observationId, sha: observation.commit });
    if (observation.files.length) await this.query(`MATCH ${MATCH} UNWIND $files AS file
      MERGE (f:File {id:file}) ON CREATE SET f.relativePath=file, f.basename=last(split(file, '/'))
      MERGE (e)-[:AFFECTS_FILE]->(f)`, { id, files: observation.files });
    if (outcome !== 'passed') {
      const resolutionAt = episode.state === 'verified' ? episode.verification?.at ?? episode.updatedAt : episode.updatedAt;
      const reopened = outcome === 'failed' && (episode.state === 'verified' || episode.state === 'confirmed') && at >= resolutionAt;
      await this.update({ ...episode, ...(reopened ? { state: 'reopened' as const } : {}), count: episode.count + 1,
        updatedAt: Math.max(at, episode.updatedAt) });
    }
    return { id };
  }

  private async detail(id: string): Promise<FailureDetail | null> {
    const episode = await this.load(id);
    if (!episode) return null;
    const observations = await this.query<Row>(`MATCH ${MATCH}-[:HAS_OBSERVATION]->(o:FailureObservation)
      RETURN o.payload AS payload ORDER BY o.at DESC LIMIT 24`, { id });
    const attempts = await this.query<Row>(`MATCH ${MATCH}-[:HAS_ATTEMPT]->(a:ResolutionAttempt)
      RETURN a.payload AS payload ORDER BY a.at DESC LIMIT 20`, { id });
    return { episode, observations: observations.map(row => JSON.parse(row.payload)), attempts: attempts.map(row => JSON.parse(row.payload)) };
  }

  private async attempt({ id, attempt, evidence }: Req<'failure.attempt'>) {
    const episode = await this.load(id);
    if (!episode || episode.state === 'archived') return null;
    const [stored] = await this.query<Row>(`MATCH ${MATCH}-[:HAS_ATTEMPT]->(a:ResolutionAttempt {id:$attemptId}) RETURN a.payload AS payload`, { id, attemptId: attempt.id });
    const prior = stored && JSON.parse(stored.payload) as FailureAttempt;
    if (evidence && (!prior || prior.sessionId !== attempt.sessionId || prior.outcome !== 'proposed')) return null;
    if (prior && !evidence) return { id: prior.id };
    const [count] = await this.query<{ total: number }>(`MATCH ${MATCH}-[:HAS_ATTEMPT]->(a:ResolutionAttempt) RETURN count(a) AS total`, { id });
    if (!prior && (count?.total ?? 0) >= MAX_ATTEMPTS) return null;
    let next = attempt;
    let proof: FailureObservation | undefined;
    if (evidence && prior) {
      const [receipt] = await this.query<Row>(`MATCH (o:FailureObservation {scope:$scopeKey, sessionId:$sessionId})
        WHERE o.id=$evidence OR o.itemId=$evidence RETURN o.payload AS payload ORDER BY o.at DESC LIMIT 1`, { sessionId: attempt.sessionId, evidence });
      proof = receipt && JSON.parse(receipt.payload) as FailureObservation;
      const failed = await this.query<Row>(`MATCH ${MATCH}-[:HAS_OBSERVATION]->(o:FailureObservation)
        WHERE o.at <= $at RETURN o.payload AS payload ORDER BY o.at DESC LIMIT 24`, { id, at: prior.at });
      const comparable = proof && proof.at > prior.at && proof.source === 'observed' && proof.check && failed.some(row => {
        const before = JSON.parse(row.payload) as FailureObservation;
        return before.outcome === 'failed' && before.source === 'observed' && before.check === proof!.check && before.environment === proof!.environment &&
          before.configuration === proof!.configuration;
      });
      if (!proof || !comparable) return null;
      const needsTestEvidence = proof.testsExecuted !== undefined || TEST_FAILURE_CATEGORIES.has(episode.signature.category);
      const eligible = proof.outcome === 'passed' && proof.exitCode === 0 && VERIFIABLE.has(episode.signature.category) &&
        episode.state !== 'disputed' && (!needsTestEvidence || proof.testsExecuted === true);
      const newer = eligible ? await this.query(`MATCH (o:FailureObservation {scope:$scopeKey, check:$check, environment:$environment, outcome:'failed'})
        WHERE o.at > $proofAt RETURN o.id LIMIT 1`, { check: proof.check!, environment: proof.environment, proofAt: proof.at }) : [];
      const verified = eligible && !newer.length;
      next = { ...prior, outcome: verified ? 'verified' : proof.outcome === 'failed' ? 'failed' : 'inconclusive', evidenceId: proof.id };
    }
    await this.query(`MATCH ${MATCH}
      MERGE (a:ResolutionAttempt {id:$attemptId}) SET a.payload=$payload, a.at=$at
      MERGE (e)-[:HAS_ATTEMPT]->(a)`, { id, attemptId: next.id, payload: JSON.stringify(next), at: next.at });
    if (proof) {
      await this.query(`MATCH (a:ResolutionAttempt {id:$attemptId}), (o:FailureObservation {id:$proof})
        MERGE (a)-[:SUPPORTED_BY_OBSERVATION]->(o)`, { attemptId: next.id, proof: proof.id });
      if (next.outcome === 'verified') await this.update({ ...episode, state: 'verified', lesson: next.description, updatedAt: Math.max(episode.updatedAt, attempt.at),
        verification: { evidenceId: proof.id, commit: proof.commit, environment: proof.environment, configuration: proof.configuration, at: proof.at } });
    }
    return { id: next.id };
  }

  private async search(args: Req<'failure.search'>) {
    const results = new Map<string, FailureMatch>();
    const options = { limit: Math.min(12, args.limit), fingerprint: args.fingerprint ?? '', diagnostic: args.diagnostic?.toLowerCase() ?? '',
      files: args.files, symbol: args.symbol ?? '', view: digest(digest(this.scope.branchKey, this.scope.worktree), 'committed'),
      activeTask: args.related && args.sessionId ? await this.activeTask(args.sessionId) ?? '' : '' };
    const add = async (via: FailureMatch['via'], pattern: string, filter = '') => {
      const rows = await this.query<Row>(`${pattern}
        WHERE e.scope=$scopeKey ${via === 'recent' ? '' : "AND NOT e.state IN ['archived','disputed']"} ${filter}
        RETURN DISTINCT e.payload AS payload, e.updatedAt AS at ORDER BY at DESC LIMIT $limit`, options);
      for (const row of rows) {
        const episode = JSON.parse(row.payload) as FailureEpisode;
        if (results.has(episode.id)) continue;
        const recorded = episode.verification;
        const applicability = !recorded ? 'unknown' : recorded.environment !== args.environment ||
          !!(recorded.configuration && args.configuration && recorded.configuration !== args.configuration) ? 'different_environment' :
          !recorded.commit || !this.scope.commit ? 'unknown' : recorded.commit === this.scope.commit ? 'same_commit' : 'changed_revision';
        results.set(episode.id, { episode, via, applicability });
      }
    };
    if (args.fingerprint) await add('exact', 'MATCH (:FailureSignature {id:$fingerprint})<-[:MATCHES_SIGNATURE]-(e:FailureEpisode)');
    if (args.diagnostic && !args.fingerprint) await add('recent', 'MATCH (e:FailureEpisode)', 'AND toLower(e.payload) CONTAINS $diagnostic');
    const active = `MATCH (v:SemanticView {id:$view}) MATCH (g:SemanticGeneration {commit:$commit, state:'published'}) WHERE v.active=g.id`;
    if (args.related && args.semantic && args.symbol) await add('symbol', `${active} WITH g
      MATCH (g)-[:HAS_SEMANTIC_ENTRY]->(entry:SemanticEntry)-[:USES_ARTIFACT]->(:SemanticArtifact)
        -[:DECLARES_SEMANTIC]->(:SemanticDeclaration)-[:REPRESENTS]->(:SemanticIdentity {id:$symbol})
      MATCH (entry)-[:ANCHORS_FILE]->(f:File)<-[:AFFECTS_FILE]-(e:FailureEpisode)`);
    if (args.files.length && args.related) {
      await add('file', 'UNWIND $files AS file MATCH (:File {id:file})<-[:AFFECTS_FILE]-(e:FailureEpisode)');
      if (args.semantic && results.size < options.limit) await add('dependency', `${active} WITH g UNWIND $files AS file
        MATCH (g)-[:HAS_SEMANTIC_ENTRY]->(:SemanticEntry {path:file})-[:USES_ARTIFACT]->(:SemanticArtifact)-[:OBSERVED_IMPORT]->(site:SemanticImport)
        MATCH (:File {id:site.target})<-[:AFFECTS_FILE]-(e:FailureEpisode)`);
      if (args.semantic && results.size < options.limit) await add('dependency', `${active} WITH g UNWIND $files AS file
        MATCH (:SemanticImport {target:file})<-[:OBSERVED_IMPORT]-(:SemanticArtifact)<-[:USES_ARTIFACT]-(entry:SemanticEntry)
          <-[:HAS_SEMANTIC_ENTRY]-(g)
        MATCH (entry)-[:ANCHORS_FILE]->(:File)<-[:AFFECTS_FILE]-(e:FailureEpisode)`);
    }
    if (options.activeTask) await add('task', 'MATCH (e:FailureEpisode)-[:OCCURRED_DURING]->(t:WorkItem)', 'AND t.id=$activeTask');
    if (!args.related && !args.fingerprint && !args.diagnostic) await add('recent', 'MATCH (e:FailureEpisode)');
    const ranking = { exact: 100, symbol: 55, file: 40, task: 35, dependency: 25, recent: 10 };
    const rank = (row: FailureMatch) => ranking[row.via] + (row.episode.state === 'verified' ? 12 : 0) -
      (row.applicability === 'different_environment' ? 20 : row.applicability === 'changed_revision' ? 6 : 0);
    return [...results.values()].sort((a, b) => rank(b) - rank(a) || b.episode.updatedAt - a.episode.updatedAt).slice(0, options.limit);
  }

  private async edit({ id, edit, at }: Req<'failure.edit'>) {
    const episode = await this.load(id);
    if (!episode) return null;
    if (edit.action === 'delete') {
      const uses = await this.query<{ attempt: string; episode: string; proof: string }>(`MATCH ${MATCH}-[:HAS_OBSERVATION]->(o:FailureObservation)
        <-[:SUPPORTED_BY_OBSERVATION]-(a:ResolutionAttempt)<-[:HAS_ATTEMPT]-(other:FailureEpisode)
        WHERE other.id <> $id RETURN a.payload AS attempt, other.payload AS episode, o.id AS proof`, { id });
      for (const use of uses) {
        const attempt = JSON.parse(use.attempt) as FailureAttempt;
        const other = JSON.parse(use.episode) as FailureEpisode;
        await this.query('MATCH (a:ResolutionAttempt {id:$attempt}) SET a.payload=$payload',
          { attempt: attempt.id, payload: JSON.stringify({ ...attempt, evidenceId: undefined, outcome: 'inconclusive' }) });
        const current = await this.load(other.id);
        if (current?.verification?.evidenceId === use.proof) await this.update({ ...current, verification: undefined, lesson: undefined,
          state: current.state === 'verified' ? 'reopened' : current.state, updatedAt: Math.max(at, current.updatedAt) });
      }
      await this.query(`MATCH ${MATCH}-[:HAS_OBSERVATION]->(o:FailureObservation) MERGE (:FailureRetired {id:o.id}) DETACH DELETE o`, { id });
      await this.query(`MATCH ${MATCH}-[:HAS_ATTEMPT]->(a:ResolutionAttempt) DETACH DELETE a`, { id });
      await this.query(`MATCH ${MATCH} DETACH DELETE e`, { id });
      return { id };
    }
    if (edit.action === 'correct') await this.update({ ...episode, hypothesis: edit.hypothesis, updatedAt: at });
    else await this.update({ ...episode, state: edit.action === 'confirm' ? 'confirmed' : edit.action === 'dispute' ? 'disputed' : 'archived', updatedAt: at });
    return { id };
  }

  private async clear(at: number) {
    await this.query('MERGE (f:FailureFence {id:$projectId}) SET f.at = CASE WHEN f.at > $at THEN f.at ELSE $at END', { at });
    for (const label of ['ResolutionAttempt', 'FailureObservation', 'FailureEpisode', 'FailureSignature', 'FailureRetired']) {
      await this.query(`MATCH (n:${label}) DETACH DELETE n`);
    }
    return null;
  }
}
