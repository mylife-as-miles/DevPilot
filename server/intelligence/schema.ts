import type { Connection } from '@relate/relate';

export const SCHEMA = 5;
export const RELATE_VERSION = '1.5.0';

const entities = ['Schema', 'Project', 'Agent', 'Session', 'Task', 'Memory', 'File', 'Evidence', 'Commit', 'Term', 'Forgotten'] as const;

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
  for (const label of ['FailureSignature', 'FailureEpisode', 'FailureObservation', 'ResolutionAttempt', 'FailureRetired', 'FailureFence'] as const) {
    await db.queryAsync(`CREATE CONSTRAINT intelligence_${label.toLowerCase()} IF NOT EXISTS FOR (n:${label}) REQUIRE n.id IS UNIQUE`);
  }
  await db.queryAsync('CREATE INDEX failure_episode_scope IF NOT EXISTS FOR (e:FailureEpisode) ON (e.scope)');
  await db.queryAsync('CREATE INDEX failure_observation_item IF NOT EXISTS FOR (o:FailureObservation) ON (o.itemId)');
  await db.queryAsync('CREATE INDEX failure_observation_check IF NOT EXISTS FOR (o:FailureObservation) ON (o.check)');
  // DDL is restartable. Publish the version only after every schema statement succeeded.
  await db.queryAsync("MERGE (s:Schema {id: 'project-memory'}) SET s.version = $version", { version: SCHEMA });
}
