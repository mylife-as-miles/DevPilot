import type { Connection } from '@relate/relate';
import { TEST_FAILURE_CATEGORIES, type FailureAttempt, type FailureEpisode } from '../../shared/failures';

export const SCHEMA = 6;
export const RELATE_VERSION = '1.5.0';

const entities = ['Schema', 'Project', 'Agent', 'Session', 'Task', 'Memory', 'File', 'Evidence', 'Commit', 'Term', 'Forgotten'] as const;

async function reopenUnprovenTests(db: Connection) {
  const episodes = await db.queryAsync('MATCH (e:FailureEpisode) RETURN e.payload AS payload');
  const tests = episodes.rows.map(row => JSON.parse(String(row.payload)) as FailureEpisode)
    .filter(episode => TEST_FAILURE_CATEGORIES.has(episode.signature.category));
  if (!tests.length) return;
  const attempts = await db.queryAsync(`UNWIND $ids AS id
    MATCH (:FailureEpisode {id:id})-[:HAS_ATTEMPT]->(a:ResolutionAttempt) RETURN a.payload AS payload`,
  { ids: tests.map(episode => episode.id) });
  const revisedAttempts = attempts.rows.map(row => JSON.parse(String(row.payload)) as FailureAttempt)
    .filter(attempt => attempt.outcome === 'verified')
    .map(attempt => ({ id: attempt.id, payload: JSON.stringify({ ...attempt, outcome: 'inconclusive' }) }));
  for (let offset = 0; offset < revisedAttempts.length; offset += 200) {
    await db.queryAsync(`UNWIND $batch AS entry MATCH (a:ResolutionAttempt {id:entry.id}) SET a.payload=entry.payload`,
      { batch: revisedAttempts.slice(offset, offset + 200) });
  }
  const reopened = tests.filter(episode => episode.state === 'verified' || episode.verification).map(episode => {
    const state = episode.state === 'verified' ? 'reopened' : episode.state;
    return { id: episode.id, state, payload: JSON.stringify({ ...episode, state, verification: undefined }) };
  });
  if (reopened.length) await db.queryAsync(`UNWIND $episodes AS entry MATCH (e:FailureEpisode {id:entry.id})
    SET e.state=entry.state, e.payload=entry.payload`, { episodes: reopened });
}

export async function migrate(db: Connection) {
  const versions = await db.queryAsync("MATCH (s:Schema {id: 'project-memory'}) RETURN s.version AS version");
  const version = versions.rows[0]?.version ?? 0;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 0 || version > SCHEMA) throw new Error('This store needs another version of Devpilot.');
  if (version === SCHEMA) return;
  if (version < 1) {
    for (const label of entities) {
      await db.queryAsync(`CREATE CONSTRAINT intelligence_${label.toLowerCase()} IF NOT EXISTS FOR (n:${label}) REQUIRE n.id IS UNIQUE`);
    }
    await db.queryAsync('CREATE INDEX memory_updated IF NOT EXISTS FOR (m:Memory) ON (m.updatedAt)');
    await db.queryAsync('CREATE INDEX memory_file_basename IF NOT EXISTS FOR (f:File) ON (f.basename)');
    await db.queryAsync('CREATE INDEX memory_lifecycle IF NOT EXISTS FOR (m:Memory) ON (m.lifecycle)');
  }
  if (version < 2) for (const label of ['CodeIndex', 'CodeFile', 'CodeSymbol'] as const) {
    await db.queryAsync(`CREATE CONSTRAINT intelligence_${label.toLowerCase()} IF NOT EXISTS FOR (n:${label}) REQUIRE n.id IS UNIQUE`);
  }
  if (version < 3) {
    for (const label of ['SemanticView', 'SemanticGeneration', 'SemanticEntry', 'SemanticArtifact', 'SemanticIdentity', 'CodeHistoryView', 'CodeChange'] as const) {
      await db.queryAsync(`CREATE CONSTRAINT intelligence_${label.toLowerCase()} IF NOT EXISTS FOR (n:${label}) REQUIRE n.id IS UNIQUE`);
    }
    await db.queryAsync('CREATE INDEX semantic_import_target IF NOT EXISTS FOR (n:SemanticImport) ON (n.target)');
  }
  if (version < 4) for (const label of ['HandoverSession', 'WorkItem', 'WorkItemRevision', 'HandoverCheckpoint', 'CheckpointEvidence', 'Handover'] as const) {
    await db.queryAsync(`CREATE CONSTRAINT intelligence_${label.toLowerCase()} IF NOT EXISTS FOR (n:${label}) REQUIRE n.id IS UNIQUE`);
  }
  if (version < 5) {
    for (const label of ['FailureSignature', 'FailureEpisode', 'FailureObservation', 'ResolutionAttempt', 'FailureRetired', 'FailureFence'] as const) {
      await db.queryAsync(`CREATE CONSTRAINT intelligence_${label.toLowerCase()} IF NOT EXISTS FOR (n:${label}) REQUIRE n.id IS UNIQUE`);
    }
    await db.queryAsync('CREATE INDEX failure_episode_scope IF NOT EXISTS FOR (e:FailureEpisode) ON (e.scope)');
    await db.queryAsync('CREATE INDEX failure_observation_item IF NOT EXISTS FOR (o:FailureObservation) ON (o.itemId)');
    await db.queryAsync('CREATE INDEX failure_observation_check IF NOT EXISTS FOR (o:FailureObservation) ON (o.check)');
  }
  if (version === 5) await reopenUnprovenTests(db);
  // All steps are restartable. Publish the version only after they succeed.
  await db.queryAsync("MERGE (s:Schema {id: 'project-memory'}) SET s.version = $version", { version: SCHEMA });
}
