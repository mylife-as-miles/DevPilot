import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

const [, , phase, store] = process.argv;

if (phase) {
  const { Database } = await import('@relate/relate');
  const start = performance.now();
  const db = Database.open(store);
  const connection = db.connect();
  const opened = performance.now() - start;
  if (phase === 'write') {
    await connection.queryAsync('CREATE CONSTRAINT smoke_id IF NOT EXISTS FOR (p:Project) REQUIRE p.id IS UNIQUE');
    connection.begin();
    await connection.queryAsync('CREATE (p:Project {id: $id})-[:HAS_MEMORY]->(:Memory {title: $title})', {
      id: 'checkout', title: 'Preserve the response contract',
    });
    connection.commit();
    connection.begin();
    await connection.queryAsync('CREATE (:Memory {title: $title})', { title: 'rolled back' });
    connection.rollback();
    db.checkpoint();
  }
  const result = await connection.queryAsync(
    'MATCH (:Project {id: $id})-[:HAS_MEMORY]->(m:Memory) RETURN m.title AS title',
    { id: 'checkout' },
  );
  assert.deepEqual(result.rows, [{ title: 'Preserve the response contract' }]);
  assert.deepEqual((await connection.queryAsync(
    'MATCH (m:Memory {title: $title}) RETURN m.title AS title', { title: 'rolled back' },
  )).rows, []);
  console.log(`${phase}: native store opened in ${opened.toFixed(1)} ms; relationship and rollback verified`);
} else {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'devpilot-relate-smoke-'));
  try {
    for (const step of ['write', 'reopen']) {
      const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), step, path.join(dir, 'knowledge')], {
        stdio: 'inherit', timeout: 20_000,
      });
      if (child.error) throw child.error;
      assert.equal(child.status, 0, `RelateDB ${step} process failed`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
