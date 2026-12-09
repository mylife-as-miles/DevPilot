import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { setTimeout } from 'node:timers/promises';
import { App } from '../server/app';
import { DemoProvider } from '../server/providers/demo';
import { registerIntelligence } from '../server/services/intelligence';
import type { CodeGenerationSummary, CodeProductionStatus } from '../shared/code-intelligence';

const cli = process.argv.slice(2);
const repo = cli[0] === '--repo' ? path.resolve(cli[1] ?? '.') : undefined;
const sizes = repo ? [0] : (cli[0] ?? '250,1000,5000').split(',').map(Number);
if (sizes.some(count => !Number.isSafeInteger(count) || count < (repo ? 0 : 2) || count > 8000)) {
  throw new Error('Pass comma-separated file counts between 2 and 8000, or --repo with a Git checkout.');
}

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull, GIT_AUTHOR_NAME: 'Benchmark fixture',
      GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Benchmark fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid' },
  }).trim();
}

function fileAt(i: number) { return `src/group-${Math.floor(i / 200)}/unit-${i}.ts`; }

async function fixture(cwd: string, count: number) {
  await mkdir(cwd);
  git(cwd, 'init', '-b', 'main');
  for (let group = 0; group < Math.ceil(count / 200); group++) {
    await mkdir(path.join(cwd, 'src', `group-${group}`), { recursive: true });
  }
  for (let i = 0; i < count; i++) {
    const file = fileAt(i);
    const relative = i && path.posix.relative(path.posix.dirname(file), fileAt(i - 1)).replace(/\.ts$/, '');
    const dependency = relative && (relative.startsWith('.') ? relative : './' + relative);
    await writeFile(path.join(cwd, file), dependency
      ? `import { quote${i - 1} } from '${dependency}';\nexport function quote${i}(value: number) { return quote${i - 1}(value) + 1; }\n`
      : 'export function quote0(value: number) { return value + 1; }\n');
  }
  git(cwd, 'add', '.');
  git(cwd, 'commit', '-qm', 'Initial graph fixture');
}

function round(value: number) { return Number(value.toFixed(2)); }

function percentiles(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const quantile = (percent: number) => sorted[Math.max(0, Math.ceil(sorted.length * percent) - 1)];
  return { samples: sorted.length, p50: round(quantile(.5)), p95: round(quantile(.95)), p99: round(quantile(.99)) };
}

async function collect<T>(run: () => Promise<T>, count = 40) {
  for (let i = 0; i < 8; i++) await run();
  const samples: number[] = [];
  for (let i = 0; i < count; i++) {
    const at = performance.now();
    await run();
    samples.push(performance.now() - at);
  }
  return percentiles(samples);
}

async function bytesOf(directory: string): Promise<number> {
  let bytes = 0;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const child = path.join(directory, entry.name);
    if (entry.isDirectory()) bytes += await bytesOf(child);
    else if (entry.isFile()) bytes += (await stat(child)).size;
  }
  return bytes;
}

function descendantRss(root: number): Promise<number> {
  if (process.platform !== 'linux') return Promise.resolve(0);
  return new Promise(resolve => execFile('/bin/ps', ['-eo', 'pid=,ppid=,rss='], {
    encoding: 'utf8', timeout: 800, maxBuffer: 512_000,
  }, (error, stdout) => {
    if (error) return resolve(0);
    const children = new Map<number, number[]>();
    const rss = new Map<number, number>();
    for (const line of stdout.trim().split('\n')) {
      const [pid, parent, kib] = line.trim().split(/\s+/).map(Number);
      if (!pid || !Number.isFinite(kib)) continue;
      const siblings = children.get(parent) ?? [];
      siblings.push(pid);
      children.set(parent, siblings);
      rss.set(pid, kib);
    }
    const pending = [root];
    let total = 0;
    while (pending.length) {
      const pid = pending.pop()!;
      total += rss.get(pid) ?? 0;
      pending.push(...(children.get(pid) ?? []));
    }
    resolve(total * 1024);
  }));
}

function indexed(result: CodeProductionStatus) {
  assert(result.state === 'ready' && 'generation' in result.index, JSON.stringify(result));
  return result.index as CodeGenerationSummary;
}

async function benchmark(size: number) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'devpilot-production-benchmark-'));
  const home = path.join(dir, 'profile');
  const cwd = repo ?? path.join(dir, 'repo');
  let app: App | undefined;
  try {
    if (!repo) await fixture(cwd, size);
    await mkdir(home);
    await writeFile(path.join(home, 'state.json'), JSON.stringify({
      projects: [], settings: { onboarded: true, prewarm: false }, sessions: [], accounts: [],
    }));
    const current = app = new App({ home, quiet: true, providers: [ctx => new DemoProvider(ctx)] });
    registerIntelligence(current);
    const makeSession = async (title: string) => (await current.call('session.create', { provider: 'demo', cwd, title })).session.id;
    const sessionId = await makeSession('Codebase benchmark');
    const memorySession = await makeSession('Concurrent project memory');
    await current.call('intelligence.policy', { sessionId: memorySession, policy: { enabled: true } });
    const target = repo ? 'server/app.ts' : fileAt(0);
    for (let i = 0; i < 35; i++) {
      await current.call('intelligence.save', { sessionId: memorySession, memory: {
        kind: 'technical_constraint', title: `Contract observation ${i}`,
        content: `Project contract observation ${i} preserves compatibility.`, relatedFiles: [target],
      } });
    }
    const memory = async () => {
      const matches = await current.call('intelligence.search', { sessionId: memorySession, search: { files: [target], limit: 8 } });
      assert(matches.length > 0);
    };
    const memoryBefore = await collect(memory);
    const loop = monitorEventLoopDelay({ resolution: 10 });
    loop.enable();
    let peakBridge = process.memoryUsage.rss();
    let peakTree = 0;
    let sampling = false;
    const monitor = setInterval(() => {
      if (sampling) return;
      sampling = true;
      peakBridge = Math.max(peakBridge, process.memoryUsage.rss());
      void descendantRss(process.pid).then(bytes => { peakTree = Math.max(peakTree, bytes); }).finally(() => { sampling = false; });
    }, 120);
    const concurrent: number[] = [];
    const competingWrites: number[] = [];
    let busy = true;
    let memoryErrors = 0;
    const competing = (async () => {
      await setTimeout(80);
      let observations = 0;
      while (busy) {
        const at = performance.now();
        try {
          if (++observations % 5) {
            await memory();
            concurrent.push(performance.now() - at);
          } else {
            await current.call('intelligence.save', { sessionId: memorySession, memory: {
              kind: 'technical_constraint', title: `Concurrent observation ${observations}`,
              content: `Fixture observation ${observations} preserves the public contract.`, relatedFiles: [target],
            } });
            competingWrites.push(performance.now() - at);
          }
        } catch { memoryErrors++; }
        await setTimeout(120);
      }
    })();
    let index: CodeGenerationSummary;
    let initialMs: number;
    const started = performance.now();
    try {
      index = indexed(await current.call('codebase.build', { sessionId, mode: 'committed' }));
      initialMs = performance.now() - started;
    } finally {
      busy = false;
      await competing;
      clearInterval(monitor);
      loop.disable();
    }
    if (!repo) assert.equal(index.files, size);
    const memoryAfter = await collect(memory);
    const query = repo ? 'register' : 'quote0';
    const search = () => current.call('codebase.search', { sessionId, query, limit: 8 });
    const symbol = (await search()).matches[0];
    assert(symbol, 'Benchmark symbol lookup returned no records.');
    const file = () => current.call('codebase.inspect', { sessionId, path: symbol.path });
    const impact = () => current.call('codebase.impact', { sessionId, options: { path: target, depth: 3, limit: 16 } });
    const queryTimes = { search: await collect(search), file: await collect(file), impact: await collect(impact) };
    const noopStart = performance.now();
    const unchanged = indexed(await current.call('codebase.build', { sessionId, mode: 'committed' }));
    assert.equal(unchanged.generation, index.generation);
    const unchangedMs = performance.now() - noopStart;
    let refresh;
    let overlay;
    if (!repo) {
      await writeFile(path.join(cwd, target), 'export function quote0(value: number) { return value + 2; }\n');
      git(cwd, 'add', target);
      git(cwd, 'commit', '-qm', 'Same-size leaf modification');
      const at = performance.now();
      const refreshed = indexed(await current.call('codebase.build', { sessionId, mode: 'committed' }));
      refresh = { ms: round(performance.now() - at), parsed: refreshed.parsed, reused: refreshed.reused };
      await writeFile(path.join(cwd, target), 'export function quote0(value: number) { return value + 3; }\n');
      const workingAt = performance.now();
      const effective = indexed(await current.call('codebase.build', { sessionId, mode: 'effective' }));
      const overlayMs = performance.now() - workingAt;
      assert.equal(effective.changes, 1);
      assert.equal(effective.commit, refreshed.commit);
      const view = await current.call('codebase.inspect', { sessionId, path: target, mode: 'effective' });
      assert.equal(view.file?.file.layer, 'working_tree');
      overlay = { ms: round(overlayMs), reused: effective.reused, changed: effective.changes };
    }
    await current.dispose();
    app = undefined;
    return {
      dataset: repo ? path.basename(cwd) : `generated ${size} TypeScript files`, index, initialMs: round(initialMs),
      unchangedMs: round(unchangedMs), refresh, overlay, queryMs: queryTimes, memoryMs: {
        before: memoryBefore, after: memoryAfter, during: concurrent.length ? percentiles(concurrent) : null,
        writesDuring: competingWrites.length ? percentiles(competingWrites) : null, errors: memoryErrors,
      },
      memoryMiB: { bridge: round(peakBridge / 1024 ** 2), processTree: round(peakTree / 1024 ** 2) },
      loopMs: { p95: round(loop.percentile(95) / 1e6), p99: round(loop.percentile(99) / 1e6), max: round(loop.max / 1e6) },
      storeBytes: await bytesOf(path.join(home, 'intelligence', 'projects')),
    };
  } finally {
    try { await app?.dispose(); } finally { await rm(dir, { recursive: true, force: true }); }
  }
}

console.log(JSON.stringify({ hardware: { cpu: os.cpus()[0]?.model, availableCpus: os.availableParallelism(), node: process.version,
  platform: process.platform + '-' + process.arch, git: git(process.cwd(), 'version') } }));
for (const size of sizes) console.log(JSON.stringify(await benchmark(size)));
