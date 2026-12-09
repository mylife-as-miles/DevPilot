import type { Connection, ParamValue } from '@relate/relate';
import { z } from 'zod';
import {
  HANDOVER_MAX_BYTES, type HandoverCheckpoint, type HandoverMemory, type HandoverOverview, type HandoverReceipt,
  type HandoverState, type HandoverTask, type HandoverTransfer,
} from '../../shared/handover';
import type { GraphScope } from './graph';
import type { ProviderId } from '../../shared/protocol';
import { digest, relativeFile, visibleText } from './scope';

type Overview = Omit<HandoverOverview, 'policy'>;
export type HandoverGraphRequest =
  | { type: 'handover.overview'; sessionId: string; id?: string }
  | { type: 'handover.task'; task: HandoverTask }
  | { type: 'handover.checkpoint'; checkpoint: HandoverCheckpoint; retention: number }
  | { type: 'handover.prepare'; transfer: HandoverTransfer; retention?: number; maxAutomatic?: number }
  | { type: 'handover.owner'; sessionId: string; taskId?: string; from: ProviderId; to: ProviderId; at: number }
  | { type: 'handover.transition'; sessionId: string; id: string; from: HandoverState[]; to: HandoverState; at: number;
      submissionId?: string; receipt?: HandoverReceipt; destinationLeg?: string }
  | { type: 'handover.memory'; sessionId: string; checkpointId: string; limit: number; symbols?: boolean };

export type HandoverGraphResult = Overview | HandoverTask | HandoverCheckpoint | HandoverTransfer | HandoverMemory[] | null;
type Request<T> = Extract<HandoverGraphRequest, { type: T }>;
type ReadType = 'handover.overview' | 'handover.memory';
type Payload = { payload: string };
type TaskRow = Payload & Pick<HandoverTask, 'owner' | 'updatedAt'>;

const MAX_HISTORY = 48;
const MAX_TASKS = 12;
const MAX_CHECKPOINTS = 64;
const MAX_MEMORIES = 10;
const MAX_AUTOMATIC = 6;
const checkedText = (max: number) => z.string().min(1).max(max).refine(text =>
  visibleText(text) === text && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text));
const idSchema = z.string().regex(/^[a-z\d_.:/-]{1,180}$/i);
const relativePath = checkedText(300).refine(file => relativeFile(file) === file);
const sha = z.string().regex(/^(?:[\da-f]{40}|[\da-f]{64})$/i);
const legIdentity = z.string().regex(/^[\da-f]{64}$/);
const count = z.number().int().nonnegative();
const at = count.refine(Number.isSafeInteger);
const provider = z.enum(['claude', 'codex', 'opencode', 'demo']);
const lifecycle = z.enum(['prepared', 'offering', 'delivered', 'uncertain', 'cancelled', 'superseded']);
const requirement = z.object({ itemId: idSchema, text: checkedText(2400), source: z.enum(['user', 'specified']) }).strict();
const taskSchema = z.object({
  id: idSchema, sessionId: idSchema, objective: requirement, requirements: z.array(requirement).max(16),
  status: z.enum(['active', 'paused', 'blocked', 'awaiting_verification', 'completed', 'abandoned']),
  owner: provider, createdAt: at, updatedAt: at, revision: count.min(1),
}).strict();
const evidenceSchema = z.object({
  id: idSchema, itemId: idSchema, category: z.enum(['test', 'build', 'typecheck', 'lint', 'command']),
  outcome: z.enum(['succeeded', 'failed', 'interrupted', 'unknown']), exitCode: z.number().int().optional(),
  fingerprint: checkedText(180).optional(),
}).strict().refine(e => (e.outcome !== 'succeeded' || e.exitCode === 0) &&
  (e.outcome !== 'failed' || e.exitCode !== 0));
const workspaceSchema = z.object({
  branch: checkedText(512).or(z.literal('')), commit: sha.or(z.literal('')), worktree: idSchema.or(z.literal('')),
  fingerprint: checkedText(180).optional(), state: z.enum(['clean', 'dirty', 'unknown']),
  completeness: z.enum(['complete', 'partial', 'unavailable']), operation: z.enum(['merge', 'rebase', 'cherry-pick']).optional(),
  changes: z.array(z.object({
    path: relativePath, previousPath: relativePath.optional(), staged: checkedText(24).optional(), working: checkedText(24).optional(),
    attribution: z.enum(['observed', 'previously_dirty', 'unknown']),
  }).strict()).max(64),
}).strict();
const checkpointSchema = z.object({
  id: idSchema, taskId: idSchema, taskRevision: count.min(1), sessionId: idSchema, sourceTurnId: idSchema.optional(),
  provider, model: checkedText(180).or(z.literal('')), createdAt: at,
  reason: z.enum(['turn', 'interrupted', 'failed', 'limit', 'manual', 'agent', 'delegate']), workspace: workspaceSchema,
  observedFiles: z.array(relativePath).max(48), files: z.array(relativePath).max(48), symbols: z.array(idSchema).max(24),
  progress: z.array(z.object({ text: checkedText(700), state: z.enum(['planned', 'in_progress', 'implemented', 'blocked', 'unknown']),
    source: z.enum(['todo', 'agent', 'delegate']) }).strict()).max(36),
  evidence: z.array(evidenceSchema).max(16), candidateRequirement: requirement.optional(),
}).strict();
const receiptSchema = z.object({
  bytes: count.min(1).max(HANDOVER_MAX_BYTES), taskRevision: count.min(1), checkpointId: idSchema,
  memory: z.array(z.object({ id: idSchema, revision: at }).strict()).max(MAX_MEMORIES), generation: idSchema.optional(),
  files: z.array(relativePath).max(48), omitted: z.array(checkedText(160)).max(16), delta: z.boolean(), destinationLeg: legIdentity.optional(),
}).strict();
const transferSchema = z.object({
  id: idSchema, taskId: idSchema, checkpointId: idSchema, sessionId: idSchema, from: provider, to: provider, state: lifecycle,
  reason: z.enum(['switch', 'account', 'limit']), createdAt: at, updatedAt: at, submissionId: idSchema.optional(),
  manifest: receiptSchema.optional(),
}).strict();

const transitions: Record<HandoverState, HandoverState[]> = {
  prepared: ['offering', 'cancelled', 'superseded'],
  offering: ['prepared', 'delivered', 'uncertain'],
  uncertain: ['delivered', 'cancelled', 'superseded'],
  delivered: [], cancelled: [], superseded: [],
};

const checkpointPath = '(s:HandoverSession {id:$session})-[:TRACKS_WORK]->(w:WorkItem)-[:HAS_CHECKPOINT]->(c:HandoverCheckpoint)';
const transferPath = '(s:HandoverSession {id:$session})-[:RECORDED_HANDOVER]->(h:Handover)';
const memoryProjection = `m.id AS id, m.kind AS kind, m.title AS title,
  m.verification AS verification, m.updatedAt AS updatedAt, m.content AS content`;
const terminalTask = (task: HandoverTask) => task.status === 'completed' || task.status === 'abandoned';

// All operations use the project's serialized owner. Writes run inside its transaction.
export class HandoverGraph {
  constructor(private db: Connection, private scope: GraphScope, private memoryScope: string) {}

  private async query<T>(cypher: string, params: Record<string, ParamValue> = {}): Promise<T[]> {
    return (await this.db.queryAsync(cypher, { ...this.scope, ...params })).rows as unknown as T[];
  }

  private key(sessionId: string) {
    return digest(this.scope.projectId, this.scope.branchKey, this.scope.worktree, idSchema.parse(sessionId));
  }

  private async current(session: string): Promise<HandoverTask | undefined> {
    const [row] = await this.query<TaskRow>(`
      MATCH (s:HandoverSession {id:$session})-[:TRACKS_WORK]->(w:WorkItem)-[:HAS_TASK_REVISION]->(r:WorkItemRevision)
      WHERE s.activeTask = w.id AND w.revision = r.revision
      RETURN r.payload AS payload, w.owner AS owner, w.updatedAt AS updatedAt`, { session });
    return row && { ...JSON.parse(row.payload) as HandoverTask, owner: row.owner, updatedAt: row.updatedAt };
  }

  private async getCheckpoint(session: string, id: string): Promise<HandoverCheckpoint | undefined> {
    const [row] = await this.query<Payload>(`
      MATCH ${checkpointPath} WHERE c.id = $id RETURN c.payload AS payload`, { session, id });
    if (!row) return;
    const checkpoint = JSON.parse(row.payload) as Omit<HandoverCheckpoint, 'evidence'>;
    const observations = await this.query<Payload>(`
      MATCH (c:HandoverCheckpoint {id:$id})-[:INCLUDES_OBSERVATION]->(e:CheckpointEvidence)
      RETURN e.payload AS payload ORDER BY e.position`, { id });
    return { ...checkpoint, evidence: observations.map(item => JSON.parse(item.payload)) };
  }

  private async getTransfer(session: string, id: string): Promise<HandoverTransfer | undefined> {
    const [row] = await this.query<Payload>(`
      MATCH ${transferPath} WHERE h.id = $id RETURN h.payload AS payload`, { session, id });
    return row && JSON.parse(row.payload) as HandoverTransfer;
  }

  private async overview(request: Request<'handover.overview'>): Promise<Overview> {
    const session = this.key(request.sessionId);
    if (request.id !== undefined) {
      const transfer = await this.getTransfer(session, idSchema.parse(request.id));
      if (!transfer) return { transfers: [] };
      const checkpoint = await this.getCheckpoint(session, transfer.checkpointId);
      const [row] = await this.query<Payload>(`
        MATCH (c:HandoverCheckpoint {id:$checkpoint})-[:CAPTURED_REVISION]->(r:WorkItemRevision)
        RETURN r.payload AS payload`, { checkpoint: transfer.checkpointId });
      const [prior] = await this.query<Payload>(`
        MATCH ${transferPath}-[:TRANSFERS_WORK]->(:WorkItem {id:$task})
        MATCH (s)-[:RECORDED_HANDOVER]->(requested:Handover {id:$id})
        WHERE h.destination = $to AND h.state = 'delivered' AND h.sequence < requested.sequence
        RETURN h.payload AS payload ORDER BY h.sequence DESC LIMIT 1`, { session, id: transfer.id, task: transfer.taskId, to: transfer.to });
      return { task: row && JSON.parse(row.payload) as HandoverTask, checkpoint,
        transfers: [transfer, ...(prior ? [JSON.parse(prior.payload) as HandoverTransfer] : [])] };
    }
    const task = await this.current(session);
    const [last] = task ? await this.query<{ id: string }>(`
      MATCH ${checkpointPath} WHERE w.id = $id
      RETURN c.id AS id ORDER BY c.createdAt DESC, c.id DESC LIMIT 1`, { session, id: task.id }) : [];
    const transfers = await this.query<Payload>(`
      MATCH ${transferPath} RETURN h.payload AS payload ORDER BY h.createdAt DESC, h.id DESC LIMIT $limit`,
    { session, limit: MAX_HISTORY });
    return { task, checkpoint: last ? await this.getCheckpoint(session, last.id) : undefined,
      transfers: transfers.map(row => JSON.parse(row.payload) as HandoverTransfer) };
  }

  private async saveTask(input: HandoverTask) {
    const task = taskSchema.parse(input);
    const session = this.key(task.sessionId);
    const current = await this.current(session);
    if (current?.id === task.id) {
      if (current.revision === task.revision) return current;
      if (task.revision !== current.revision + 1 || task.owner !== current.owner || task.createdAt !== current.createdAt ||
          task.updatedAt < current.updatedAt || current.objective.itemId !== task.objective.itemId ||
          current.objective.text !== task.objective.text || current.objective.source !== task.objective.source) return null;
    } else {
      if (task.revision !== 1 || task.createdAt > task.updatedAt || (await this.query(`
        MATCH (w:WorkItem {id:$id}) RETURN w.id AS id`, { id: task.id }))[0]) return null;
    }
    const payload = JSON.stringify(task);
    if (Buffer.byteLength(payload) > 24_000) return null;
    await this.query(`
      MERGE (p:Project {id:$projectId})
      MERGE (s:HandoverSession {id:$session}) SET s.activeTask = $id
      MERGE (w:WorkItem {id:$id}) ON CREATE SET w.createdAt = $createdAt
      SET w.owner = $owner, w.revision = $revision, w.updatedAt = $updatedAt
      CREATE (r:WorkItemRevision {id:$revisionId, revision:$revision, payload:$payload})
      MERGE (p)-[:HAS_WORK_ITEM]->(w)
      MERGE (s)-[:TRACKS_WORK]->(w)
      CREATE (w)-[:HAS_TASK_REVISION]->(r)`, { id: task.id, session, payload, createdAt: task.createdAt, updatedAt: task.updatedAt,
      owner: task.owner, revision: task.revision, revisionId: digest(task.id, String(task.revision)) });
    if (current && (current.id !== task.id || terminalTask(task))) await this.supersedePrepared(session, task.updatedAt);
    if (task.revision === 1) await this.pruneTasks(session, task.id);
    else await this.pruneRevisions(session, task.id);
    return task;
  }

  private async saveCheckpoint(input: HandoverCheckpoint, keep: number) {
    const checkpoint = checkpointSchema.parse(input);
    const session = this.key(checkpoint.sessionId);
    const previous = await this.getCheckpoint(session, checkpoint.id);
    if (previous) return previous;
    const { workspace, id } = checkpoint;
    const task = await this.current(session);
    if (!task || task.id !== checkpoint.taskId || task.revision !== checkpoint.taskRevision || workspace.branch !== this.scope.branch ||
        workspace.worktree !== this.scope.worktree || workspace.commit !== this.scope.commit || (await this.query(`
        MATCH (c:HandoverCheckpoint {id:$id}) RETURN c.id AS id`, { id }))[0]) return null;
    const { evidence, ...body } = checkpoint;
    const payload = JSON.stringify(body);
    if (Buffer.byteLength(payload) > 38_400) return null;
    const params = { session, id, task: task.id, revision: task.revision, payload, createdAt: checkpoint.createdAt };
    await this.query(`
      MATCH (s:HandoverSession {id:$session})-[:TRACKS_WORK]->(w:WorkItem {id:$task})
        -[:HAS_TASK_REVISION]->(r:WorkItemRevision {revision:$revision})
      MERGE (source:Session {id:$sessionId})
      CREATE (c:HandoverCheckpoint {id:$id, createdAt:$createdAt, payload:$payload})
      CREATE (w)-[:HAS_CHECKPOINT]->(c)
      CREATE (c)-[:CAPTURED_REVISION]->(r)
      MERGE (c)-[:CAPTURED_FROM]->(source)`, { ...params, sessionId: checkpoint.sessionId });
    if (workspace.commit) await this.query(`
      MATCH (c:HandoverCheckpoint {id:$id})
      MERGE (revision:Commit {id:$commit}) ON CREATE SET revision.sha = $commit, revision.branch = $branch
      MERGE (c)-[:AT_COMMIT]->(revision)`, { id });
    const files = [...new Set([...checkpoint.observedFiles, ...checkpoint.files, ...workspace.changes.map(change => change.path)])].slice(0, 48);
    if (files.length) await this.query(`
      MATCH (c:HandoverCheckpoint {id:$id}) UNWIND $files AS path
      MERGE (f:File {id:path}) ON CREATE SET f.relativePath = path, f.basename = last(split(path, '/'))
      MERGE (c)-[:REFERENCES_FILE]->(f)`, { id, files });
    if (checkpoint.symbols.length) await this.linkSymbols(checkpoint);
    for (const [position, item] of evidence.entries()) await this.query(`
      MATCH (c:HandoverCheckpoint {id:$id})
      CREATE (e:CheckpointEvidence {id:$evidence, payload:$payload, position:$position})
      CREATE (c)-[:INCLUDES_OBSERVATION]->(e)`, { id, evidence: digest(id, item.id, String(position)), payload: JSON.stringify(item), position });
    await this.pruneCheckpoints(session, task.id, id, this.retention(keep, MAX_CHECKPOINTS));
    return checkpoint;
  }

  private async linkSymbols(checkpoint: HandoverCheckpoint) {
    const scopeId = digest(this.scope.branchKey, this.scope.worktree);
    await this.query(`
      MATCH (v:SemanticView {id:$view}), (c:HandoverCheckpoint {id:$id})
      UNWIND $symbols AS symbol
      MATCH (g:SemanticGeneration {state:'published', commit:$commit, scopeId:$scopeId, mode:'committed'})
        -[:HAS_SEMANTIC_ENTRY]->(:SemanticEntry)-[:USES_ARTIFACT]->(:SemanticArtifact)
        -[:DECLARES_SEMANTIC]->(:SemanticDeclaration)-[:REPRESENTS]->(i:SemanticIdentity {id:symbol})
      WHERE g.id = v.active
      MERGE (c)-[:REFERENCES_SYMBOL]->(i)`, { id: checkpoint.id, symbols: checkpoint.symbols, scopeId, view: digest(scopeId, 'committed') });
  }

  private async prepare(input: HandoverTransfer, retention?: number, maxAutomatic?: number) {
    const transfer = transferSchema.parse(input);
    const session = this.key(transfer.sessionId);
    const existing = await this.getTransfer(session, transfer.id);
    if (existing) return existing;
    if (transfer.state !== 'prepared' || transfer.submissionId || transfer.manifest || transfer.updatedAt !== transfer.createdAt ||
        transfer.from === transfer.to && transfer.reason === 'switch') return null;
    const task = await this.current(session);
    const checkpoint = await this.getCheckpoint(session, transfer.checkpointId);
    if (!task || terminalTask(task) || task.id !== transfer.taskId || task.owner !== transfer.from ||
        !checkpoint || checkpoint.taskId !== task.id || checkpoint.taskRevision !== task.revision || checkpoint.provider !== transfer.from) return null;
    if ((await this.query(`MATCH (h:Handover {id:$id}) RETURN h.id AS id`, { id: transfer.id }))[0] ||
        (await this.query(`MATCH ${transferPath} WHERE h.state = 'offering' RETURN h.id AS id LIMIT 1`, { session }))[0]) return null;
    const automatic = transfer.reason === 'limit';
    if (automatic) {
      const cap = Math.min(MAX_AUTOMATIC, count.parse(maxAutomatic ?? 1));
      const [row] = await this.query<{ used: number }>(`
        MATCH (s:HandoverSession {id:$session})-[:TRACKS_WORK]->(w:WorkItem {id:$task})
        RETURN coalesce(w.automaticHandovers, 0) AS used`, { session, task: task.id });
      if (!row || row.used >= cap) return null;
    }
    await this.supersedePrepared(session, transfer.createdAt);
    await this.query(`
      MATCH (s:HandoverSession {id:$session})-[:TRACKS_WORK]->(w:WorkItem {id:$task})-[:HAS_CHECKPOINT]->(c:HandoverCheckpoint {id:$checkpoint})
      SET s.latestTransfer = $id, s.transferSequence = coalesce(s.transferSequence, 0) + 1,
        w.automaticHandovers = coalesce(w.automaticHandovers, 0) + $charge
      CREATE (h:Handover {id:$id, state:'prepared', createdAt:$createdAt, payload:$payload, destination:$to, sequence:s.transferSequence})
      CREATE (s)-[:RECORDED_HANDOVER]->(h)
      CREATE (h)-[:TRANSFERS_WORK]->(w)
      CREATE (h)-[:USES_CHECKPOINT]->(c)`, { session, task: task.id, checkpoint: checkpoint.id, id: transfer.id,
      createdAt: transfer.createdAt, to: transfer.to, charge: automatic ? 1 : 0, payload: JSON.stringify(transfer) });
    await this.query(`
      MATCH ${transferPath} WHERE h.id <> $id AND h.state IN ['delivered','uncertain','cancelled','superseded']
      WITH h ORDER BY h.createdAt DESC, h.id DESC SKIP $keep LIMIT $limit DETACH DELETE h`,
    { session, id: transfer.id, keep: this.retention(retention ?? MAX_HISTORY, MAX_HISTORY), limit: MAX_HISTORY });
    return transfer;
  }

  private async supersedePrepared(session: string, timestamp: number) {
    const candidates = await this.query<Payload>(`
      MATCH ${transferPath} WHERE h.state = 'prepared' RETURN h.payload AS payload LIMIT $limit`, { session, limit: MAX_HISTORY });
    for (const candidate of candidates) {
      const prior = JSON.parse(candidate.payload) as HandoverTransfer;
      await this.updateTransfer({ ...prior, state: 'superseded', updatedAt: Math.max(timestamp, prior.updatedAt) });
    }
  }

  private async changeOwner(request: Request<'handover.owner'>) {
    const session = this.key(request.sessionId);
    const from = provider.parse(request.from), to = provider.parse(request.to);
    const stamp = at.parse(request.at);
    const task = await this.current(session);
    if (!task || terminalTask(task) || task.createdAt > stamp || request.taskId !== undefined && task.id !== idSchema.parse(request.taskId)) return null;
    if (task.owner !== from) return task.owner === to ? task : null;
    if (stamp < task.updatedAt) return null;
    const updatedAt = Math.max(stamp, task.updatedAt);
    await this.query(`
      MATCH (s:HandoverSession {id:$session})-[:TRACKS_WORK]->(w:WorkItem {id:$id})
      WHERE s.activeTask = w.id AND w.owner = $from
      SET w.owner = $to, w.updatedAt = $updatedAt`, { session, id: task.id, from, to, updatedAt });
    return { ...task, owner: to, updatedAt };
  }

  private async transition(request: Request<'handover.transition'>) {
    const session = this.key(request.sessionId);
    const current = await this.getTransfer(session, idSchema.parse(request.id));
    if (!current) return null;
    const to = lifecycle.parse(request.to);
    const submissionId = request.submissionId && idSchema.parse(request.submissionId);
    const receipt = request.receipt && receiptSchema.parse(request.receipt);
    const destinationLeg = request.destinationLeg === undefined ? undefined : legIdentity.parse(request.destinationLeg);
    if (to !== 'delivered' && (destinationLeg || receipt?.destinationLeg)) return null;
    if (to !== 'offering' && current.state === to && (!submissionId || current.submissionId === submissionId)) return current;
    if (!request.from.includes(current.state) || !transitions[current.state].includes(to)) return null;
    const now = Math.max(current.updatedAt, at.parse(request.at));
    const next: HandoverTransfer = { ...current, state: to, updatedAt: now };
    if (to === 'offering') {
      const active = await this.current(session);
      const checkpoint = await this.getCheckpoint(session, current.checkpointId);
      if (!submissionId || !receipt || receipt.checkpointId !== current.checkpointId || !active || active.id !== current.taskId ||
          active.owner !== current.from || terminalTask(active) || !checkpoint || receipt.taskRevision !== checkpoint.taskRevision ||
          active.revision !== checkpoint.taskRevision ||
          !await this.currentMemory(receipt)) return null;
      next.submissionId = submissionId;
      next.manifest = receipt;
    } else if (current.state === 'offering' || to === 'delivered') {
      if (!submissionId || current.submissionId !== submissionId) return null;
    }
    if (to === 'prepared') {
      delete next.submissionId;
      delete next.manifest;
    }
    if (to === 'delivered') {
      const leg = destinationLeg ?? receipt?.destinationLeg;
      if (leg && next.manifest) next.manifest = { ...next.manifest, destinationLeg: leg };
      // Late acceptance remains visible. Only the still-current transfer may change ownership.
      await this.query(`
        MATCH (s:HandoverSession {id:$session})-[:TRACKS_WORK]->(w:WorkItem {id:$task})
        WHERE s.activeTask = w.id AND s.latestTransfer = $id AND w.owner = $prior
        SET w.owner = $owner, w.updatedAt = CASE WHEN w.updatedAt > $at THEN w.updatedAt ELSE $at END`,
      { session, id: current.id, task: current.taskId, prior: current.from, owner: current.to, at: now });
    }
    await this.updateTransfer(next);
    return next;
  }

  private async currentMemory(receipt: HandoverReceipt) {
    if (!receipt.memory.length) return true;
    const rows = await this.query<{ id: string; revision: number }>(`
      UNWIND $ids AS id MATCH (m:Memory {id:id})
      WHERE ${this.memoryScope} AND m.lifecycle = 'active' AND m.verification <> 'disputed'
      RETURN m.id AS id, m.updatedAt AS revision`, { ids: receipt.memory.map(item => item.id) });
    return receipt.memory.every(item => rows.some(row => row.id === item.id && row.revision === item.revision));
  }

  private async updateTransfer(transfer: HandoverTransfer) {
    await this.query('MATCH (h:Handover {id:$id}) SET h.payload = $payload, h.state = $state',
      { id: transfer.id, payload: JSON.stringify(transfer), state: transfer.state });
  }

  private async memory(request: Request<'handover.memory'>): Promise<HandoverMemory[]> {
    const id = idSchema.parse(request.checkpointId);
    const session = this.key(request.sessionId);
    const limit = Math.min(MAX_MEMORIES, count.min(1).parse(request.limit));
    const origin = `${checkpointPath} WHERE c.id = $id`;
    const scopeId = digest(this.scope.branchKey, this.scope.worktree);
    const params = { id, session, limit: limit * 2, scopeId, view: digest(scopeId, 'committed') };
    const candidates = new Map<string, HandoverMemory>();
    const paths = [
      ['file', 'MATCH (c)-[:REFERENCES_FILE]->(:File)<-[:RELATES_TO]-(m:Memory)'],
      ['file_task', 'MATCH (c)-[:REFERENCES_FILE]->(:File)<-[:MODIFIED]-(:Task)-[:PRODUCED_MEMORY]->(m:Memory)'],
      ...(request.symbols === false ? [] : [['symbol', `
        MATCH (c)-[:REFERENCES_SYMBOL]->(i:SemanticIdentity)<-[:RELATES_TO_SYMBOL]-(m:Memory)
        MATCH (v:SemanticView {id:$view})
        MATCH (i)<-[:REPRESENTS]-(:SemanticDeclaration)<-[:DECLARES_SEMANTIC]-(:SemanticArtifact)
          <-[:USES_ARTIFACT]-(:SemanticEntry)<-[:HAS_SEMANTIC_ENTRY]-(g:SemanticGeneration {state:'published', commit:$commit, scopeId:$scopeId})
        WHERE g.id = v.active WITH m`]] as const),
    ] as const;
    for (const [path, pattern] of paths) {
      const rows = await this.query<Omit<HandoverMemory, 'path'>>(`MATCH ${origin} ${pattern}
        WHERE ${this.memoryScope} AND m.lifecycle = 'active' AND m.verification <> 'disputed'
        RETURN DISTINCT ${memoryProjection} ORDER BY updatedAt DESC, id LIMIT $limit`, params);
      for (const row of rows) if (!candidates.has(row.id)) candidates.set(row.id, { ...row, content: row.content.slice(0, 900), path });
    }
    const weights = { user_confirmed: 6, tool_verified: 4, agent_reported: 1, unverified: 0, disputed: -10 };
    const ordered = [...candidates.values()].sort((a, b) => weights[b.verification] - weights[a.verification] ||
      b.updatedAt - a.updatedAt || a.id.localeCompare(b.id)).slice(0, limit);
    if (!ordered.length) return [];
    const found = await this.query<{ id: string; evidenceIds: string[] }>(`
      UNWIND $ids AS id MATCH (m:Memory {id:id})-[:SUPPORTED_BY]->(e:Evidence)
      WITH id, e ORDER BY e.timestamp DESC
      RETURN id, collect(e.id)[..4] AS evidenceIds`, { ids: ordered.map(item => item.id) });
    const evidence = new Map(found.map(item => [item.id, item.evidenceIds]));
    return ordered.map(item => ({ ...item, evidenceIds: evidence.get(item.id) ?? [] }));
  }

  private retention(input: number, max: number) { return Math.min(max, Math.max(1, count.parse(input))); }

  private async pruneTasks(session: string, current: string) {
    const retired = await this.query<{ id: string }>(`
      MATCH (s:HandoverSession {id:$session})-[:TRACKS_WORK]->(w:WorkItem)
      WHERE w.id <> $current
      WITH w ORDER BY w.createdAt DESC, w.id DESC SKIP $keep LIMIT $limit
      OPTIONAL MATCH (w)<-[:TRANSFERS_WORK]-(h:Handover)
      WITH w, count(h) AS refs WHERE refs = 0 RETURN w.id AS id`, { session, current, keep: MAX_TASKS - 1, limit: MAX_TASKS });
    for (const { id } of retired) {
      await this.pruneCheckpoints(session, id, '', 0);
      await this.query(`MATCH (w:WorkItem {id:$id})-[:HAS_TASK_REVISION]->(r:WorkItemRevision) DETACH DELETE r`, { id });
      await this.query('MATCH (w:WorkItem {id:$id}) DETACH DELETE w', { id });
    }
  }

  private async pruneRevisions(session: string, task: string) {
    await this.query(`
      MATCH (s:HandoverSession {id:$session})-[:TRACKS_WORK]->(w:WorkItem {id:$task})-[:HAS_TASK_REVISION]->(r:WorkItemRevision)
      WHERE r.revision < w.revision
      OPTIONAL MATCH (r)<-[:CAPTURED_REVISION]-(c:HandoverCheckpoint)
      WITH r, count(c) AS uses WHERE uses = 0 DETACH DELETE r`, { session, task });
  }

  private async pruneCheckpoints(session: string, task: string, current: string, keep: number) {
    const retired = await this.query<{ id: string }>(`
      MATCH ${checkpointPath} WHERE w.id = $task AND c.id <> $current
      WITH c ORDER BY c.createdAt DESC, c.id DESC SKIP $keep LIMIT $limit
      OPTIONAL MATCH (c)<-[:USES_CHECKPOINT]-(h:Handover)
      WITH c, count(h) AS refs WHERE refs = 0 RETURN c.id AS id`,
    { session, task, current, keep: current ? keep - 1 : keep, limit: MAX_CHECKPOINTS * 2 });
    if (!retired.length) return;
    const params = { ids: retired.map(row => row.id) };
    const refs = await this.query<{ id: string; label: string }>(`
      UNWIND $ids AS id MATCH (c:HandoverCheckpoint {id:id})--(n)
      RETURN DISTINCT n.id AS id, head(labels(n)) AS label`, params);
    await this.query(`UNWIND $ids AS id MATCH (:HandoverCheckpoint {id:id})-[:INCLUDES_OBSERVATION]->(e:CheckpointEvidence) DETACH DELETE e`, params);
    await this.query('UNWIND $ids AS id MATCH (c:HandoverCheckpoint {id:id}) DETACH DELETE c', params);
    // Scope cleanup to the shared anchors used by retired checkpoints.
    for (const label of ['File', 'Commit', 'SemanticIdentity']) {
      const ids = refs.filter(row => row.label === label).map(row => row.id);
      if (ids.length) await this.query(`UNWIND $ids AS id MATCH (n:${label} {id:id}) OPTIONAL MATCH (n)--(remaining)
        WITH n, count(remaining) AS uses WHERE uses = 0 DELETE n`, { ids });
    }
    await this.pruneRevisions(session, task);
  }

  read(request: Request<ReadType>): Promise<HandoverGraphResult> {
    return request.type === 'handover.overview' ? this.overview(request) : this.memory(request);
  }

  write(request: Exclude<HandoverGraphRequest, Request<ReadType>>): Promise<HandoverGraphResult> {
    switch (request.type) {
      case 'handover.task': return this.saveTask(request.task);
      case 'handover.checkpoint': return this.saveCheckpoint(request.checkpoint, request.retention);
      case 'handover.prepare': return this.prepare(request.transfer, request.retention, request.maxAutomatic);
      case 'handover.owner': return this.changeOwner(request);
      case 'handover.transition': return this.transition(request);
    }
  }
}
