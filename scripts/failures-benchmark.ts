import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { setTimeout as wait } from 'node:timers/promises';
import { App } from '../server/app';
import { DemoProvider } from '../server/providers/demo';
import { registerIntelligence } from '../server/services/intelligence';
import { DatabaseOwners } from '../server/intelligence/database';
import { failureSignature } from '../server/intelligence/failure-normalize';
import { graphScope } from '../server/intelligence/graph';
import { projectScope } from '../server/intelligence/scope';

const existing = process.argv[2] === '--repo' ? path.resolve(process.argv[3] ?? '.') : undefined;
const scratch = await mkdtemp(path.join(os.tmpdir(), 'devpilot-failure-benchmark-'));
const cwd = path.join(scratch, 'repo');
const home = path.join(scratch, 'profile');
const file = existing ? 'server/app.ts' : 'src/unit0.ts';
const environment = `${process.platform}-${process.arch}/node-${process.versions.node.split('.')[0]}`;
let app: App | undefined;
process.env.SABLE_NO_GITHUB = '1';

function git(folder: string, ...args: string[]) {
  return execFileSync('git', ['-C', folder, '-c', `core.hooksPath=${os.devNull}`, ...args], { encoding: 'utf8', timeout: 30000,
    env: { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^git_/i.test(key))), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull,
      GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid' } }).trim();
}

async function timed(fn: () => Promise<unknown>, samples: number[], count = 25) {
  for (let i = 0; i < count; i++) {
    const at = performance.now();
    await fn();
    samples.push(performance.now() - at);
  }
}

function stats(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b);
  const percentile = (q: number) => Math.round((sorted[Math.ceil(sorted.length * q) - 1] ?? 0) * 100) / 100;
  return { count: values.length, p50: percentile(.5), p95: percentile(.95), p99: percentile(.99) };
}

try {
  if (existing) git(scratch, 'clone', '--local', '--no-hardlinks', '-q', '--', existing, cwd);
  else {
    await mkdir(path.join(cwd, 'src'), { recursive: true });
    for (let i = 0; i < 250; i++) await writeFile(path.join(cwd, 'src', `unit${i}.ts`),
      i ? `import { unit${i - 1} } from './unit${i - 1}';\nexport const unit${i} = unit${i - 1} + 1;\n` : 'export const unit0 = 0;\n');
    git(cwd, 'init', '-qb', 'main'); git(cwd, 'add', '.'); git(cwd, 'commit', '-qm', 'Benchmark fixture');
  }
  await mkdir(home);
  await writeFile(path.join(home, 'state.json'), JSON.stringify({ projects: [], sessions: [], accounts: [], settings: { onboarded: true, prewarm: false } }));
  const scope = await projectScope({ cwd });
  assert(scope);
  const db = new DatabaseOwners(path.join(home, 'intelligence'));
  const first = failureSignature('unit_test', 'Failed check: exercise contract 0');
  const writes: number[] = [];
  try {
    for (let i = 0; i < 120; i++) {
      const start = performance.now();
      await db.execute(graphScope(scope), { type: 'failure.observe', signature: failureSignature('unit_test', `Failed check: exercise contract ${i}`), observation: {
        id: `benchmark-observation-${i}`, itemId: `tool-${i}`, sessionId: `historical-${i}`, turnId: `turn-${i}`, provider: 'codex', model: 'fixture',
        at: i + 1, commit: scope.commitSha, files: [i < 25 ? file : 'src/other.ts'], environment, check: `invocation-${i}`, source: 'observed', outcome: 'failed', exitCode: 1,
      } });
      if (i > 3) writes.push(performance.now() - start);
    }
  } finally { await db.dispose(); }
  const repo = app = new App({ home, quiet: true, providers: [ctx => new DemoProvider(ctx)] });
  registerIntelligence(repo);
  const sessionId = (await repo.call('session.create', { provider: 'demo', cwd })).session.id;
  const writer = (await repo.call('session.create', { provider: 'demo', cwd })).session.id;
  const rt = repo.runtime(writer);
  await repo.call('intelligence.policy', { sessionId, policy: { enabled: true, capture: false } });
  await repo.call('intelligence.save', { sessionId, memory: { kind: 'technical_constraint', title: 'Preserve output', content: 'Preserve the established output contract.', relatedFiles: [file] } });
  await repo.call('handover.configure', { sessionId, policy: { enabled: true, capture: false } });
  await repo.call('handover.editTask', { sessionId, edit: { action: 'start', objective: 'Exercise handover during indexing.' } });
  const code = await repo.call('codebase.build', { sessionId });
  assert(code.state === 'ready');
  await repo.call('failures.configure', { sessionId, policy: { enabled: true } });
  const exact = () => repo.call('failures.search', { sessionId, query: { fingerprint: first.fingerprint } }).then(rows => { assert(rows.some(row => row.via === 'exact')); });
  const related = () => repo.call('failures.search', { sessionId, query: { files: [file] } }).then(rows => { assert(rows.some(row => row.via === 'file')); });
  const prior: Record<string, number[]> = { memory: [], code: [], handover: [] };
  const during: Record<string, number[]> = { memory: [], code: [], handover: [] };
  const operations = {
    memory: () => repo.call('intelligence.search', { sessionId, search: { files: [file], limit: 5 } }),
    code: () => repo.call('codebase.search', { sessionId, query: existing ? 'register' : 'unit0', limit: 5 }),
    handover: () => repo.call('handover.overview', { sessionId }),
  };
  for (const [name, op] of Object.entries(operations)) { await op(); await timed(op, prior[name], 18); }
  await exact(); await related();
  const exactMs: number[] = [], relatedMs: number[] = [], capture: number[] = [];
  const delay = monitorEventLoopDelay({ resolution: 10 }); delay.enable();
  let active = true, captureErrors = 0;
  rt.beginTurn();
  repo.intelligence.failures.begin(rt, 'benchmark-turn', 0);
  const contender = (async () => {
    for (let i = 0; active && i < 140; i++) {
      const start = performance.now();
      try {
        assert(await repo.intelligence.failures.report(rt, { category: 'build', diagnostic: `Fixture compilation observation ${i}`, files: [file] }, `report-${i}`));
        capture.push(performance.now() - start);
      } catch { captureErrors++; }
      await wait(25);
    }
  })();
  try {
    await timed(exact, exactMs, 30);
    await timed(related, relatedMs, 25);
    for (const [name, op] of Object.entries(operations)) await timed(op, during[name], 18);
  } finally { active = false; await contender; rt.endTurn(); delay.disable(); }
  console.log(JSON.stringify({ dataset: existing ? 'DevPilot checkout' : 'generated 250 files', revision: scope.commitSha, code: code.index,
    runtime: { cpu: os.cpus()[0]?.model, availableCpu: os.availableParallelism(), node: process.version, platform: process.platform + '-' + process.arch },
    seedWritesMs: stats(writes), captureMs: stats(capture), captureErrors,
    exactMs: stats(exactMs), relatedMs: stats(relatedMs), eventLoopMsP99: delay.percentile(99) / 1e6,
    phase1to3BeforeMs: Object.fromEntries(Object.entries(prior).map(([name, values]) => [name, stats(values)])),
    phase1to3DuringMs: Object.fromEntries(Object.entries(during).map(([name, values]) => [name, stats(values)])),
  }, null, 2));
} finally {
  try { await app?.dispose(); } finally { await rm(scratch, { recursive: true, force: true }); }
}
