import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CodePublication, SemanticFile } from '../../shared/code-intelligence';
import type { HandoverCheckpoint, HandoverReceipt, HandoverTask, HandoverTransfer } from '../../shared/handover';
import { DatabaseOwners } from '../../server/intelligence/database';
import type { Draft, GraphScope } from '../../server/intelligence/graph';
import { digest } from '../../server/intelligence/scope';

vi.setConfig({ testTimeout: 20_000 });
const cleanup: (() => Promise<unknown>)[] = [];
const scope: GraphScope = { projectId: 'checkout', project: 'Checkout', branchKey: 'main', branch: 'main', worktree: 'base', commit: 'a'.repeat(40) };
const file = 'src/checkout.ts';

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'devpilot-handover-graph-'));
  const open = () => {
    const owner = new DatabaseOwners(path.join(root, 'intelligence'));
    cleanup.push(() => owner.dispose());
    return owner;
  };
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  return { open, store: path.join(root, 'intelligence', 'projects', scope.projectId, 'knowledge') };
}

function task(overrides: Partial<HandoverTask> = {}): HandoverTask {
  return {
    id: 'active-task', sessionId: 'checkout-chat', objective: { itemId: 'user-input', text: 'Add an alternate checkout method.', source: 'user' },
    requirements: [], status: 'active', owner: 'claude', createdAt: 1, updatedAt: 1, revision: 1, ...overrides,
  };
}

function checkpoint(item: HandoverTask, overrides: Partial<HandoverCheckpoint> = {}): HandoverCheckpoint {
  return {
    id: 'checkpoint', taskId: item.id, taskRevision: item.revision, sessionId: item.sessionId,
    sourceTurnId: 'turn-one', provider: item.owner, model: 'test', createdAt: 2,
    reason: 'turn', workspace: { branch: scope.branch, commit: scope.commit, worktree: scope.worktree, fingerprint: 'clean-capture', state: 'clean',
      completeness: 'complete', changes: [] }, observedFiles: [file], files: [file], symbols: [],
    progress: [{ text: 'Add a checkout handler', state: 'implemented', source: 'agent' }],
    evidence: [{ id: 'test-evidence', itemId: 'tool', category: 'test', outcome: 'succeeded', exitCode: 0 }],
    ...overrides,
  };
}

function transfer(item: HandoverTask, captured: HandoverCheckpoint, overrides: Partial<HandoverTransfer> = {}): HandoverTransfer {
  return { id: 'transfer', taskId: item.id, checkpointId: captured.id, sessionId: item.sessionId, from: item.owner,
    to: 'codex', state: 'prepared', reason: 'switch', createdAt: 3, updatedAt: 3, ...overrides };
}

function receipt(captured: HandoverCheckpoint, memory: HandoverReceipt['memory'] = []): HandoverReceipt {
  return { bytes: 402, taskRevision: captured.taskRevision, checkpointId: captured.id, memory, files: [file], omitted: [], delta: false };
}

function olderMemory(id: string, overrides: Partial<Draft> = {}): Draft {
  const taskId = `earlier-task-${id}`;
  return {
    id, hash: id, scope: 'project', kind: 'architectural_decision', title: 'Receipt compatibility',
    content: 'Legacy terminals require numeric receipt identifiers.', files: [], modified: [file], related: [], terms: ['receipt'],
    task: taskId, taskTitle: 'Resolve terminal compatibility', outcome: 'completed', evidence: [{
      id: `evidence-${id}`, sourceType: 'user', sessionId: 'historic-chat', turnId: '', taskId, itemId: '', provider: 'user', model: '',
      timestamp: 1, branch: scope.branch, commitSha: scope.commit, verification: 'user_confirmed',
    }], ...overrides,
  };
}

afterEach(async () => {
  for (const action of cleanup.splice(0).reverse()) await action();
});

describe('native handover graph', () => {
  it('recovers task revisions, a checkpoint, and an uncertain delivery after reopening without transferring ownership twice', async () => {
    const { open } = await fixture();
    const owner = open();
    const item = task();
    const captured = checkpoint(item);
    const record = transfer(item, captured);
    const overview = { type: 'handover.overview', sessionId: item.sessionId } as const;
    expect(await owner.execute(scope, { type: 'handover.task', task: item })).toEqual(item);
    expect(await owner.execute(scope, { type: 'handover.checkpoint', checkpoint: captured, retention: 2 })).toEqual(captured);
    expect(await owner.execute(scope, { type: 'handover.checkpoint', checkpoint: captured, retention: 2 })).toEqual(captured);
    expect(await owner.execute(scope, { type: 'handover.prepare', transfer: record })).toEqual(record);
    const metadata = receipt(captured);
    const offering = { type: 'handover.transition', id: record.id, sessionId: item.sessionId,
      from: ['prepared'], to: 'offering', at: 4, submissionId: 'submission-a', receipt: metadata } as const;
    expect(await owner.execute(scope, { ...offering, from: [...offering.from] })).toMatchObject({ state: 'offering', manifest: metadata });
    expect(await owner.execute(scope, { ...offering, from: [...offering.from] })).toBeNull();
    expect(await owner.execute(scope, { type: 'handover.transition', id: record.id, sessionId: item.sessionId,
      from: ['offering'], to: 'uncertain', at: 5, submissionId: 'submission-a' })).toMatchObject({ state: 'uncertain' });
    await owner.dispose();

    const reopened = open();
    expect(await reopened.execute(scope, overview)).toMatchObject({ task: item, checkpoint: captured, transfers: [{ id: record.id, state: 'uncertain' }] });
    const request = { type: 'handover.transition', id: record.id, sessionId: item.sessionId, from: ['uncertain'], to: 'delivered', at: 6 } as const;
    expect(await reopened.execute(scope, { ...request, from: [...request.from], submissionId: 'another-submission' })).toBeNull();
    const destinationLeg = digest('trusted destination leg');
    const delivered = { ...request, from: [...request.from], submissionId: 'submission-a', destinationLeg };
    expect(await reopened.execute(scope, { ...delivered, receipt: { ...metadata, files: [], bytes: 18 } })).toMatchObject({
      state: 'delivered', updatedAt: 6, manifest: { ...metadata, destinationLeg },
    });
    expect(await reopened.execute(scope, { ...delivered, at: 7 })).toMatchObject({ state: 'delivered', updatedAt: 6 });
    expect(await reopened.execute(scope, overview)).toMatchObject({ task: { owner: 'codex', revision: 1 }, transfers: [{ id: record.id, state: 'delivered' }] });
    const updated = task({ owner: 'codex', revision: 2, updatedAt: 8, requirements: [{ itemId: 'user-input-two', source: 'user', text: 'Keep both payment methods.' }] });
    expect(await reopened.execute(scope, { type: 'handover.task', task: updated })).toEqual(updated);
    expect(await reopened.execute(scope, { type: 'handover.task', task: item })).toBeNull();
    expect(await reopened.execute(scope, { ...overview, id: record.id })).toMatchObject({ task: item, checkpoint: captured });
    expect(await reopened.execute(scope, { ...overview, sessionId: 'unrelated' })).toEqual({ transfers: [] });
    expect(await reopened.execute({ ...scope, worktree: 'another' }, { ...overview, id: record.id })).toEqual({ transfers: [] });
    expect(await reopened.execute({ ...scope, branchKey: 'other' }, { ...overview, id: record.id })).toEqual({ transfers: [] });
    expect(await reopened.execute({ ...scope, projectId: 'other-project' }, { ...overview, id: record.id })).toEqual({ transfers: [] });
  });

  it('persists a per-task automatic transition budget and charges idempotent preparation only once', async () => {
    const { open } = await fixture();
    const owner = open();
    const item = task();
    const captured = checkpoint(item);
    await owner.execute(scope, { type: 'handover.task', task: item });
    await owner.execute(scope, { type: 'handover.checkpoint', checkpoint: captured, retention: 1 });
    const first = transfer(item, captured, { id: 'first-limit', reason: 'limit' });
    const auto = { type: 'handover.prepare', transfer: first } as const;
    expect(await owner.execute(scope, auto)).toEqual(first);
    expect(await owner.execute(scope, auto)).toEqual(first);
    await owner.dispose();
    const reopened = open();
    const second = transfer(item, captured, { id: 'second-limit', reason: 'limit' });
    expect(await reopened.execute(scope, { ...auto, transfer: second })).toBeNull();
    expect(await reopened.execute(scope, { ...auto, transfer: second, maxAutomatic: 2 })).toEqual(second);
    const third = transfer(item, captured, { id: 'third-limit', reason: 'limit' });
    expect(await reopened.execute(scope, { ...auto, transfer: third, maxAutomatic: 2 })).toBeNull();
    const manual = transfer(item, captured, { id: 'manual-at-limit', reason: 'switch' });
    expect(await reopened.execute(scope, { ...auto, transfer: manual, maxAutomatic: 0 })).toEqual(manual);
    const created = task({ id: 'new-authorized-task', createdAt: 12, updatedAt: 12 });
    const nextCheckpoint = checkpoint(created, { id: 'new-checkpoint', createdAt: 13 });
    await reopened.execute(scope, { type: 'handover.task', task: created });
    await reopened.execute(scope, { type: 'handover.checkpoint', checkpoint: nextCheckpoint, retention: 2 });
    const next = transfer(created, nextCheckpoint, { id: 'new-task-limit', createdAt: 14, updatedAt: 14, reason: 'limit' });
    expect(await reopened.execute(scope, { ...auto, transfer: next })).toEqual(next);
  });

  it('recovers only earlier delivery for the same destination and keeps fallback ownership separate from delivery status', async () => {
    const { open } = await fixture();
    const owner = open();
    const item = task();
    const captured = checkpoint(item);
    await owner.execute(scope, { type: 'handover.task', task: item });
    await owner.execute(scope, { type: 'handover.checkpoint', checkpoint: captured, retention: 1 });
    const sent = transfer(item, captured, { id: 'first-codex' });
    await owner.execute(scope, { type: 'handover.prepare', transfer: sent });
    await owner.execute(scope, { type: 'handover.transition', sessionId: item.sessionId, id: sent.id,
      from: ['prepared'], to: 'offering', at: 4, submissionId: 'message', receipt: receipt(captured) });
    await owner.execute(scope, { type: 'handover.transition', sessionId: item.sessionId, id: sent.id,
      from: ['offering'], to: 'delivered', at: 5, submissionId: 'message' });
    const fallback = { type: 'handover.owner', sessionId: item.sessionId, taskId: item.id, from: 'codex', to: 'claude', at: 6 } as const;
    expect(await owner.execute(scope, { ...fallback, taskId: 'wrong-task' })).toBeNull();
    expect(await owner.execute({ ...scope, worktree: 'isolated' }, fallback)).toBeNull();
    expect(await owner.execute(scope, { ...fallback, from: 'demo', to: 'opencode' })).toBeNull();
    expect(await owner.execute(scope, fallback)).toMatchObject({ owner: 'claude', revision: 1 });
    const later = transfer(item, captured, { id: 'second-codex', createdAt: 6, updatedAt: 6 });
    await owner.execute(scope, { type: 'handover.prepare', transfer: later });
    const view = { type: 'handover.overview', sessionId: item.sessionId, id: later.id } as const;
    expect(await owner.execute(scope, view)).toMatchObject({ task: item, checkpoint: captured,
      transfers: [{ id: later.id, state: 'prepared' }, { id: sent.id, state: 'delivered', manifest: receipt(captured) }] });
  });

  it('retrieves a historical decision through checkpoint to file to old task and ignores deleted, disputed or inapplicable memory', async () => {
    const { open } = await fixture();
    const owner = open();
    const item = task();
    const captured = checkpoint(item);
    await owner.execute(scope, { type: 'save', draft: olderMemory('earlier-decision') });
    await owner.execute(scope, { type: 'save', draft: olderMemory('forgotten') });
    await owner.execute(scope, { type: 'save', draft: olderMemory('archived') });
    await owner.execute(scope, { type: 'save', draft: olderMemory('disputed') });
    await owner.execute({ ...scope, worktree: 'private-lane' }, { type: 'save', draft: olderMemory('private-lane-decision', { scope: 'worktree' }) });
    await owner.execute(scope, { type: 'handover.task', task: item });
    await owner.execute(scope, { type: 'handover.checkpoint', checkpoint: captured, retention: 6 });
    await owner.execute(scope, { type: 'change', id: 'forgotten', action: 'forget' });
    await owner.execute(scope, { type: 'change', id: 'archived', action: 'archive' });
    await owner.execute(scope, { type: 'change', id: 'disputed', action: 'dispute' });
    const query = { type: 'handover.memory', sessionId: item.sessionId, checkpointId: captured.id, limit: 5 } as const;
    expect(await owner.execute(scope, query)).toEqual([{
      id: 'earlier-decision', kind: 'architectural_decision', verification: 'user_confirmed', title: 'Receipt compatibility',
      content: 'Legacy terminals require numeric receipt identifiers.', updatedAt: 1, path: 'file_task', evidenceIds: ['evidence-earlier-decision'],
    }]);
    expect(await owner.execute(scope, { ...query, sessionId: 'unrelated' })).toEqual([]);
    expect(await owner.execute({ ...scope, worktree: 'private-lane' }, query)).toEqual([]);
    const record = transfer(item, captured);
    await owner.execute(scope, { type: 'handover.prepare', transfer: record });
    await owner.execute(scope, { type: 'change', id: 'earlier-decision', action: 'forget' });
    expect(await owner.execute(scope, { type: 'handover.transition', id: record.id, sessionId: item.sessionId,
      from: ['prepared'], to: 'offering', at: 4, submissionId: 'message', receipt: receipt(captured, [{ id: 'earlier-decision', revision: 1 }]) })).toBeNull();
    expect(await owner.execute(scope, query)).toEqual([]);
    await owner.execute(scope, { type: 'clear' });
    expect(await owner.execute(scope, { type: 'handover.overview', sessionId: item.sessionId })).toMatchObject({ checkpoint: captured });
    expect(await owner.execute(scope, query)).toEqual([]);
  });

  it('uses valid current-generation symbol links, and ignores stale generations when content changes', async () => {
    const { open } = await fixture();
    const owner = open();
    const id = digest('calculateQuote');
    const generation = randomUUID();
    const source: SemanticFile = {
      path: file, contentId: digest(file), bytes: 42, language: 'typescript', layer: 'committed', diagnostics: 0, test: false,
      imports: [], unresolvedCalls: [], relations: [], symbols: [{
        id, revision: digest(id, 'revision'), name: 'calculateQuote', qualifiedName: 'calculateQuote', kind: 'function',
        line: 1, column: 1, endLine: 1, endColumn: 25, exported: true,
      }],
    };
    await owner.execute(scope, { type: 'code.stage', generation, manifest: {
      commit: scope.commit, mode: 'committed', fingerprint: digest('commit'), fileCount: 1, sourceBytes: 42,
      complete: true, changeCount: 0, changes: [], excluded: {},
    } });
    await owner.execute(scope, { type: 'code.batch', generation, files: [source] });
    await owner.execute<CodePublication>(scope, { type: 'code.publish', generation, files: 1 });
    await owner.execute(scope, { type: 'save', draft: olderMemory('symbol-decision', { modified: [], relatedSymbols: [id] }) });
    const item = task();
    const captured = checkpoint(item, { observedFiles: [], files: [], symbols: [id, 'unconfirmed-symbol'] });
    await owner.execute(scope, { type: 'handover.task', task: item });
    await owner.execute(scope, { type: 'handover.checkpoint', checkpoint: captured, retention: 4 });
    const query = { type: 'handover.memory', sessionId: item.sessionId, checkpointId: captured.id, limit: 5 } as const;
    expect(await owner.execute(scope, query)).toMatchObject([{ id: 'symbol-decision', path: 'symbol' }]);
    expect(await owner.execute({ ...scope, commit: 'b'.repeat(40) }, query)).toEqual([]);
    expect(await owner.execute(scope, { ...query, symbols: false })).toEqual([]);
    await owner.execute(scope, { type: 'code.semanticClear', mode: 'committed' });
    await owner.execute(scope, { type: 'code.collect', generation });
    expect(await owner.execute(scope, query)).toEqual([]);
    expect(await owner.execute(scope, { type: 'detail', id: 'symbol-decision' })).toMatchObject({ symbolIds: [id] });
  });

  it('prunes old unreferenced checkpoints and preserves the transfer base across task changes and retention', async () => {
    const { open } = await fixture();
    const owner = open();
    const item = task();
    const pinned = checkpoint(item, { id: 'pinned' });
    await owner.execute(scope, { type: 'handover.task', task: item });
    await owner.execute(scope, { type: 'handover.checkpoint', checkpoint: pinned, retention: 1 });
    const record = transfer(item, pinned);
    await owner.execute(scope, { type: 'handover.prepare', transfer: record });
    for (const [i, id] of ['retired', 'latest'].entries()) await owner.execute(scope, { type: 'handover.checkpoint', retention: 1,
      checkpoint: checkpoint(item, { id, createdAt: 10 + i }) });
    expect(await owner.execute(scope, { type: 'handover.overview', sessionId: item.sessionId })).toMatchObject({ checkpoint: { id: 'latest' } });
    await owner.execute(scope, { type: 'save', draft: olderMemory('history') });
    const query = { type: 'handover.memory', sessionId: item.sessionId, limit: 2 } as const;
    expect(await owner.execute(scope, { ...query, checkpointId: 'retired' })).toEqual([]);
    expect(await owner.execute(scope, { ...query, checkpointId: 'pinned' })).toMatchObject([{ id: 'history' }]);
    const nextTask = task({ id: 'new-task', createdAt: 20, updatedAt: 20 });
    await owner.execute(scope, { type: 'handover.task', task: nextTask });
    expect(await owner.execute(scope, { type: 'handover.overview', sessionId: item.sessionId, id: record.id })).toMatchObject({ task: item, checkpoint: pinned });
    expect(await owner.execute(scope, { type: 'handover.transition', id: record.id, sessionId: item.sessionId,
      from: ['prepared'], to: 'offering', at: 21, submissionId: 'wrong-task-message', receipt: receipt(pinned) })).toBeNull();
    expect(await owner.execute(scope, { type: 'handover.overview', sessionId: item.sessionId })).toMatchObject({ task: nextTask });
  });

  it('rejects credentials, traversal paths, and unverifiable successful claims before persisting a checkpoint', async () => {
    const { open } = await fixture();
    const owner = open();
    const item = task();
    await owner.execute(scope, { type: 'handover.task', task: item });
    for (const bad of [checkpoint(item, { files: ['../outside'] }),
      checkpoint(item, { progress: [{ source: 'agent', state: 'implemented', text: 'Bearer topsecret123456' }] }),
      checkpoint(item, { evidence: [{ id: 'test', itemId: 'tool', category: 'test', outcome: 'succeeded' }] })]) {
      await expect(owner.execute(scope, { type: 'handover.checkpoint', checkpoint: bad, retention: 1 })).rejects.toThrow();
    }
    expect(await owner.execute(scope, { type: 'handover.overview', sessionId: item.sessionId })).toEqual({ task: item, transfers: [] });
  });

  it('adds schema 4 to a schema 3 profile and survives repeated startup', async () => {
    const { open, store } = await fixture();
    const owner = open();
    await owner.execute(scope, { type: 'save', draft: olderMemory('existing') });
    await owner.execute(scope, { type: 'save', draft: olderMemory('forgotten') });
    await owner.execute(scope, { type: 'change', id: 'forgotten', action: 'forget' });
    await owner.dispose();
    // Restore the schema 3 marker and drop only the schema 4 constraints to simulate pre-migration storage.
    await promisify(execFile)(process.execPath, ['--input-type=module', '-e', `
      import { Database } from '@relate/relate';
      const db = Database.open(process.argv[1]);
      const connection = db.connect();
      for (const label of ['handoversession', 'workitem', 'workitemrevision', 'handovercheckpoint', 'checkpointevidence', 'handover']) {
        await connection.queryAsync('DROP CONSTRAINT intelligence_' + label + ' IF EXISTS');
      }
      await connection.queryAsync("MATCH (s:Schema {id:'project-memory'}) SET s.version = 3");
      db.checkpoint();
    `, store], { timeout: 10_000 });
    const migrated = open();
    expect(await migrated.execute(scope, { type: 'status' })).toMatchObject({ schema: 5, total: 1 });
    await migrated.execute(scope, { type: 'handover.task', task: task() });
    await migrated.dispose();
    const reopened = open();
    expect(await reopened.execute(scope, { type: 'handover.overview', sessionId: task().sessionId })).toMatchObject({ task: task() });
    expect(await reopened.execute(scope, { type: 'detail', id: 'existing' })).toMatchObject({ evidence: [{ id: 'evidence-existing' }] });
    expect(await reopened.execute(scope, { type: 'detail', id: 'forgotten' })).toBeNull();
  });
});
