import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { SessionRuntime } from '../server/core/runtime';
import { contextPackage, Intelligence } from '../server/intelligence/service';
import type { UserItem } from '../shared/protocol';

const size = Number(process.argv[2] ?? 250);
if (!Number.isSafeInteger(size) || size < 1 || size > 2000) throw new Error('Choose 1–2000 benchmark memories.');
const root = await mkdtemp(path.join(os.tmpdir(), 'devpilot-memory-benchmark-'));
const cwd = path.join(root, 'project');
await mkdir(cwd);
const service = new Intelligence(path.join(root, 'profile'));
const meta = { provider: 'claude' as const, cwd, title: 'Benchmark', titleSource: 'user' as const, model: 'fixture', mode: 'default', status: 'idle' as const,
  createdAt: 1, updatedAt: 1, usage: { inputTokens: 0, outputTokens: 0, turns: 0 } };
const runtime = (id: string) => new SessionRuntime({ ...meta, id }, () => {}, () => {});
const rt = runtime('writer');
const monitor = monitorEventLoopDelay({ resolution: 10 });
const cpu = process.cpuUsage();
const time = async <T>(run: () => Promise<T>) => {
  const start = performance.now();
  const result = await run();
  return { result, ms: performance.now() - start };
};
const percentile = (samples: number[], p: number) => [...samples].sort((a, b) => a - b)[Math.min(samples.length - 1, Math.floor(samples.length * p))];
const round = (n: number) => Number(n.toFixed(2));

try {
  monitor.enable();
  const cold = await time(() => service.configure(rt, { enabled: true }));
  if (cold.result.status !== 'ready') throw new Error(cold.result.error);
  const writes = [];
  for (let i = 0; i < size; i++) writes.push((await time(() => service.remember(rt, {
    kind: 'technical_constraint', title: `Checkout boundary ${i}`,
    content: `Checkout module fixture ${i} preserves response fields for existing clients.`,
    scope: 'project', relatedFiles: [`src/checkout-${i}.ts`],
  }))).ms);
  const reads = [];
  const prompts = [];
  for (let i = 0; i < 25; i++) {
    const request = `Update src/checkout-${i % size}.ts`;
    reads.push((await time(() => service.search(rt, { query: request }))).ms);
    const session = runtime('fresh-' + i);
    const card = session.add<UserItem>({ type: 'user', text: request, state: 'queued' });
    prompts.push((await time(() => service.beforePrompt(session, card))).ms);
  }
  const rows = await service.search(rt, { query: 'checkout' });
  const packing = [];
  for (let i = 0; i < 25; i++) packing.push((await time(async () => contextPackage(rows, 6500))).ms);
  const measured = process.cpuUsage(cpu);
  let child: string | undefined;
  if (process.platform === 'linux') {
    try { child = execFileSync('ps', ['--ppid', String(process.pid), '-o', 'rss=,pcpu=,args='], { encoding: 'utf8' }).trim().split('\n').find(line => /intelligence[\\/]owner\.ts/.test(line))?.trim().split(/\s+/).slice(0, 2).join(' '); }
    catch { /* ps is optional. */ }
  }
  console.log(JSON.stringify({
    dataset: size, os: process.platform, architecture: process.arch, cpu: os.cpus()[0]?.model, logicalCpus: os.availableParallelism(),
    coldMs: round(cold.ms), writeP50Ms: round(percentile(writes, 0.50)), writeP95Ms: round(percentile(writes, 0.95)),
    searchP50Ms: round(percentile(reads, 0.50)), searchP95Ms: round(percentile(reads, 0.95)),
    preparationP50Ms: round(percentile(prompts, 0.50)), preparationP95Ms: round(percentile(prompts, 0.95)),
    contextPackingP95Ms: round(percentile(packing, 0.95)),
    eventLoopP99Ms: round(monitor.percentile(99) / 1e6), eventLoopMaxMs: round(monitor.max / 1e6),
    bridgeRssMiB: round(process.memoryUsage.rss() / 1024 ** 2), bridgeCpuMs: round((measured.user + measured.system) / 1000),
    ownerPsRssKiBAndCpuPercent: child,
  }, null, 2));
} finally {
  monitor.disable();
  await service.dispose();
  await rm(root, { recursive: true, force: true });
}
