import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CodeMode, CodePublication, SemanticFile, SemanticSymbol } from '../../shared/code-intelligence';
import { DatabaseOwners } from '../../server/intelligence/database';
import type { Draft, GraphScope } from '../../server/intelligence/graph';
import { digest } from '../../server/intelligence/scope';

vi.setConfig({ testTimeout: 20_000 });
const directories: string[] = [];
const owners: DatabaseOwners[] = [];
const scope: GraphScope = {
  projectId: 'semantic-project', project: 'Checkout', branchKey: 'main', branch: 'main', worktree: 'checkout', commit: 'a'.repeat(40),
};
const checkoutPath = 'src/checkout.ts';
const taxPath = 'src/tax.ts';
const testPath = 'tests/checkout.test.ts';

async function fixture() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'devpilot-semantic-graph-'));
  directories.push(directory);
  const root = path.join(directory, 'intelligence');
  const open = () => {
    const owner = new DatabaseOwners(root);
    owners.push(owner);
    return owner;
  };
  return { open, store: path.join(root, 'projects', scope.projectId, 'knowledge') };
}

function symbol(path: string, name: string): SemanticSymbol {
  return { id: digest(path, name), revision: digest(path, name, '1'), name, qualifiedName: name,
    kind: 'function', line: 1, column: 1, endLine: 12, endColumn: 10, exported: true };
}

function semanticFile(path: string, name: string, test = false): SemanticFile {
  return { path, contentId: digest(path), bytes: 150, language: 'typescript', layer: 'committed',
    symbols: [symbol(path, name)], imports: [], relations: [], unresolvedCalls: [], diagnostics: 0, test };
}

function stage(owner: DatabaseOwners, generation: string, files: SemanticFile[], mode: CodeMode = 'committed', view = scope) {
  return owner.execute(view, { type: 'code.stage', generation, manifest: { commit: view.commit, mode, fingerprint: digest(generation),
    fileCount: files.length, sourceBytes: files.reduce((sum, file) => sum + file.bytes, 0), complete: true,
    changeCount: 0, changes: [], excluded: {} } });
}

async function build(owner: DatabaseOwners, files: SemanticFile[], mode: CodeMode = 'committed', view = scope) {
  const generation = randomUUID();
  await stage(owner, generation, files, mode, view);
  if (files.length) await owner.execute(view, { type: 'code.batch', generation, files });
  return owner.execute<CodePublication>(view, { type: 'code.publish', generation, files: files.length });
}

function imports(source: SemanticFile, target: SemanticFile) {
  source.imports.push({ specifier: './' + path.posix.basename(target.path, '.ts'), target: target.path, kind: 'internal',
    reexport: false, typeOnly: false, line: 2, column: 3 });
}

function calls(source: SemanticFile, target: SemanticFile, kind: 'calls' | 'references' = 'calls') {
  source.relations.push({ from: source.symbols[0].id, to: target.symbols[0].id, kind, line: 5, column: 6 });
}

function memory(path: string): Draft {
  return { id: 'shared-memory', hash: 'shared-memory', scope: 'project', kind: 'architectural_decision',
    title: 'Round last', content: 'Round totals after adding checkout fees.', files: [path], modified: [], related: [], terms: ['checkout'],
    task: 'checkout-task', taskTitle: 'Checkout constraints', outcome: 'completed', evidence: [{
      id: 'evidence', sourceType: 'user', sessionId: 'author', turnId: '', taskId: 'checkout-task', itemId: '', provider: 'user', model: '',
      timestamp: 1, branch: '', commitSha: '', verification: 'user_confirmed',
    }] };
}

afterEach(async () => {
  await Promise.all(owners.splice(0).map(owner => owner.dispose()));
  await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true })));
});

describe('production semantic code graph', () => {
  it('publishes only complete batches atomically and preserves the current generation when replacement fails', async () => {
    const { open } = await fixture();
    const owner = open();
    const checkout = semanticFile(checkoutPath, 'quote');
    const tax = semanticFile(taxPath, 'tax');
    const original = await build(owner, [checkout]);
    const generation = randomUUID();
    await stage(owner, generation, [checkout, tax]);
    await owner.execute(scope, { type: 'code.batch', generation, files: [tax] });
    await owner.execute(scope, { type: 'code.batch', generation, files: [tax] });
    await expect(owner.execute(scope, { type: 'code.publish', generation, files: 2 })).rejects.toThrow();
    expect(await owner.execute(scope, { type: 'code.semanticStatus', mode: 'committed' })).toEqual(original.index);
    expect(await owner.execute(scope, { type: 'code.inspect', mode: 'committed', path: taxPath })).toBeNull();
    expect(await owner.execute(scope, { type: 'code.collect', generation })).toEqual({ more: false });
    await owner.execute(scope, { type: 'code.batch', generation, files: [checkout] });
    const next = await owner.execute<CodePublication>(scope, { type: 'code.publish', generation, files: 2 });
    expect(next).toMatchObject({ retired: original.index.generation, index: { files: 2, symbols: 2, reused: 1, complete: true } });
    expect(await owner.execute(scope, { type: 'code.collect', generation: original.index.generation })).toEqual({ more: false });
    await owner.dispose();
    const reopened = open();
    expect(await reopened.execute(scope, { type: 'code.semanticStatus', mode: 'committed' })).toEqual(next.index);
    expect(await reopened.execute(scope, { type: 'code.inspect', mode: 'committed', path: checkoutPath })).toMatchObject({ symbols: checkout.symbols });
  });

  it('keeps exact-commit, branch, worktree and mode boundaries with layer-independent artifact reuse', async () => {
    const { open } = await fixture();
    const owner = open();
    const checkout = semanticFile(checkoutPath, 'quote');
    const primary = await build(owner, [checkout]);
    const effective = await build(owner, [{ ...checkout, layer: 'working_tree', limited: true }], 'effective');
    const otherWorktree = { ...scope, worktree: 'another-worktree' };
    const otherBranch = { ...scope, branch: 'another', branchKey: 'another' };
    const nextCommit = { ...scope, commit: 'b'.repeat(40) };
    expect(effective.index.complete).toBe(false);
    expect(await owner.execute(otherWorktree, { type: 'code.semanticStatus', mode: 'committed' })).toBeNull();
    expect(await owner.execute(otherBranch, { type: 'code.semanticStatus', mode: 'committed' })).toBeNull();
    expect(await owner.execute(scope, { type: 'code.semanticSearch', mode: 'effective', query: 'QUOTE', limit: 5 })).toMatchObject([
      { id: checkout.symbols[0].id, layer: 'working_tree' },
    ]);
    expect(await owner.execute(nextCommit, { type: 'code.semanticStatus', mode: 'committed' })).toEqual(primary.index);
    expect(await owner.execute(nextCommit, { type: 'code.semanticSearch', mode: 'committed', query: 'quote', limit: 5 })).toBeNull();
    const reused = await build(owner, [{ ...checkout, layer: 'staged' }], 'effective');
    expect(reused.index.reused).toBe(1);
    expect(await owner.execute(scope, { type: 'code.symbol', mode: 'effective', id: checkout.symbols[0].id })).toMatchObject({
      symbol: { path: checkoutPath, layer: 'staged', revision: checkout.symbols[0].revision },
    });
    expect(await owner.execute(scope, { type: 'code.semanticStatus', mode: 'committed' })).toEqual(primary.index);
  });

  it('explains cycle-safe imports and typed symbol paths with evidence and categorized tests', async () => {
    const { open } = await fixture();
    const owner = open();
    const checkout = semanticFile(checkoutPath, 'quote');
    const tax = semanticFile(taxPath, 'calculateTax');
    const test = semanticFile(testPath, 'coversCheckout', true);
    imports(checkout, tax);
    imports(tax, checkout);
    imports(test, checkout);
    calls(checkout, tax);
    calls(tax, checkout, 'references');
    calls(test, checkout);
    const unrelated = semanticFile('src/not-in-generation.ts', 'notIncluded');
    calls(tax, unrelated);
    checkout.unresolvedCalls.push({ line: 7, column: 2 });
    await owner.execute(scope, { type: 'save', draft: memory(taxPath) });
    await build(owner, [checkout, tax, test]);
    expect(await owner.execute(scope, { type: 'code.inspect', mode: 'committed', path: checkoutPath })).toMatchObject({
      imports: checkout.imports, importers: [taxPath, testPath], unresolvedCalls: checkout.unresolvedCalls,
    });
    const fileImpact = await owner.execute(scope, { type: 'code.impact', mode: 'committed', options: { path: checkoutPath } });
    expect(fileImpact).toMatchObject({ target: { path: checkoutPath }, staticOnly: true, unresolved: 1, truncated: false,
      paths: [{ nodes: [{ path: checkoutPath }, { path: taxPath }], via: ['imports'], sites: [{ line: 2, column: 3 }], confidence: 'static' }],
      tests: [{ nodes: [{ path: checkoutPath }, { path: testPath }], via: ['imports'] }], memoryIds: ['shared-memory'],
    });
    const callImpact = await owner.execute(scope, { type: 'code.impact', mode: 'committed', options: {
      symbolId: checkout.symbols[0].id, direction: 'both', kinds: ['calls'], depth: 2,
    } });
    expect(callImpact).toMatchObject({ paths: [{ nodes: [{ path: checkoutPath }, { path: taxPath }], via: ['calls'] }],
      tests: [{ nodes: [{ path: checkoutPath }, { path: testPath }], via: ['calls'], sites: [{ line: 5, column: 6 }] }],
      truncated: false });
    const references = await owner.execute(scope, { type: 'code.impact', mode: 'committed', options: {
      symbolId: checkout.symbols[0].id, kinds: ['references'], limit: 1,
    } });
    expect(references).toMatchObject({ paths: [{ nodes: [{ path: checkoutPath }, { path: taxPath }], via: ['references'] }], tests: [] });
  });

  it('revokes abandoned work, collects a bounded chunk at a time and protects shared memory anchors', async () => {
    const { open } = await fixture();
    const owner = open();
    const checkout = semanticFile(checkoutPath, 'quote');
    const files = [checkout, ...Array.from({ length: 12 }, (_, index) => semanticFile(`src/file${index}.ts`, `file${index}`))];
    await owner.execute(scope, { type: 'save', draft: memory(checkoutPath) });
    const active = await build(owner, [checkout]);
    const abandoned = randomUUID();
    await stage(owner, abandoned, files);
    await owner.execute(scope, { type: 'code.batch', generation: abandoned, files });
    await owner.dispose();
    const reopened = open();
    const replacement = randomUUID();
    expect(await stage(reopened, replacement, [])).toEqual({ retired: abandoned });
    await expect(reopened.execute(scope, { type: 'code.publish', generation: abandoned, files: files.length })).rejects.toThrow();
    expect(await reopened.execute(scope, { type: 'code.collect', generation: abandoned })).toEqual({ more: true });
    expect(await reopened.execute(scope, { type: 'code.collect', generation: abandoned })).toEqual({ more: false });
    await reopened.execute(scope, { type: 'code.abort', generation: replacement });
    await expect(reopened.execute(scope, { type: 'code.publish', generation: replacement, files: 0 })).rejects.toThrow();
    expect(await reopened.execute(scope, { type: 'code.semanticStatus', mode: 'committed' })).toEqual(active.index);
    expect(await reopened.execute(scope, { type: 'code.inspect', mode: 'committed', path: checkoutPath })).toMatchObject({ memoryIds: ['shared-memory'] });
    expect(await reopened.execute(scope, { type: 'code.semanticClear', mode: 'committed' })).toEqual({ retired: active.index.generation });
    await reopened.execute(scope, { type: 'code.collect', generation: active.index.generation });
    expect(await reopened.execute(scope, { type: 'search', files: [checkoutPath], terms: [], kinds: [], provider: '', limit: 10, inactive: false })).toMatchObject([
      { id: 'shared-memory' },
    ]);
    const rebuilt = await build(reopened, [checkout]);
    expect(rebuilt.index.reused).toBe(0);
    await reopened.execute(scope, { type: 'clear' });
    expect(await reopened.execute(scope, { type: 'code.inspect', mode: 'committed', path: checkoutPath })).toMatchObject({
      symbols: checkout.symbols, memoryIds: [],
    });
  });

  it('adds the current schema to an existing schema 2 graph and retains legacy code and memory', async () => {
    const { open, store } = await fixture();
    const owner = open();
    await owner.execute(scope, { type: 'save', draft: memory(checkoutPath) });
    await owner.execute(scope, { type: 'code.save', draft: { commit: scope.commit, parsed: 1, files: [{ path: checkoutPath,
      blob: 'b'.repeat(40), symbols: [{ name: 'legacyQuote', kind: 'function', line: 2, exported: true }], imports: [], dependencies: [] }] } });
    await owner.dispose();
    await promisify(execFile)(process.execPath, ['--input-type=module', '-e', `
      import { Database } from '@relate/relate';
      const db = Database.open(process.argv[1]);
      await db.connect().queryAsync("MATCH (s:Schema {id:'project-memory'}) SET s.version = 2");
      db.checkpoint();
    `, store], { timeout: 10_000 });
    const reopened = open();
    expect(await reopened.execute(scope, { type: 'status' })).toMatchObject({ schema: 4, total: 1 });
    expect(await reopened.execute(scope, { type: 'code.file', path: checkoutPath })).toMatchObject({
      symbols: [{ name: 'legacyQuote' }], memoryIds: ['shared-memory'],
    });
    await build(reopened, [semanticFile(checkoutPath, 'semanticQuote')]);
    expect(await reopened.execute(scope, { type: 'code.inspect', mode: 'committed', path: checkoutPath })).toMatchObject({
      symbols: [{ name: 'semanticQuote' }], memoryIds: ['shared-memory'],
    });
  });

  it('links memories to active declarations and filters explicit links by scope during inspection and impact', async () => {
    const { open, store } = await fixture();
    const owner = open();
    const checkout = semanticFile(checkoutPath, 'quote');
    const tax = semanticFile(taxPath, 'calculateTax');
    imports(checkout, tax);
    calls(checkout, tax);
    const hidden = semanticFile('src/coupon.ts', 'hiddenCoupon');
    const files = [checkout, tax];
    await build(owner, files);
    await build(owner, files, 'effective');
    const staged = randomUUID();
    await stage(owner, staged, [hidden]);
    await owner.execute(scope, { type: 'code.batch', generation: staged, files: [hidden] });
    await owner.execute(scope, { type: 'save', draft: memory(taxPath) });
    for (const [id, applicability] of [['symbol-project', 'project'], ['symbol-worktree', 'worktree']] as const) {
      await owner.execute(scope, { type: 'save', draft: { ...memory(taxPath), files: [], id, scope: applicability } });
    }
    await owner.dispose();

    const symbolId = checkout.symbols[0].id;
    const taxId = tax.symbols[0].id;
    const attempts = [
      { scope, memory: 'symbol-project', ids: [symbolId, hidden.symbols[0].id], mode: 'committed' },
      { scope, memory: 'symbol-project', ids: [taxId], mode: 'effective' },
      { scope: { ...scope, commit: 'c'.repeat(40) }, memory: 'symbol-project', ids: [taxId], mode: 'committed' },
      { scope: { ...scope, worktree: 'other' }, memory: 'symbol-project', ids: [taxId], mode: 'committed' },
      { scope, memory: 'symbol-project', ids: [symbolId], mode: 'committed' },
      { scope, memory: 'symbol-worktree', ids: [taxId], mode: 'effective' },
    ];
    const { stdout } = await promisify(execFile)(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `
      import { Database } from '@relate/relate';
      import { linkMemorySymbols, memorySymbolIds } from './server/intelligence/code-symbol-memory.ts';
      const db = Database.open(process.argv[1]);
      const connection = db.connect();
      const results = [];
      for (const { scope, memory, ids, mode } of JSON.parse(process.argv[2])) {
        connection.begin();
        try { await linkMemorySymbols(connection, scope, memory, ids, mode); connection.commit(); results.push(true); }
        catch { connection.rollback(); results.push(false); }
      }
      db.checkpoint();
      console.log(JSON.stringify({ results, symbols: await memorySymbolIds(connection, 'symbol-project') }));
    `, store, JSON.stringify(attempts)], { timeout: 10_000 });
    expect(JSON.parse(stdout)).toEqual({ results: [false, false, false, false, true, true], symbols: [symbolId] });

    const reopened = open();
    expect(await reopened.execute(scope, { type: 'code.symbol', mode: 'committed', id: symbolId })).toMatchObject({ memoryIds: ['symbol-project'] });
    for (const target of [{ path: taxPath }, { symbolId: taxId }]) {
      expect(await reopened.execute(scope, { type: 'code.impact', mode: 'effective', options: target })).toMatchObject({
        memoryIds: expect.arrayContaining(['symbol-project', 'symbol-worktree', 'shared-memory']),
      });
    }
    for (const mode of ['committed', 'effective'] as const) {
      const retired = await reopened.execute<{ retired: string }>(scope, { type: 'code.semanticClear', mode });
      await reopened.execute(scope, { type: 'code.collect', generation: retired.retired });
    }
    await reopened.execute(scope, { type: 'code.collect', generation: staged });
    await build(reopened, files);
    expect(await reopened.execute(scope, { type: 'code.symbol', mode: 'committed', id: symbolId })).toMatchObject({ memoryIds: ['symbol-project'] });
    const other = { ...scope, worktree: 'other' };
    await build(reopened, files, 'committed', other);
    expect(await reopened.execute(other, { type: 'code.symbol', mode: 'committed', id: taxId })).toMatchObject({ memoryIds: ['shared-memory'] });
    expect(await reopened.execute(other, { type: 'code.symbol', mode: 'committed', id: symbolId })).toMatchObject({ memoryIds: ['symbol-project'] });
    await reopened.execute(scope, { type: 'change', id: 'symbol-project', action: 'archive' });
    expect(await reopened.execute(scope, { type: 'code.symbol', mode: 'committed', id: symbolId })).toMatchObject({ memoryIds: [] });
  });
});
