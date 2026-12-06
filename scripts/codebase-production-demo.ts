import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { CodeSymbolResult } from '../shared/code-intelligence';
import { SessionRuntime } from '../server/core/runtime';
import { Intelligence } from '../server/intelligence/service';
import { callKnowledge, type KnowledgeName } from '../server/providers/knowledge-tool';

const temporary = await mkdtemp(path.join(os.tmpdir(), 'devpilot-codebase-demo-'));
const cwd = path.join(temporary, 'checkout');
const lane = path.join(temporary, 'isolated-lane');
const profile = path.join(temporary, 'profile');
const files = {
  'src/model.ts': 'export interface CheckoutResponse { total: number; currency: string }\n',
  'src/service.ts': `import type { CheckoutResponse } from './model';
export function applyDiscount(subtotal: number, discount: number) {
  return Math.max(0, subtotal - Math.round(discount));
}
export function quoteCheckout(value: number): CheckoutResponse {
  return { total: applyDiscount(value, 2), currency: 'USD' };
}
`,
  'src/controller.ts': `import { quoteCheckout } from './service';
export function handleCheckout(value: number) { return quoteCheckout(value); }
`,
  'tests/checkout.test.ts': `import { handleCheckout } from '../src/controller';
export function assertCheckoutContract() {
  const response = handleCheckout(10);
  return response.total === 8 && response.currency === 'USD';
}
`,
};

function git(...args: string[]) {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull, GIT_AUTHOR_NAME: 'Demo fixture',
      GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Demo fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid' },
  }).trim();
}

function session(id: string, provider: 'claude' | 'codex', folder = cwd) {
  return new SessionRuntime({
    cwd: folder, id, title: id, titleSource: 'user', provider, model: 'replay', mode: 'default', status: 'idle',
    createdAt: 1, updatedAt: 1, usage: { inputTokens: 0, outputTokens: 0, turns: 0 },
  }, () => {}, () => {});
}

async function tool<T>(memory: Intelligence, runtime: SessionRuntime, name: KnowledgeName, input: unknown) {
  const result = await callKnowledge(memory, runtime, name, input);
  assert(result.ok, result.text);
  return JSON.parse(result.text) as T;
}

function symbol(matches: unknown[], wanted: string): CodeSymbolResult {
  const found = matches.find(match => !!match && typeof match === 'object' && 'name' in match && match.name === wanted);
  assert(found && typeof found === 'object' && 'id' in found);
  return found as CodeSymbolResult;
}

let memory: Intelligence | undefined;
try {
  await mkdir(path.join(cwd, 'src'), { recursive: true });
  await mkdir(path.join(cwd, 'tests'));
  for (const [file, text] of Object.entries(files)) await writeFile(path.join(cwd, file), text);
  git('init', '-b', 'main');
  git('add', '.');
  git('commit', '-qm', 'Create checkout fixture');
  git('worktree', 'add', '--detach', lane);
  const original = git('rev-parse', 'HEAD');
  memory = new Intelligence(profile);
  const claude = session('claude-architecture', 'claude');
  await memory.configure(claude, { enabled: true });
  const index = await memory.code.build(claude);
  assert(index.state === 'ready' && 'generation' in index.index);
  console.log('Controlled Claude and Codex replay using real Git, TypeScript and RelateDB');
  const initial = await memory.code.search(claude, { query: 'quoteCheckout' });
  const quote = symbol(initial.matches, 'quoteCheckout');
  const decision = await tool<{ id: string }>(memory, claude, 'remember_project_decision', {
    title: 'Keep checkout compatible with legacy clients',
    decision: 'Preserve the total and currency fields of the public checkout response.',
    scope: 'project', relatedSymbolIds: [quote.id],
  });
  console.log('Claude recorded a decision linked to quoteCheckout.', decision.id);

  // A separate service and session reopen the persisted project graph.
  await memory.dispose();
  memory = new Intelligence(profile);
  const codex = session('codex-independent-checkout', 'codex');
  const impact = await tool<Awaited<ReturnType<Intelligence['code']['impact']>>>(memory, codex, 'get_code_impact', {
    options: { symbolId: quote.id, direction: 'incoming', kinds: ['calls'], depth: 3, limit: 8 },
  });
  assert(impact.memoryIds.includes(decision.id));
  assert(impact.paths.some(route => route.nodes.some(node => node.name === 'handleCheckout')));
  assert(impact.tests.some(route => route.nodes.some(node => node.path === 'tests/checkout.test.ts')));
  console.log(JSON.stringify({ indexedCommit: impact.index.commit, paths: impact.paths, tests: impact.tests, memoryIds: impact.memoryIds }, null, 2));

  const updated = files['src/service.ts'].replace('applyDiscount(value, 2)', 'applyDiscount(value, 3)');
  await writeFile(path.join(lane, 'src/service.ts'), updated);
  const delegated = session('codex-isolated-lane', 'codex', lane);
  const laneIndex = await memory.code.build(delegated, 'effective');
  assert(laneIndex.state === 'ready' && 'changes' in laneIndex.index && laneIndex.index.changes === 1);
  const overlay = await memory.code.inspect(delegated, 'src/service.ts', 'effective');
  assert.equal(overlay.file?.file.layer, 'working_tree');
  assert.equal((await memory.code.inspect(codex, 'src/service.ts')).file?.file.layer, 'committed');
  console.log('An uncommitted same-size lane edit appeared only in that lane’s effective view.');

  await writeFile(path.join(cwd, 'src/service.ts'), updated);
  git('add', 'src/service.ts');
  git('commit', '-qm', 'Change discount implementation in the fixture');
  assert.equal((await memory.code.status(codex)).state, 'stale');
  await memory.code.build(codex);
  const history = await memory.code.history(codex, { path: 'src/service.ts', limit: 12 });
  const freshness = await memory.freshness(codex, decision.id);
  assert.equal(history.items.length, 2);
  assert(freshness.comparison);
  assert.equal(freshness.comparison.basis, original);
  assert(freshness.comparison.files.some(file => file.path === 'src/service.ts' && file.state === 'changed'));
  console.log(JSON.stringify({ history, freshness }, null, 2));

  await memory.code.configure(codex, { enabled: false });
  const disabled = await callKnowledge(memory, codex, 'get_code_impact', { options: { path: 'src/service.ts' } });
  assert(!disabled.ok);
  assert((await memory.detail(codex, decision.id))?.memory.id === decision.id);
  console.log(JSON.stringify({
    graphEnabled: { paths: impact.paths.length, tests: impact.tests.length, linkedMemories: impact.memoryIds.length },
    graphDisabled: { graphResultAvailable: disabled.ok, projectMemoryStillAvailable: true },
  }));
} finally {
  try { await memory?.dispose(); } finally { await rm(temporary, { recursive: true, force: true }); }
}
