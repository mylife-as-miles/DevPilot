import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFile, mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { setTimeout as wait } from 'node:timers/promises';
import { handoverText } from '../server/accounts/handover';
import { App } from '../server/app';
import { itemsSince } from '../server/core/agent-switch';
import { DemoProvider } from '../server/providers/demo';
import type { Provider, ProviderContext } from '../server/providers/types';
import { registerIntelligence } from '../server/services/intelligence';
import type { CodeGenerationSummary } from '../shared/code-intelligence';
import type { ToolItem, TurnItem } from '../shared/protocol';

const input = process.argv.slice(2);
if (input[0] === '--repo') assert(input.length === 2, 'Use --repo followed by a Git checkout.');
const source = input[0] === '--repo' ? path.resolve(input[1]) : undefined;
const count = source ? 0 : Number(input[0] ?? 250);
assert(source || Number.isInteger(count) && count >= 10 && count <= 5000, 'Pass a source file count from 10 to 5000.');
const root = await mkdtemp(path.join(os.tmpdir(), 'devpilot-handover-benchmark-'));
const cwd = path.join(root, 'checkout');
const home = path.join(root, 'profile');
const target = source ? 'server/app.ts' : 'src/unit-0.ts';
const title = 'Preserve the public validation behavior';

function git(folder: string, ...args: string[]) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^git_/i.test(key)));
  return execFileSync('git', ['-C', folder, '-c', `core.hooksPath=${os.devNull}`, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000,
    env: { ...env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull, GIT_AUTHOR_NAME: 'Benchmark fixture',
      GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Benchmark fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid' },
  }).trim();
}

async function repository() {
  if (source) {
    git(root, 'clone', '--local', '--no-hardlinks', '-q', '--', source, cwd);
    return;
  }
  await mkdir(path.join(cwd, 'src'), { recursive: true });
  git(cwd, 'init', '-qb', 'main');
  for (let i = 0; i < count; i++) {
    const code = i ? `import { unit${i - 1} } from './unit-${i - 1}';\nexport function unit${i}(value: number) { return unit${i - 1}(value) + 1; }\n`
      : 'export function unit0(value: number) { return value + 1; }\n';
    await writeFile(path.join(cwd, `src/unit-${i}.ts`), code);
  }
  git(cwd, 'add', '.');
  git(cwd, 'commit', '-qm', 'Create the graph benchmark fixture');
}

function controlled(id: 'claude' | 'codex', context: ProviderContext): Provider {
  const provider = new DemoProvider(context, { speed: 0 });
  Object.assign(provider, { id, name: id });
  const open = provider.open.bind(provider);
  provider.open = async (rt, options) => {
    const handle = await open(rt, options);
    handle.send = async (item, send) => {
      send?.check?.();
      send?.taken?.();
      rt.taken(item.id);
      rt.beginTurn();
      rt.add<ToolItem>({ type: 'tool', name: 'Edit', kind: 'edit', title: 'Update the implementation file', status: 'done', detail: {},
        result: { diff: [{ path: target, status: 'modified', additions: 1, deletions: 0, hunks: [] }] } });
      rt.add<TurnItem>({ type: 'turn', durationMs: 10, stopReason: 'completed' });
      rt.endTurn();
    };
    return handle;
  };
  return provider as unknown as Provider;
}

async function timed<T>(values: number[], fn: () => Promise<T> | T) {
  const began = performance.now();
  const result = await fn();
  values.push(performance.now() - began);
  return result;
}

function summary(samples: number[]) {
  if (!samples.length) return { samples: 0, p50: null, p95: null, p99: null };
  const ordered = [...samples].sort((a, b) => a - b);
  const p = (q: number) => Math.round(100 * ordered[Math.max(0, Math.ceil(q * ordered.length) - 1)]) / 100;
  return { samples: ordered.length, p50: p(.50), p95: p(.95), p99: p(.99) };
}

async function sizeOf(folder: string): Promise<number> {
  const entries = await readdir(folder, { withFileTypes: true });
  const sizes = await Promise.all(entries.map(async entry => {
    const file = path.join(folder, entry.name);
    return entry.isDirectory() ? sizeOf(file) : entry.isFile() ? (await stat(file)).size : 0;
  }));
  return sizes.reduce((sum, size) => sum + size, 0);
}

let app: App | undefined;
try {
  await repository();
  await mkdir(home);
  await writeFile(path.join(home, 'state.json'), JSON.stringify({ projects: [], settings: { onboarded: true, prewarm: false }, sessions: [], accounts: [] }));
  function start() {
    const instance = new App({ home, userHome: root, quiet: true, providers: [ctx => controlled('claude', ctx), ctx => controlled('codex', ctx)] });
    registerIntelligence(instance);
    return instance;
  }
  let current = app = start();
  const { session: { id: sessionId } } = await current.call('session.create', { provider: 'claude', cwd, title: 'Handover benchmark' });
  const { session: { id: memorySession } } = await current.call('session.create', { provider: 'codex', cwd, title: 'Concurrent memory reads' });
  await current.call('intelligence.policy', { sessionId: memorySession, policy: { enabled: true, capture: false, context: false } });
  await current.call('intelligence.save', { sessionId: memorySession, memory: { kind: 'architectural_decision', title,
    content: 'Retain the published contract for existing consumers.', relatedFiles: [target] } });
  const graph = await current.call('codebase.build', { sessionId });
  assert(graph.state === 'ready' && 'generation' in graph.index);
  const generation = graph.index as CodeGenerationSummary;
  const store = path.join(home, 'intelligence', 'projects');
  await current.dispose();
  app = undefined;
  const storeBytesBefore = await sizeOf(store);
  current = app = start();
  await appendFile(path.join(cwd, target), '\n// Handover benchmark edit\n');
  await current.call('handover.configure', { sessionId, policy: { enabled: true, capture: true, graph: true } });
  await current.call('handover.editTask', { sessionId, edit: { action: 'start', objective: `Finish the validation change in \`${target}\`.` } });
  assert((await current.call('session.send', { sessionId, text: `Investigate \`${target}\`.` })).ok);
  const memorySearch = () => current.call('intelligence.search', { sessionId: memorySession, search: { files: [target], limit: 4 } });
  const baseline: number[] = [];
  for (let i = 0; i < 20; i++) assert((await timed(baseline, memorySearch)).length);
  const loop = monitorEventLoopDelay({ resolution: 10 });
  loop.enable();
  const checkpoint: number[] = [], preview: number[] = [], switching: number[] = [], delivery: number[] = [];
  const legacy: number[] = [], legacyBytes: number[] = [], contextBytes: number[] = [], concurrentMemory: number[] = [];
  const omitted: Record<string, number> = {};
  let active = true, errors = 0, fallback = 0, deltaReceipts = 0;
  const contender = (async () => {
    while (active) {
      try { assert((await timed(concurrentMemory, memorySearch)).length); } catch { errors++; }
      await wait(50);
    }
  })();
  try {
    for (let i = 0; i < 12; i++) {
      const rt = current.runtime(sessionId);
      const provider = rt.meta.provider === 'claude' ? 'codex' : 'claude';
      const knows = rt.meta.agents?.find(leg => leg.provider === provider)?.knows;
      const textual = await timed(legacy, () => handoverText(itemsSince(rt.items, knows), {
        from: rt.meta.provider, since: !!knows, todos: rt.todos, files: [target],
      }));
      legacyBytes.push(Buffer.byteLength(textual));
      assert((await timed(checkpoint, () => current.call('handover.checkpoint', { sessionId }))).checkpoint);
      assert((await timed(switching, () => current.call('session.switchAgent', { sessionId, provider }))).ok);
      const overview = await current.call('handover.overview', { sessionId });
      const transfer = overview.transfers.find(item => item.state === 'prepared' && item.to === provider);
      const round = transfer && await timed(preview, () => current.call('handover.preview', { sessionId, id: transfer.id }));
      for (const reason of new Set(round?.omitted ?? ['structured transfer unavailable'])) omitted[reason] = (omitted[reason] ?? 0) + 1;
      const submission = `handover-benchmark-${i}`;
      const delivered = await timed(delivery, async () => {
        assert((await current.call('session.send', { sessionId, text: `Continue from the handover, sample ${i}.`, submitId: submission })).ok);
        if (!round) return;
        for (let n = 0; n < 40; n++) {
          const currentState = await current.call('handover.overview', { sessionId });
          const row = currentState.transfers.find(item => item.id === round.transfer.id);
          if (row?.state === 'delivered') return row.manifest;
          await wait(25);
        }
      });
      if (delivered) {
        contextBytes.push(delivered.bytes);
        if (delivered.delta) deltaReceipts++;
      } else fallback++;
    }
  } finally {
    active = false;
    await contender;
    loop.disable();
  }
  await current.dispose();
  app = undefined;
  console.log(JSON.stringify({ dataset: source ? path.basename(source) : `generated ${count}`, revision: generation.commit,
    coverage: { files: generation.files, symbols: generation.symbols, relationships: generation.edges, complete: generation.complete },
    environment: { platform: process.platform, architecture: process.arch, cpu: os.cpus()[0]?.model,
      availableCpus: os.availableParallelism(), node: process.version, git: git(root, '--version') },
    checkpointMs: summary(checkpoint), previewMs: summary(preview), switchMs: summary(switching), submitAndReceiptMs: summary(delivery),
    textOnlyMs: summary(legacy), textOnlyBytes: summary(legacyBytes), structuredBytes: summary(contextBytes), fallback, deltaReceipts, omitted,
    memoryBeforeMs: summary(baseline), memoryDuringMs: summary(concurrentMemory), memoryErrors: errors,
    eventLoopDelayP99Ms: loop.percentile(99) / 1e6, storeBytesBefore, storeBytesAfter: await sizeOf(store) }, null, 2));
} finally {
  try { await app?.dispose(); } finally { await rm(root, { recursive: true, force: true }); }
}
