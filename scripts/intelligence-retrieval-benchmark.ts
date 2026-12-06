import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { SessionRuntime } from '../server/core/runtime';
import { Intelligence } from '../server/intelligence/service';
import type { SessionMeta, UserItem } from '../shared/protocol';

const order = process.argv[2] ?? 'small-first';
if (order !== 'small-first' && order !== 'large-first') throw new Error('Choose small-first or large-first.');
const sizes = order === 'small-first' ? [250, 1000] : [1000, 250];
const queryCount = 25;
const warmupRounds = 2;
const measureRounds = 10;
const coldQueries = [0, 7, 13, 24];
const root = await mkdtemp(path.join(os.tmpdir(), 'devpilot-retrieval-benchmark-'));
const services = new Set<Intelligence>();

function sample(samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  // Nearest-rank percentiles keep the statistic's sample index explicit.
  const rank = (p: number) => sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
  return { count: samples.length, minMs: round(rank(0)), p50Ms: round(rank(0.5)), p95Ms: round(rank(0.95)), p99Ms: round(rank(0.99)), maxMs: round(rank(1)) };
}

function round(value: number) { return Number(value.toFixed(2)); }

async function timed<T>(run: () => Promise<T>) {
  const started = performance.now();
  const value = await run();
  return { value, ms: performance.now() - started };
}

function runtime(cwd: string, id: string) {
  const meta: SessionMeta = {
    provider: 'claude', cwd, id, title: 'Retrieval benchmark', titleSource: 'user', model: 'fixture', mode: 'default',
    status: 'idle', createdAt: 1, updatedAt: 1, usage: { inputTokens: 0, outputTokens: 0, turns: 0 },
  };
  return new SessionRuntime(meta, () => {}, () => {});
}

function open(home: string) {
  const memory = new Intelligence(home);
  services.add(memory);
  return memory;
}

async function close(memory: Intelligence) {
  await memory.dispose();
  services.delete(memory);
}

async function seed(size: number) {
  const base = path.join(root, String(size));
  const cwd = path.join(base, 'project');
  const home = path.join(base, 'profile');
  await mkdir(cwd, { recursive: true });
  const memory = open(home);
  const session = runtime(cwd, 'writer');
  try {
    const enabled = await timed(() => memory.configure(session, { enabled: true }));
    assert.equal(enabled.value.status, 'ready', enabled.value.error);
    const writes: number[] = [];
    for (let i = 0; i < size; i++) {
      const { value, ms } = await timed(() => memory.remember(session, {
        kind: 'technical_constraint', title: `Checkout boundary ${i}`,
        content: `Checkout module fixture ${i} preserves response fields for existing clients.`,
        scope: 'project', relatedFiles: [`src/checkout-${i}.ts`],
      }));
      assert.equal(value.disposition, 'created');
      writes.push(ms);
    }
    assert.equal((await memory.status(session)).total, size);
    return {
      size, cwd, home, emptyStoreEnableMs: round(enabled.ms), relateVersion: enabled.value.version, writes: sample(writes),
      cold: [] as number[], search: [] as number[], preparation: [] as number[],
    };
  } finally {
    await close(memory);
  }
}

async function search(memory: Intelligence, session: SessionRuntime, query: number) {
  const { value, ms } = await timed(() => memory.search(session, { query: `Update src/checkout-${query}.ts` }));
  assert.ok(value.some(hit => hit.title === `Checkout boundary ${query}`), 'The search must return the cited fixture.');
  return ms;
}

async function prepare(memory: Intelligence, session: SessionRuntime, query: number) {
  const card = session.add<UserItem>({ type: 'user', text: `Update src/checkout-${query}.ts`, state: 'queued' });
  const { value, ms } = await timed(() => memory.beforePrompt(session, card));
  assert.ok(value?.text.includes(`Checkout boundary ${query}"`), 'Prompt preparation must retrieve the cited fixture.');
  return ms;
}

async function linuxFile(name: string) {
  return process.platform === 'linux' ? (await readFile(name, 'utf8').catch(() => '')).trim() || undefined : undefined;
}

async function surroundings() {
  const [loadAverage, cpuStat, cpuPressure] = await Promise.all([
    linuxFile('/proc/loadavg'), linuxFile('/sys/fs/cgroup/cpu.stat'), linuxFile('/sys/fs/cgroup/cpu.pressure'),
  ]);
  return {
    loadAverage: loadAverage?.split(' ').slice(0, 3).map(Number),
    cgroupCpu: cpuStat && Object.fromEntries(cpuStat.split('\n').map(line => {
      const [key, value] = line.split(' ');
      return [key, Number(value)];
    })),
    cgroupCpuPressure: cpuPressure,
  };
}

try {
  const datasets = [];
  for (const size of sizes) datasets.push(await seed(size));

  // Both databases are persisted before measuring. Alternate which case opens first for each pair.
  for (const [i, query] of coldQueries.entries()) {
    for (const dataset of i % 2 ? [...datasets].reverse() : datasets) {
      const memory = open(dataset.home);
      try { dataset.cold.push(await search(memory, runtime(dataset.cwd, `cold-${i}`), query)); }
      finally { await close(memory); }
    }
  }

  const warm = datasets.map(dataset => ({ dataset, memory: open(dataset.home), session: runtime(dataset.cwd, 'search') }));
  for (let roundIndex = 0; roundIndex < warmupRounds; roundIndex++) {
    for (let query = 0; query < queryCount; query++) {
      const pair = (roundIndex + query) % 2 ? [...warm].reverse() : warm;
      for (const { memory, session } of pair) await search(memory, session, query);
      for (const { dataset, memory } of [...pair].reverse()) await prepare(memory, runtime(dataset.cwd, `warm-${roundIndex}-${query}`), query);
    }
  }

  const before = await surroundings();
  const loop = monitorEventLoopDelay({ resolution: 10 });
  loop.enable();
  const cpuStart = process.cpuUsage();
  const wallStart = performance.now();
  try {
    for (let roundIndex = 0; roundIndex < measureRounds; roundIndex++) {
      // Rotate the query stream between repetitions to vary what each query follows.
      for (let position = 0; position < queryCount; position++) {
        const query = (position + roundIndex * 7) % queryCount;
        const pair = (roundIndex + query) % 2 ? [...warm].reverse() : warm;
        for (const { dataset, memory, session } of pair) dataset.search.push(await search(memory, session, query));
        for (const { dataset, memory } of [...pair].reverse()) {
          dataset.preparation.push(await prepare(memory, runtime(dataset.cwd, `measure-${roundIndex}-${query}`), query));
        }
      }
    }
  } finally {
    loop.disable();
  }
  const wallMs = round(performance.now() - wallStart);
  const cpu = process.cpuUsage(cpuStart);
  const after = await surroundings();

  console.log(JSON.stringify({
    measuredAt: new Date().toISOString(), runtime: process.version, os: process.platform, release: os.release(), architecture: process.arch,
    cpu: os.cpus()[0]?.model, availableLogicalCpus: os.availableParallelism(),
    linux: { quota: await linuxFile('/sys/fs/cgroup/cpu.max'), affinity: await linuxFile('/sys/fs/cgroup/cpuset.cpus.effective'),
      memoryLimitBytes: await linuxFile('/sys/fs/cgroup/memory.max'), before, after },
    conditions: { seedOrder: sizes, queryCount, warmupRounds, measureRounds, coldQueryCount: coldQueries.length,
      workload: 'non-Git folders; sequential interleaved requests; cold worker processes; OS filesystem cache is retained' },
    measurements: datasets.map(dataset => ({
      memories: dataset.size, relateVersion: dataset.relateVersion, emptyStoreEnableMs: dataset.emptyStoreEnableMs,
      writes: dataset.writes, coldQueriesMs: dataset.cold.map(round), warmSearch: sample(dataset.search),
      warmPromptPreparation: sample(dataset.preparation),
    })),
    measuredWarmPhase: { wallMs, bridgeCpuMs: round((cpu.user + cpu.system) / 1000),
      bridgeRssMiB: round(process.memoryUsage.rss() / 1024 ** 2), eventLoopP99Ms: round(loop.percentile(99) / 1e6),
      eventLoopMaxMs: round(loop.max / 1e6) },
  }, null, 2));
} finally {
  await Promise.allSettled([...services].map(close));
  await rm(root, { recursive: true, force: true });
}
