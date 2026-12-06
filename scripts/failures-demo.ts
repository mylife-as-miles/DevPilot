import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import type { ToolItem, TurnItem } from '../shared/protocol';
import { App } from '../server/app';
import { DemoProvider } from '../server/providers/demo';
import { callKnowledge, type KnowledgeName } from '../server/providers/knowledge-tool';
import { registerIntelligence } from '../server/services/intelligence';

const scratch = await mkdtemp(path.join(os.tmpdir(), 'devpilot-failures-replay-'));
const home = path.join(scratch, 'profile');
const cwd = path.join(scratch, 'checkout');
const source = path.join(cwd, 'session.ts');
const failing = 'export const sessionStatus = (remaining: number) => remaining >= 0 ? 200 : 401;\n';
const partial = 'export const sessionStatus = (remaining: number) => remaining >= 0 ? 200 : 403;\n';
const fixed = 'export const sessionStatus = (remaining: number) => remaining > 0 ? 200 : 401;\n';
const command = ['--experimental-strip-types', '--test', 'session.test.ts'];
const deliveries: string[] = [];
let app: App | undefined;

function git(...args: string[]) {
  return execFileSync('git', ['-C', cwd, '-c', `core.hooksPath=${os.devNull}`, ...args], { encoding: 'utf8',
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull, GIT_AUTHOR_NAME: 'Demo',
      GIT_AUTHOR_EMAIL: 'demo@example.invalid', GIT_COMMITTER_NAME: 'Demo', GIT_COMMITTER_EMAIL: 'demo@example.invalid' }, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function open() {
  const app = new App({ home, quiet: true, providers: (['claude', 'codex'] as const).map(id => context => {
    const provider = new DemoProvider(context, { speed: 0 });
    Object.assign(provider, { id, name: id });
    const open = provider.open.bind(provider);
    provider.open = async (rt, options) => {
      const handle = await open(rt, options);
      handle.send = async (item, send) => {
        send?.check?.();
        send?.taken?.();
        if (rt.get(item.id)) rt.taken(item.id);
        deliveries.push(item.text);
        rt.beginTurn();
        const started = Date.now();
        if (item.text.includes('Run the session check') || item.text.includes('Run an unrelated check')) {
          const argv = item.text.includes('Run an unrelated check') ? ['--test', 'smoke.test.mjs'] : command;
          const outcome = await new Promise<{ code: number; text: string }>((resolve, reject) => execFile(process.execPath, argv,
            { cwd, timeout: 8000, maxBuffer: 80_000 }, (error, text, stderr) => {
              if (error && typeof error.code !== 'number') reject(error);
              else resolve({ code: typeof error?.code === 'number' ? error.code : 0, text: text + stderr });
            }));
          rt.add<ToolItem>({ type: 'tool', name: 'Bash', kind: 'bash', title: 'Run the check', detail: { command: `node ${argv.join(' ')}`, cwd },
            status: outcome.code ? 'error' : 'done', result: { exitCode: outcome.code, isError: !!outcome.code, text: outcome.text }, endedAt: Date.now() });
        }
        rt.add<TurnItem>({ type: 'turn', durationMs: Date.now() - started, stopReason: 'completed' });
        rt.endTurn();
      };
      return handle;
    };
    return provider;
  }) });
  registerIntelligence(app);
  return app;
}

async function tool<T>(app: App, sessionId: string, name: KnowledgeName, input: unknown, id?: string) {
  const result = await callKnowledge(app.intelligence, app.runtime(sessionId), name, input, id);
  assert(result.ok, result.text);
  return JSON.parse(result.text) as T;
}

async function session(app: App, provider: 'claude' | 'codex', title: string) {
  return (await app.call('session.create', { provider, cwd, title })).session.id;
}

async function run(app: App, sessionId: string, text = 'Run the session check.') {
  const rt = app.runtime(sessionId);
  const boundary = rt.items.length;
  assert((await app.call('session.send', { sessionId, text })).ok);
  for (let i = 0; i < 180; i++) {
    const items = rt.items.slice(boundary);
    const evidence = items.find((row): row is ToolItem => row.type === 'tool' && row.kind === 'bash');
    if (items.some(row => row.type === 'turn')) return evidence;
    await wait(20);
  }
  throw new Error('Controlled turn did not settle.');
}

try {
  await mkdir(cwd);
  await mkdir(home);
  await writeFile(source, failing);
  await writeFile(path.join(cwd, 'session.test.ts'), `import assert from 'node:assert/strict';
import test from 'node:test';
import { sessionStatus } from './session.ts';
export const expectedStatus = 401;
test('expired session preserves unauthorized response', () => assert.equal(sessionStatus(0), expectedStatus));
`);
  await writeFile(path.join(cwd, 'smoke.test.mjs'), "import test from 'node:test';\ntest('unrelated smoke', () => {});\n");
  await writeFile(path.join(home, 'state.json'), JSON.stringify({ projects: [], accounts: [], sessions: [], settings: { onboarded: true, prewarm: false } }));
  git('init', '-qb', 'main'); git('add', '.'); git('commit', '-qm', 'Session status fixture');
  app = open();
  const claude = await session(app, 'claude', 'Claude investigation');
  await app.call('failures.configure', { sessionId: claude, policy: { enabled: true, advisories: true } });
  await app.call('handover.configure', { sessionId: claude, policy: { enabled: true, capture: false } });
  const task = await app.call('handover.editTask', { sessionId: claude, edit: { action: 'start', objective: 'Preserve the session response for expired clients' } });
  await app.call('codebase.build', { sessionId: claude });
  assert.equal((await run(app, claude))?.result?.exitCode, 1);
  let baseline;
  for (let i = 0; i < 60 && !baseline; i++) {
    baseline = (await app.call('failures.overview', { sessionId: claude })).matches[0]?.episode;
    if (!baseline) await wait(25);
  }
  assert(baseline);
  assert.equal(baseline.workItemId, task.task?.id);
  const unsuccessful = await tool<{ id: string }>(app, claude, 'record_failure_attempt', { id: baseline.id, action: 'propose',
    description: 'Change the status used for negative durations while keeping the expiration comparison.' }, 'failed-attempt');
  await writeFile(source, partial);
  const failed = await run(app, claude);
  assert.equal(failed?.result?.exitCode, 1);
  await tool(app, claude, 'record_failure_attempt', { id: baseline.id, action: 'outcome', attemptId: unsuccessful.id, evidenceId: failed!.id });
  const codex = await session(app, 'codex', 'Codex investigation');
  const found = await tool<{ episode: { id: string } }[]>(app, codex, 'find_previous_failures', { fingerprint: baseline.signature.fingerprint });
  assert.equal(found[0]?.episode.id, baseline.id);
  const resolution = await tool<{ id: string }>(app, codex, 'record_failure_attempt', { id: baseline.id, action: 'propose',
    description: 'Treat a zero remaining duration as expired and retain the existing unauthorized status.' }, 'verified-attempt');
  const irrelevant = await run(app, codex, 'Run an unrelated check.');
  assert.equal(irrelevant?.result?.exitCode, 0);
  const refused = await callKnowledge(app.intelligence, app.runtime(codex), 'record_failure_attempt',
    { id: baseline.id, action: 'outcome', attemptId: resolution.id, evidenceId: irrelevant!.id });
  assert(!refused.ok);
  await writeFile(source, fixed);
  const passed = await run(app, codex);
  assert.equal(passed?.result?.exitCode, 0);
  await tool(app, codex, 'record_failure_attempt', { id: baseline.id, action: 'outcome', attemptId: resolution.id, evidenceId: passed!.id });
  const detail = await app.call('failures.detail', { sessionId: codex, id: baseline.id });
  assert.equal(detail?.episode.state, 'verified');
  assert.deepEqual(detail?.attempts.map(row => row.outcome).sort(), ['failed', 'verified']);
  await app.dispose(); app = open();
  const fresh = await session(app, 'codex', 'Independent session after restart');
  await writeFile(source, failing);
  assert.equal((await run(app, fresh))?.result?.exitCode, 1);
  let recurrence;
  for (let i = 0; i < 60 && !recurrence; i++) {
    recurrence = (await app.call('failures.overview', { sessionId: fresh })).matches.find(row => row.episode.recurrenceOf === baseline.id);
    if (!recurrence) await wait(25);
  }
  assert(recurrence);
  const started = performance.now();
  const lookup = await app.call('failures.search', { sessionId: fresh, query: { fingerprint: baseline.signature.fingerprint } });
  const retrievalMs = performance.now() - started;
  assert(lookup.some(row => row.episode.id === baseline.id && row.episode.state === 'verified'));
  const symbol = (await app.call('codebase.search', { sessionId: fresh, query: 'expectedStatus' })).matches[0];
  assert(symbol && 'id' in symbol && typeof symbol.id === 'string');
  const connected = await app.call('failures.search', { sessionId: fresh, query: { symbol: symbol.id } });
  assert(connected.some(row => row.via === 'symbol' && row.episode.id === baseline.id));
  await run(app, fresh, 'Investigate the recurring failure in session.test.ts.');
  const delivered = deliveries.at(-1)?.match(/\n\n<failure_experience>\n[\s\S]+?\n<\/failure_experience>/)?.[0];
  assert(delivered && delivered.includes(baseline.id), 'The next task must receive the verified historical episode.');
  assert(Buffer.byteLength(delivered) <= 2800, 'The delivered advisory must fit the prompt budget.');
  await app.call('failures.configure', { sessionId: fresh, policy: { advisories: false } });
  await run(app, fresh, 'Investigate the recurring failure in session.test.ts again.');
  assert(!deliveries.at(-1)?.includes('<failure_experience>'));
  console.log(JSON.stringify({ mode: 'controlled provider replay; real Git, RelateDB and test exits', fingerprint: baseline.signature.fingerprint,
    diagnostic: baseline.signature.diagnostic, evidence: detail?.episode.verification, graphPath: 'SemanticIdentity ← declaration ← artifact ← entry → File ← FailureEpisode',
    persistence: { recurrenceLinked: true, verifiedLessonRecovered: true }, disabled: { contextBytes: 0 },
    enabled: { retrievalMs: Math.round(retrievalMs * 100) / 100, knownFailedAttempts: 1, verifiedMatches: 1,
      advisoryDelivered: true, contextBytes: Buffer.byteLength(delivered) } }, null, 2));
} finally {
  try { await app?.dispose(); } finally { await rm(scratch, { recursive: true, force: true }); }
}
