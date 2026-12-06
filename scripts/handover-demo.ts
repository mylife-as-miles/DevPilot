import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as wait } from 'node:timers/promises';
import { handoverText } from '../server/accounts/handover';
import { App } from '../server/app';
import type { SessionRuntime } from '../server/core/runtime';
import { DemoProvider } from '../server/providers/demo';
import type { Provider, ProviderContext } from '../server/providers/types';
import { registerIntelligence } from '../server/services/intelligence';
import type { NoticeItem, ProviderId, TextItem, ToolItem, TurnItem, UserItem } from '../shared/protocol';

const name = 'Mobile clients depend on the legacy field order';
const objective = 'Implement session refresh while preserving the existing response format required by legacy mobile clients.';
const constraint = 'Preserve the refreshed and expiresAt response fields for legacy mobile clients.';
const continueTask = 'Continue the integration work from the latest checkpoint.';
const target = 'src/auth-service.ts';
const fixture = {
  'src/contract.ts': 'export interface RefreshResponse { refreshed: boolean; expiresAt: number }\n',
  [target]: `import type { RefreshResponse } from './contract.ts';
export function refreshSession(expiresAt: number): RefreshResponse {
  return { refreshed: true, expiresAt: expiresAt + 3600 };
}
`,
  'src/session-handler.ts': `import { refreshSession } from './auth-service.ts';
export function handleSession(expiresAt: number) { return refreshSession(expiresAt); }
`,
  'src/controller.ts': `import { handleSession } from './session-handler.ts';
export function postSession(expiresAt: number) { return handleSession(expiresAt); }
`,
  'tests/refresh.test.ts': `import assert from 'node:assert/strict';
import test from 'node:test';
import { refreshSession } from '../src/auth-service.ts';
test('extends a valid session', () => assert.deepEqual(refreshSession(3600), { refreshed: true, expiresAt: 7200 }));
`,
  'tests/integration.test.ts': `import assert from 'node:assert/strict';
import test from 'node:test';
import { postSession } from '../src/controller.ts';
test('rejects an expired session', () => assert.deepEqual(postSession(0), { refreshed: false, expiresAt: 0 }));
`,
};
const root = await mkdtemp(path.join(os.tmpdir(), 'devpilot-handover-replay-'));
const cwd = path.join(root, 'checkout');
const home = path.join(root, 'profile');
const prompts: { provider: ProviderId; text: string }[] = [];
let app: App | undefined;
let decisionId = '';

function git(...args: string[]) {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull, GIT_AUTHOR_NAME: 'Demo fixture',
      GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Demo fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid' },
  }).trim();
}

async function runCheck(rt: SessionRuntime, file: string) {
  const args = ['--test', '--experimental-strip-types', file];
  const exitCode = await new Promise<number | undefined>(resolve => {
    execFile(process.execPath, args, { cwd, timeout: 5000, maxBuffer: 200_000 }, error => {
      resolve(!error ? 0 : typeof error.code === 'number' ? error.code : undefined);
    });
  });
  rt.add<ToolItem>({ type: 'tool', name: 'Bash', kind: 'bash', title: 'Run a local test',
    status: exitCode === 0 ? 'done' : 'error', detail: { command: `node ${args.join(' ')}` }, result: { exitCode } });
  return exitCode;
}

function observeEdit(rt: SessionRuntime) {
  rt.add<ToolItem>({ type: 'tool', name: 'Edit', kind: 'edit', title: 'Edit the authentication service', status: 'done', detail: {},
    result: { diff: [{ path: target, status: 'modified', additions: 1, deletions: 0, hunks: [] }] } });
}

function controlled(id: 'claude' | 'codex', context: ProviderContext): Provider {
  const provider = new DemoProvider(context, { speed: 0 });
  Object.assign(provider, { id, name: id === 'claude' ? 'Claude Code' : 'Codex' });
  const open = provider.open.bind(provider);
  provider.open = async (rt, options) => {
    const handle = await open(rt, options);
    handle.send = async (item, send) => {
      send?.check?.();
      send?.taken?.();
      if (rt.get(item.id)) rt.taken(item.id);
      prompts.push({ provider: id, text: item.text });
      rt.beginTurn();
      let error: string | undefined;
      if (rt.meta.title === 'Earlier architecture session') {
        const result = await context.knowledge?.(rt, 'remember_project_decision', {
          title: name, decision: 'Maintain response field ordering in the JSON representation for older SDK consumers.',
          scope: 'project',
        });
        assert(result?.ok, result?.text);
        decisionId = (JSON.parse(result.text) as { id: string }).id;
        await appendFile(path.join(cwd, target), '\n');
        observeEdit(rt);
      } else if (id === 'claude' && rt.get<UserItem>(item.id)?.text === objective) {
        await writeFile(path.join(cwd, target), fixture[target].replace('  return {',
          '  if (!Number.isFinite(expiresAt)) return { refreshed: false, expiresAt: 0 };\n  return {'));
        observeEdit(rt);
        rt.setTodos([
          { content: 'Validate a nonnumeric expiry', status: 'completed' },
          { content: 'Correct expired-session handling at the controller boundary', status: 'in_progress' },
          { content: 'Rerun the integration regression', status: 'pending' },
        ]);
        assert.equal(await runCheck(rt, 'tests/refresh.test.ts'), 0);
        assert.equal(await runCheck(rt, 'tests/integration.test.ts'), 1);
        error = 'You have reached your usage limit.';
        const resetsAt = Date.now() + 3_600_000;
        context.emit({ type: 'limits.updated', provider: id,
          limits: [{ id: 'five_hour', label: '5-hour limit', percent: 100, resetsAt }], meta: { planLimits: true } });
        rt.add<NoticeItem>({ type: 'notice', variant: 'error', text: error,
          limit: { origin: 'user', userItemId: item.id, resetsAt, window: '5-hour limit' } });
      }
      rt.add<TextItem>({ type: 'text', text: 'Observed the refresh workflow and recorded the remaining integration work.', streaming: false });
      rt.add<TurnItem>({ type: 'turn', durationMs: 10, stopReason: error ? 'failed' : 'completed' });
      rt.endTurn(error);
    };
    return handle;
  };
  return provider as unknown as Provider;
}

function start() {
  const current = new App({ home, userHome: root, quiet: true, providers: [ctx => controlled('claude', ctx), ctx => controlled('codex', ctx)] });
  registerIntelligence(current);
  return current;
}

async function poll<T>(read: () => Promise<T>, ready: (item: T) => boolean, label: string) {
  const end = performance.now() + 9000;
  for (;;) {
    const result = await read();
    if (ready(result)) return result;
    if (performance.now() > end) throw new Error(`Timed out waiting for ${label}`);
    await wait(50);
  }
}

try {
  await Promise.all([mkdir(path.join(cwd, 'src'), { recursive: true }), mkdir(path.join(cwd, 'tests'), { recursive: true }), mkdir(home)]);
  for (const [file, content] of Object.entries(fixture)) await writeFile(path.join(cwd, file), content);
  await writeFile(path.join(home, 'state.json'), JSON.stringify({ projects: [], settings: { onboarded: true, prewarm: false }, sessions: [], accounts: [] }));
  git('init', '-qb', 'main');
  git('add', '.');
  git('commit', '-qm', 'Create the authentication demo fixture');
  app = start();
  const first = app;
  const earlier = (await first.call('session.create', { provider: 'claude', cwd, title: 'Earlier architecture session' })).session.id;
  assert.equal((await first.call('intelligence.policy', { sessionId: earlier, policy: { enabled: true, context: false } })).status, 'ready');
  assert((await first.call('session.send', { sessionId: earlier, text: 'Record existing client compatibility requirements.' })).ok);
  await poll(() => first.call('intelligence.search', { sessionId: earlier, search: { files: [target] } }),
    items => !!decisionId && items.some(item => item.id === decisionId && item.via === 'task'), 'graph traversal through the previous task');
  git('add', target);
  git('commit', '-qm', 'Normalize authentication service formatting');
  const sessionId = (await first.call('session.create', { provider: 'claude', cwd, title: 'Refresh integration' })).session.id;
  assert.equal((await first.call('codebase.build', { sessionId })).state, 'ready');
  await first.call('handover.configure', { sessionId, policy: { enabled: true, capture: true, graph: true } });
  await first.call('handover.editTask', { sessionId, edit: { action: 'start', objective, requirements: [constraint] } });
  assert((await first.call('session.send', { sessionId, text: objective })).ok);
  await poll(() => first.call('handover.overview', { sessionId }), current => !!current.checkpoint?.evidence.length, 'settled checkpoint');
  const source = first.runtime(sessionId);
  const startText = performance.now();
  const text = handoverText(source.items, { from: 'Claude Code', todos: source.todos, files: [target] });
  const textMs = performance.now() - startText;
  assert(!text.includes(name));
  const startSwitch = performance.now();
  assert((await first.call('session.switchAgent', { sessionId, provider: 'codex' })).ok);
  const switchMs = performance.now() - startSwitch;
  const prepared = await poll(() => first.call('handover.overview', { sessionId }), current => current.transfers.some(row => row.state === 'prepared'), 'prepared transfer');
  const transfer = prepared.transfers.find(row => row.state === 'prepared')!;
  const checkpointId = transfer.checkpointId;
  const previewStart = performance.now();
  const preview = await first.call('handover.preview', { sessionId, id: transfer.id });
  const previewMs = performance.now() - previewStart;
  assert.equal(preview?.checkpoint.id, checkpointId);
  const decision = preview.memory.find(item => item.id === decisionId);
  assert.equal(decision?.path, 'file_task');
  assert(preview.checkpoint.evidence.some(item => item.category === 'test' && item.outcome === 'succeeded'));
  assert(preview.checkpoint.evidence.some(item => item.category === 'test' && item.outcome === 'failed'));
  assert(preview.checkpoint.observedFiles.includes(target));
  assert(preview.task.requirements.some(item => item.text === constraint));
  assert(!prompts.some(row => row.provider === 'codex'));
  await first.dispose();
  app = start();
  const resumed = app;
  const recovered = await resumed.call('handover.overview', { sessionId });
  assert(recovered.transfers.some(row => row.id === transfer.id && row.checkpointId === checkpointId && row.state === 'prepared'));
  const deliveryStart = performance.now();
  assert((await resumed.call('session.send', { sessionId, text: continueTask, submitId: 'handover-demo-continue' })).ok);
  const delivered = await poll(() => resumed.call('handover.overview', { sessionId }), current => current.transfers.some(row => row.id === transfer.id && row.state === 'delivered'), 'provider receipt');
  const deliveryMs = performance.now() - deliveryStart;
  const receipt = delivered.transfers.find(row => row.id === transfer.id)?.manifest;
  assert(receipt?.memory.some(reference => reference.id === decisionId));
  assert(receipt);
  assert(prompts.find(row => row.provider === 'codex')?.text.includes(name));
  const snapshot = await resumed.call('session.snapshot', { sessionId });
  assert(snapshot.items.some(item => item.type === 'user' && item.text === continueTask));
  assert((await resumed.call('session.send', { sessionId, text: 'Review the remaining integration work.' })).ok);
  await poll(async () => prompts.filter(row => row.provider === 'codex'), rows => rows.length === 2, 'second provider prompt');
  assert.equal(prompts.filter(row => row.provider === 'codex' && row.text.includes(transfer.id)).length, 1);
  console.log('Controlled Claude Code and Codex replay with a simulated provider usage limit, real Git, local fixture tests and RelateDB.');
  console.log(JSON.stringify({ taskId: prepared.task?.id, checkpointId, handoverId: transfer.id,
    graphPath: ['Checkpoint', 'File', 'Task', 'Memory', 'Evidence'], decision, verification: preview.checkpoint.evidence,
    outstanding: preview.checkpoint.progress.filter(item => item.state === 'planned' || item.state === 'in_progress' || item.state === 'blocked'),
    compatibility: preview.compatibility, graphGeneration: preview.code?.generation,
    comparison: { textualBytes: Buffer.byteLength(text), textualMs: textMs, textualDecisionRecovered: false,
      structuredBytes: receipt.bytes, switchMs, previewMs, deliveryMs, structuredDecisionRecovered: true, acceptedDeliveries: 1 },
  }, null, 2));
} finally {
  try { await app?.dispose(); } finally { await rm(root, { recursive: true, force: true }); }
}
