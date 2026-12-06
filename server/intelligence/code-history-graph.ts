import type { Connection, ParamValue } from '@relate/relate';
import type { CodeHistoryWindow } from '../../shared/code-intelligence';
import type { GraphScope } from './graph';
import { digest, relativeFile } from './scope';

export type CodeHistoryRequest =
  | { type: 'code.historyRead'; path: string; limit: number }
  | { type: 'code.historySave'; path: string; window: CodeHistoryWindow };

const OID = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const MAX_WINDOWS = 24;
const CHANGES = new Set(['added', 'modified', 'deleted', 'renamed']);

export class CodeHistoryGraph {
  constructor(private db: Connection, private scope: GraphScope) {}

  private async query<T>(query: string, params: Record<string, ParamValue> = {}) {
    return (await this.db.queryAsync(query, { ...this.scope, ...params })).rows as unknown as T[];
  }

  private key(path: string, limit: number) {
    if (relativeFile(path) !== path || !Number.isInteger(limit) || limit < 1 || limit > 250 || !OID.test(this.scope.commit)) {
      throw new Error('Invalid code history query.');
    }
    return digest(this.scope.branchKey, this.scope.worktree, this.scope.commit, path, String(limit));
  }

  async read(path: string, limit: number): Promise<CodeHistoryWindow | null> {
    const id = this.key(path, limit);
    const [view] = await this.query<{ shallow: boolean }>('MATCH (w:CodeHistoryView {id:$id}) RETURN w.shallow AS shallow', { id });
    if (!view) return null;
    const rows = await this.query<CodeHistoryWindow['items'][number]>(`
      MATCH (:CodeHistoryView {id:$id})-[:HAS_CODE_CHANGE]->(d:CodeChange)-[:OBSERVED_IN]->(c:Commit)
      MATCH (d)-[:CHANGED_FILE]->(f:File)
      RETURN c.id AS commit, d.parents AS parents, d.timestamp AS timestamp, d.kind AS change, f.id AS path,
        d.previousPath AS previousPath ORDER BY d.ordinal LIMIT $limit`, { id, limit });
    return { head: this.scope.commit, shallow: view.shallow, limit,
      items: rows.map(({ previousPath, ...item }) => previousPath ? { ...item, previousPath } : item) };
  }

  async save(path: string, window: CodeHistoryWindow): Promise<CodeHistoryWindow> {
    const { limit, head, items, shallow } = window;
    const id = this.key(path, limit);
    if (head !== this.scope.commit || typeof shallow !== 'boolean' || items.length > limit) throw new Error('Invalid code history window.');
    for (const item of items) {
      if (!OID.test(item.commit) || item.parents.length > 16 || item.parents.some(parent => !OID.test(parent)) ||
          !Number.isSafeInteger(item.timestamp) || item.timestamp < 0 || !CHANGES.has(item.change) ||
          relativeFile(item.path) !== item.path || item.previousPath && relativeFile(item.previousPath) !== item.previousPath) {
        throw new Error('Invalid code history change.');
      }
    }
    if (await this.read(path, limit)) return window;
    const oldest = await this.query<{ id: string }>(`
      MATCH (w:CodeHistoryView) RETURN w.id AS id ORDER BY w.createdAt, id LIMIT $limit`, { limit: MAX_WINDOWS });
    if (oldest.length >= MAX_WINDOWS) await this.remove(oldest[0].id);
    await this.query(`
      MERGE (p:Project {id:$projectId}) ON CREATE SET p.name = $project
      CREATE (w:CodeHistoryView {id:$id, head:$commit, branchKey:$branchKey, worktree:$worktree, shallow:$shallow, createdAt:$at})
      CREATE (p)-[:HAS_CODE_HISTORY]->(w)`, { id, shallow, at: Date.now() });
    for (let offset = 0; offset < items.length; offset += 64) {
      const rows: ParamValue[] = items.slice(offset, offset + 64).map((item, i) => ({
        ...item, key: digest(id, String(offset + i)), ordinal: offset + i, previousPath: item.previousPath ?? '',
      }));
      await this.query(`
        MATCH (w:CodeHistoryView {id:$id}) UNWIND $rows AS row
        MERGE (c:Commit {id:row.commit}) ON CREATE SET c.sha = row.commit
        MERGE (f:File {id:row.path}) ON CREATE SET f.relativePath = row.path, f.basename = last(split(row.path, '/'))
        CREATE (d:CodeChange {id:row.key, ordinal:row.ordinal, timestamp:row.timestamp, kind:row.change,
          previousPath:row.previousPath, parents:row.parents})
        CREATE (w)-[:HAS_CODE_CHANGE]->(d) CREATE (d)-[:OBSERVED_IN]->(c) CREATE (d)-[:CHANGED_FILE]->(f)`, { id, rows });
    }
    return window;
  }

  async clearView() {
    const windows = await this.query<{ id: string }>(`
      MATCH (w:CodeHistoryView {branchKey:$branchKey, worktree:$worktree}) RETURN w.id AS id LIMIT $limit`,
    { limit: MAX_WINDOWS });
    for (const window of windows) await this.remove(window.id);
  }

  private async remove(id: string) {
    const changes = await this.query<{ commit: string; file: string }>(`
      MATCH (:CodeHistoryView {id:$id})-[:HAS_CODE_CHANGE]->(d:CodeChange)-[:OBSERVED_IN]->(c:Commit)
      MATCH (d)-[:CHANGED_FILE]->(f:File) RETURN c.id AS commit, f.id AS file`, { id });
    await this.query('MATCH (:CodeHistoryView {id:$id})-[:HAS_CODE_CHANGE]->(d:CodeChange) DETACH DELETE d', { id });
    await this.query('MATCH (w:CodeHistoryView {id:$id}) DETACH DELETE w', { id });
    if (!changes.length) return;
    await this.query(`
      UNWIND $commits AS id MATCH (c:Commit {id:id}) OPTIONAL MATCH (c)--(other)
      WITH c, count(other) AS uses WHERE uses = 0 DELETE c`, { commits: [...new Set(changes.map(item => item.commit))] });
    await this.query(`
      UNWIND $files AS id MATCH (f:File {id:id}) OPTIONAL MATCH (f)--(other)
      WITH f, count(other) AS uses WHERE uses = 0 DELETE f`, { files: [...new Set(changes.map(item => item.file))] });
  }
}
