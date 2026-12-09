import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CodeFileFacts, CodeIndexDraft } from '../../shared/codebase';
import { DatabaseOwners } from '../../server/intelligence/database';
import type { Draft, GraphScope } from '../../server/intelligence/graph';
import { digest } from '../../server/intelligence/scope';

vi.setConfig({ testTimeout: 20_000 });
const directories: string[] = [];
const owners: DatabaseOwners[] = [];
const checkout = 'src/checkout.ts';
const tax = 'src/tax.ts';
const commit = 'a'.repeat(40);
const nextCommit = 'b'.repeat(40);
const execFileAsync = promisify(execFile);

async function fixture() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'devpilot-code-graph-test-'));
  directories.push(directory);
  const root = path.join(directory, 'intelligence');
  const scope: GraphScope = { projectId: 'checkout-project', project: 'Checkout', branchKey: 'main', branch: 'main', worktree: 'checkout', commit };
  const open = () => {
    const owner = new DatabaseOwners(root);
    owners.push(owner);
    return owner;
  };
  return { open, scope, store: path.join(root, 'projects', scope.projectId, 'knowledge') };
}

async function native(store: string, ...statements: { query: string; params?: Record<string, string> }[]) {
  const { stdout } = await execFileAsync(process.execPath, ['--input-type=module', '-e', `
    import { Database } from '@relate/relate';
    const db = Database.open(process.argv[1]);
    const connection = db.connect();
    let rows = [];
    for (const { query, params } of JSON.parse(process.argv[2])) {
      rows = (await connection.queryAsync(query, params)).rows;
    }
    db.checkpoint();
    console.log(JSON.stringify(rows));
  `, store, JSON.stringify(statements)], { timeout: 10_000 });
  return JSON.parse(stdout) as unknown;
}

function file(path: string, name: string, dependencies: string[] = [], imports: string[] = []): CodeFileFacts {
  return { path, blob: 'c'.repeat(40), imports, dependencies, symbols: [{ name, kind: 'function', line: 2, exported: true }] };
}

function snapshot(...files: CodeFileFacts[]): CodeIndexDraft {
  return { commit, files, parsed: files.length };
}

function memory(id: string, files: string[], modified: string[] = [], scope: Draft['scope'] = 'project'): Draft {
  return {
    id, hash: id, scope, kind: 'architectural_decision', title: 'Preserve decimal rounding',
    content: 'Checkout totals round only after applying all fees.', files, modified, related: [], terms: ['checkout'],
    task: `task-${id}`, taskTitle: 'Checkout compatibility', outcome: 'completed',
    evidence: [{
      id: `evidence-${id}`, sourceType: 'user', sessionId: 'author', turnId: '', taskId: `task-${id}`,
      itemId: '', provider: 'user', model: '', timestamp: 1, branch: '', commitSha: '', verification: 'user_confirmed',
    }],
  };
}

afterEach(async () => {
  await Promise.all(owners.splice(0).map(owner => owner.dispose()));
  await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true })));
});

describe('persistent code graph', () => {
  it('reopens declarations, lookup ordering, import edges and cached facts from a persistent snapshot', async () => {
    const { open, scope } = await fixture();
    const owner = open();
    const declaration = file(checkout, 'quote', [tax], ['./tax']);
    const dependency = file(tax, 'quoteTaxRate');
    expect(await owner.execute(scope, { type: 'code.status' })).toBeNull();
    const index = await owner.execute(scope, { type: 'code.save', draft: snapshot(declaration, dependency) });
    expect(index).toMatchObject({ commit, files: 2, symbols: 2, parsed: 2, indexedAt: expect.any(Number) });
    await owner.dispose();

    const reopened = open();
    expect(await reopened.execute(scope, { type: 'code.status' })).toEqual(index);
    expect(await reopened.execute(scope, { type: 'code.inventory' })).toEqual([declaration, dependency]);
    expect(await reopened.execute(scope, { type: 'code.file', path: checkout })).toEqual({
      path: checkout, symbols: declaration.symbols, dependencies: [tax], importers: [], memoryIds: [],
    });
    expect(await reopened.execute(scope, { type: 'code.file', path: tax })).toMatchObject({ dependencies: [], importers: [checkout] });
    expect(await reopened.execute(scope, { type: 'code.symbols', query: 'QUOT', limit: 4 })).toEqual([
      { ...declaration.symbols[0], path: checkout }, { ...dependency.symbols[0], path: tax },
    ]);
    expect(await reopened.execute(scope, { type: 'code.symbols', query: 'quote', limit: 1 })).toEqual([{ ...declaration.symbols[0], path: checkout }]);
  });

  it('separates branch and worktree views and changes the entire snapshot at the new commit', async () => {
    const { open, scope } = await fixture();
    const owner = open();
    const lane = { ...scope, branchKey: 'lane', branch: 'lane' };
    const worktree = { ...scope, worktree: 'separate-worktree' };
    const advanced = { ...scope, commit: nextCommit };
    await owner.execute(scope, { type: 'code.save', draft: snapshot(file(checkout, 'oldQuote', [tax]), file(tax, 'taxRate')) });
    await owner.execute(lane, { type: 'code.save', draft: snapshot(file(checkout, 'laneQuote')) });
    await owner.execute(worktree, { type: 'code.save', draft: snapshot(file(checkout, 'worktreeQuote')) });

    expect(await owner.execute(advanced, { type: 'code.file', path: checkout })).toBeNull();
    expect(await owner.execute(advanced, { type: 'code.symbols', query: 'quote', limit: 4 })).toEqual([]);
    expect(await owner.execute(advanced, { type: 'code.inventory' })).toHaveLength(2);
    await expect(owner.execute(advanced, { type: 'code.save', draft: { ...snapshot(file(checkout, 'invalid', [tax])), commit: nextCommit } })).rejects.toThrow();
    expect(await owner.execute(scope, { type: 'code.file', path: tax })).toMatchObject({ importers: [checkout] });

    const replacement = file(checkout, 'newQuote');
    await owner.execute(advanced, { type: 'code.save', draft: { ...snapshot(replacement), commit: nextCommit } });
    expect(await owner.execute(scope, { type: 'code.symbols', query: 'quote', limit: 4 })).toEqual([]);
    expect(await owner.execute(advanced, { type: 'code.inventory' })).toEqual([replacement]);
    expect(await owner.execute(advanced, { type: 'code.file', path: tax })).toBeNull();
    expect(await owner.execute(lane, { type: 'code.symbols', query: 'quote', limit: 4 })).toMatchObject([{ name: 'laneQuote' }]);
    expect(await owner.execute(worktree, { type: 'code.symbols', query: 'quote', limit: 4 })).toMatchObject([{ name: 'worktreeQuote' }]);
  });

  it('keeps shared file anchors independently across memory and code operations', async () => {
    const { open, scope, store } = await fixture();
    const owner = open();
    const branch = { ...scope, branchKey: 'lane', branch: 'lane', worktree: 'lane' };
    const draft = snapshot(file(checkout, 'quote', [tax]), file(tax, 'taxRate'));
    await owner.execute(scope, { type: 'code.save', draft: snapshot(...draft.files, file('src/main-only.ts', 'main')) });
    await owner.execute(branch, { type: 'code.save', draft });
    await owner.execute(scope, { type: 'save', draft: memory('linked', [checkout]) });
    await owner.execute(scope, { type: 'save', draft: memory('via-task', [], [checkout]) });
    await owner.execute(branch, { type: 'save', draft: memory('private-to-lane', [checkout], [], 'worktree') });
    await owner.execute(scope, { type: 'save', draft: memory('memory-only', ['src/memory-only.ts']) });
    expect(await owner.execute(scope, { type: 'code.file', path: checkout })).toMatchObject({ memoryIds: ['linked', 'via-task'] });
    expect(await owner.execute(branch, { type: 'code.file', path: checkout })).toMatchObject({ memoryIds: ['linked', 'private-to-lane', 'via-task'] });

    await owner.execute(scope, { type: 'code.clear' });
    expect(await owner.execute(scope, { type: 'code.status' })).toBeNull();
    expect(await owner.execute(scope, { type: 'search', files: [checkout], terms: [], kinds: [], provider: '', limit: 10, inactive: false })).toMatchObject([
      { id: 'linked' }, { id: 'via-task' },
    ]);
    await owner.execute(scope, { type: 'clear' });
    expect(await owner.execute(scope, { type: 'status' })).toMatchObject({ total: 0 });
    expect(await owner.execute(branch, { type: 'code.file', path: checkout })).toMatchObject({ dependencies: [tax], memoryIds: [] });
    expect(await owner.execute(branch, { type: 'code.file', path: tax })).toMatchObject({ importers: [checkout] });
    await owner.dispose();
    expect(await native(store, { query: 'MATCH (f:File) RETURN f.id AS path ORDER BY path' })).toEqual([{ path: checkout }, { path: tax }]);
  });

  it('rolls back the entire replacement when a native write fails after deleting the old snapshot', async () => {
    const { open, scope, store } = await fixture();
    const owner = open();
    const original = file(checkout, 'oldQuote');
    await owner.execute(scope, { type: 'code.save', draft: snapshot(original) });
    await owner.dispose();

    // An unrelated duplicate ID in the real store triggers the schema constraint during symbol insertion.
    const collision = digest(digest(digest(scope.branchKey, scope.worktree), tax), '0');
    await native(store, { query: 'CREATE (:CodeSymbol {id:$id})', params: { id: collision } });
    const reopened = open();
    const advanced = { ...scope, commit: nextCommit };
    await expect(reopened.execute(advanced, { type: 'code.save', draft: { ...snapshot(file(tax, 'newTax')), commit: nextCommit } })).rejects.toThrow();
    expect(await reopened.execute(scope, { type: 'code.inventory' })).toEqual([original]);
    expect(await reopened.execute(scope, { type: 'code.file', path: checkout })).toMatchObject({ symbols: original.symbols });
    expect(await reopened.execute(advanced, { type: 'code.file', path: tax })).toBeNull();
  });

  it('evicts the least recently indexed derivative view at the project cap', async () => {
    const { open, scope } = await fixture();
    const owner = open();
    const draft = snapshot(file(checkout, 'quote'));
    const branches = Array.from({ length: 9 }, (_, number) => ({ ...scope, branchKey: `branch-${number}` }));
    await owner.execute(scope, { type: 'save', draft: memory('shared', [checkout]) });
    for (const branch of branches.slice(0, 8)) await owner.execute(branch, { type: 'code.save', draft });
    await owner.execute(branches[0], { type: 'code.save', draft });
    await owner.execute(branches[8], { type: 'code.save', draft });

    expect(await owner.execute(branches[1], { type: 'code.status' })).toBeNull();
    for (const branch of [branches[0], branches[8]]) {
      expect(await owner.execute(branch, { type: 'code.file', path: checkout })).toMatchObject({ memoryIds: ['shared'] });
    }
  });

  it('upgrades a real schema-version-one store without dropping its memories or file relationships', async () => {
    const { open, store, scope } = await fixture();
    await mkdir(store, { recursive: true });
    await native(store,
      { query: 'CREATE CONSTRAINT intelligence_schema IF NOT EXISTS FOR (n:Schema) REQUIRE n.id IS UNIQUE' },
      { query: 'CREATE CONSTRAINT intelligence_file IF NOT EXISTS FOR (n:File) REQUIRE n.id IS UNIQUE' },
      { query: "CREATE (:Schema {id:'project-memory', version:1})" },
      { query: `CREATE (m:Memory {id:'old-memory', scope:'project', lifecycle:'active', verification:'user_confirmed', updatedAt:1})
        CREATE (f:File {id:'src/checkout.ts'}) CREATE (m)-[:RELATES_TO]->(f)` },
    );
    const owner = open();
    expect(await owner.execute(scope, { type: 'status' })).toMatchObject({ total: 1, schema: 6 });
    await owner.execute(scope, { type: 'code.save', draft: snapshot(file(checkout, 'legacyQuote')) });
    expect(await owner.execute(scope, { type: 'code.file', path: checkout })).toMatchObject({ memoryIds: ['old-memory'] });
    await owner.dispose();
    const reopened = open();
    expect(await reopened.execute(scope, { type: 'status' })).toMatchObject({ total: 1, schema: 6 });
    expect(await reopened.execute(scope, { type: 'code.file', path: checkout })).toMatchObject({ memoryIds: ['old-memory'] });
  });
});
