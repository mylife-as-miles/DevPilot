import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FailureAttempt, FailureDetail, FailureMatch, FailureObservation } from '../../shared/failures';
import type { ToolItem } from '../../shared/protocol';
import { DatabaseOwners } from '../../server/intelligence/database';
import type { GraphScope } from '../../server/intelligence/graph';
import { failureSignature, sampleCommand } from '../../server/intelligence/failure-normalize';
import { knowledgeTool, callKnowledge } from '../../server/providers/knowledge-tool';
import { SessionRuntime } from '../../server/core/runtime';
import { Intelligence } from '../../server/intelligence/service';
import { WEB_DESK } from '../../server/services/web-desk';

vi.setConfig({ testTimeout: 20_000 });
const cleanup: (() => Promise<unknown>)[] = [];
const scope: GraphScope = { projectId: 'project', project: 'Project', branchKey: 'branch', branch: 'main', worktree: 'base', commit: 'a'.repeat(40) };
const signature = failureSignature('unit_test', 'Failed check: expired session preserves contract');
const environment = 'linux-x64/node-24';

afterEach(async () => { for (const work of cleanup.splice(0).reverse()) await work(); });

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'devpilot-failure-tests-'));
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  const open = () => { const owner = new DatabaseOwners(root); cleanup.push(() => owner.dispose()); return owner; };
  return { open, root };
}

function observation(id: string, at: number, overrides: Partial<FailureObservation> = {}): FailureObservation {
  return { id, at, itemId: id, sessionId: 'claude-chat', turnId: 'turn', provider: 'claude', model: 'fixture', commit: scope.commit,
    environment, files: ['src/session.test.ts'], check: 'same-command', source: 'observed', outcome: 'failed', exitCode: 1, ...overrides };
}

function attempt(id: string, at: number, overrides: Partial<FailureAttempt> = {}): FailureAttempt {
  return { id, at, sessionId: 'codex-chat', description: 'Keep zero-duration sessions expired.', provider: 'codex', outcome: 'proposed', ...overrides };
}

function command(overrides: Partial<ToolItem> = {}): ToolItem {
  return { type: 'tool', id: 'check', ts: 17, name: 'shell', title: 'Test', kind: 'bash', status: 'error', detail: { command: 'node --test src/session.test.ts' },
    result: { exitCode: 1, isError: true, text: 'not ok 2 - expired session preserves contract\n  stack: private body' }, ...overrides };
}

describe('failure diagnostic normalization', () => {
  it('matches stable symptoms across volatile paths and IDs without collapsing TS codes', () => {
    const one = failureSignature('typecheck', 'TS2345: /tmp/run-82/file.ts request-id: 701 pid: 272');
    expect(one).toEqual(failureSignature('typecheck', 'TS2345: /tmp/run-94/file.ts request-id: 809 pid: 928'));
    expect(one.fingerprint).not.toBe(failureSignature('typecheck', 'TS2322: /tmp/run-94/file.ts request-id: 809 pid: 928').fingerprint);
    expect(sampleCommand(command())?.signature).toEqual(signature);
    expect(sampleCommand(command())?.files).toEqual(['src/session.test.ts']);
    expect(sampleCommand(command({ result: { exitCode: 1, text: 'FAIL src/cart.test.ts' } }))?.files)
      .toEqual(['src/cart.test.ts', 'src/session.test.ts']);
    expect(JSON.stringify(sampleCommand(command()))).not.toContain('private body');
  });

  it('rejects unsafe command lines, credentials, missing exits, cancellations and interruptions', () => {
    expect(() => failureSignature('build', 'password=never-keep-this')).toThrow();
    expect(sampleCommand(command({ status: 'cancelled' }))).toBeUndefined();
    expect(sampleCommand(command({ status: 'denied' }))).toBeUndefined();
    expect(sampleCommand(command({ result: { exitCode: 1, interrupted: true } }))).toBeUndefined();
    expect(sampleCommand(command({ result: { text: 'usage limit' } }))).toBeUndefined();
    expect(sampleCommand(command({ result: { exitCode: 1, text: 'authentication failed' } }))).toBeUndefined();
    expect(sampleCommand(command({ detail: { command: 'node --test && false' } }))).toBeUndefined();
    expect(sampleCommand(command({ detail: { command: 'node --test --token=private-value' } }))).toBeUndefined();
    expect(sampleCommand(command({ result: { exitCode: 1, text: 'FAIL Authorization: Bearer test-value-12345678' } }))?.signature?.diagnostic)
      .toEqual('Nonzero exit from a unit test command');
  });
});

describe('native failure graph', () => {
  it('verifies only a later comparable check, records recurrence and reopens after a previously verified exit', async () => {
    const { open } = await fixture();
    const db = open();
    const observe = (row: FailureObservation) => db.execute<{ id: string } | null>(scope, { type: 'failure.observe', observation: row,
      ...(row.outcome === 'failed' ? { signature } : {}) });
    const original = await observe(observation('first', 10));
    const episode = original!.id;
    expect(await observe(observation('first', 10))).toEqual(original);
    const detail = () => db.execute<FailureDetail>(scope, { type: 'failure.detail', id: episode });
    expect((await detail()).episode.count).toBe(1);
    const proposed = attempt('repair', 20);
    await db.execute(scope, { type: 'failure.attempt', id: episode, attempt: proposed });
    const wrong = observation('irrelevant', 24, { sessionId: 'codex-chat', check: 'unrelated', exitCode: 0, outcome: 'passed' });
    const foreign = observation('foreign-host', 24, { sessionId: 'codex-chat', environment: 'darwin-arm64/node-24', exitCode: 0, outcome: 'passed' });
    expect(await observe(wrong)).toBeNull();
    expect(await observe(foreign)).toBeNull();
    for (const evidence of [wrong.id, foreign.id, 'bogus']) expect(await db.execute(scope, { type: 'failure.attempt', id: episode, attempt: { ...proposed, at: 27 }, evidence })).toBeNull();
    expect((await detail()).episode.verification).toBeUndefined();
    const passed = observation('pass', 30, { sessionId: 'codex-chat', exitCode: 0, outcome: 'passed' });
    expect(await observe(passed)).toEqual(original);
    await db.execute(scope, { type: 'failure.attempt', id: episode, attempt: { ...proposed, at: 40 }, evidence: passed.id });
    expect((await detail()).episode).toMatchObject({ state: 'verified', lesson: proposed.description, verification: { evidenceId: passed.id } });
    const independent = await observe(observation('next', 50, { provider: 'codex', sessionId: 'independent' }));
    expect(await db.execute(scope, { type: 'failure.detail', id: independent!.id })).toMatchObject({ episode: { recurrenceOf: episode } });
    await observe(observation('returned', 55));
    expect((await detail()).episode.state).toBe('reopened');
    await db.dispose();
    expect(await open().execute(scope, { type: 'failure.detail', id: episode })).toMatchObject({ episode: { state: 'reopened', count: 2 } });
  });

  it('isolates projects and worktrees, labels changed revisions, and fences deletion and clearing against replay', async () => {
    const { open } = await fixture();
    const db = open();
    const original = observation('a', 10);
    const saved = await db.execute<{ id: string }>(scope, { type: 'failure.observe', observation: original, signature });
    const proposed = attempt('attempt', 20);
    await db.execute(scope, { type: 'failure.attempt', id: saved.id, attempt: proposed });
    const success = observation('b', 30, { sessionId: 'codex-chat', exitCode: 0, outcome: 'passed' });
    await db.execute(scope, { type: 'failure.observe', observation: success });
    await db.execute(scope, { type: 'failure.attempt', id: saved.id, attempt: { ...proposed, at: 35 }, evidence: success.id });
    const search = { type: 'failure.search', fingerprint: signature.fingerprint, files: [], related: false, environment, sessionId: 'other', limit: 8 } as const;
    expect(await db.execute<FailureMatch[]>({ ...scope, commit: 'b'.repeat(40) }, { ...search, files: [] })).toMatchObject([{ applicability: 'changed_revision', via: 'exact' }]);
    expect(await db.execute<FailureMatch[]>(scope, { ...search, files: [], environment: 'darwin-arm64/node-24' })).toMatchObject([{ applicability: 'different_environment' }]);
    for (const isolated of [{ ...scope, worktree: 'lane' }, { ...scope, projectId: 'other' }]) {
      expect(await db.execute(isolated, { type: 'failure.detail', id: saved.id })).toBeNull();
      expect(await db.execute(isolated, { ...search, files: [] })).toEqual([]);
    }
    await db.execute(scope, { type: 'failure.edit', id: saved.id, edit: { action: 'delete' }, at: 50 });
    expect(await db.execute(scope, { type: 'failure.observe', observation: original, signature })).toBeNull();
    const after = observation('later', 60);
    expect(await db.execute(scope, { type: 'failure.observe', observation: after, signature })).not.toBeNull();
    await db.execute(scope, { type: 'failure.clear', at: 100 });
    expect(await db.execute(scope, { type: 'failure.observe', observation: after, signature })).toBeNull();
    expect(await db.execute(scope, { ...search, files: [] })).toEqual([]);
  });
});

it('registers private provider tools and rejects writes in read-only mode and on paired web', async () => {
  const { root } = await fixture();
  const engine = new Intelligence(root);
  cleanup.push(() => engine.dispose());
  const runtime = new SessionRuntime({ id: 'readonly', provider: 'codex', cwd: root, title: '', titleSource: 'user', model: 'test', mode: 'default',
    options: { readOnly: true }, status: 'idle', createdAt: 1, updatedAt: 1, usage: { inputTokens: 0, outputTokens: 0, turns: 0 } }, () => {}, () => {});
  expect(knowledgeTool('find_previous_failures')).toBe(true);
  expect(await callKnowledge(engine, runtime, 'record_failure_observation', { diagnostic: 'build failed', category: 'build' })).toMatchObject({ ok: false, text: 'This session is read-only.' });
  expect(WEB_DESK['failures.detail'].allow).toBe(false);
});
