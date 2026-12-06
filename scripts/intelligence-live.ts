import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { App } from '../server/app';
import { ClaudeProvider } from '../server/providers/claude';
import { CodexProvider } from '../server/providers/codex';
import { registerIntelligence } from '../server/services/intelligence';

const bundledClaude = path.resolve('dist-resources', 'claude', process.platform === 'win32' ? 'claude.exe' : 'claude');
if (!process.env.SABLE_CLAUDE_BIN && existsSync(bundledClaude)) process.env.SABLE_CLAUDE_BIN = bundledClaude;

function authStatus(program: string, args: string[]) {
  return spawnSync(program, args, { encoding: 'utf8', timeout: 12_000, stdio: ['ignore', 'pipe', 'pipe'] });
}

const claudeStatus = authStatus(process.env.SABLE_CLAUDE_BIN ?? 'claude', ['auth', 'status', '--json']);
const codexStatus = authStatus('codex', ['login', 'status']);
let claudeReady = false;
try {
  claudeReady = claudeStatus.status === 0 && JSON.parse(claudeStatus.stdout).loggedIn === true;
} catch {
  /* CLI unavailable, signed out, or the status command failed. */
}
const codexReady = codexStatus.status === 0 && /^\s*logged in\b/im.test(`${codexStatus.stdout}\n${codexStatus.stderr}`);
if (!claudeReady || !codexReady) {
  if (!claudeReady) console.error('Live verification requires a signed-in Claude Code CLI.');
  if (!codexReady) console.error('Live verification requires a signed-in Codex CLI.');
  process.exitCode = 2;
} else {
  await run();
}

async function run() {
  process.env.SABLE_NO_GITHUB = '1';
  const root = await mkdtemp(path.join(os.tmpdir(), 'devpilot-live-memory-'));
  const home = path.join(root, 'profile');
  const cwd = path.join(root, 'checkout');
  const fields = 'Keep total and currency in the checkout response for older clients.';
  const discount = 'Round checkout discounts before subtracting them from the subtotal.';
  let app: App | undefined;

  function open() {
    const current = new App({
      home, quiet: true,
      providers: [context => new ClaudeProvider(context), context => new CodexProvider(context)],
    });
    registerIntelligence(current);
    return current;
  }

  async function restart() {
    if (app) await app.dispose();
    app = open();
    return app;
  }

  async function session(current: App, provider: 'claude' | 'codex', title: string) {
    return (await current.call('session.create', { provider, cwd, title, mode: 'default' })).session.id;
  }

  async function send(current: App, sessionId: string, provider: 'Claude Code' | 'Codex', text: string) {
    const result = await current.call('session.send', { sessionId, text });
    assert(result.ok, `${provider} refused the fixture input.`);
    const runtime = current.runtime(sessionId);
    for (let i = 0; i < 480; i++) {
      if (runtime.meta.status === 'error') {
        const detail = runtime.meta.lastError ?? '';
        if (/access token|sign in|unauthenticated|refresh token/i.test(detail)) {
          throw new Error(`${provider} could not use its current sign-in.`);
        }
        throw new Error(`${provider} returned an error before completing the fixture turn.`);
      }
      if (!runtime.turnActive && runtime.items.some(item => item.type === 'turn')) return runtime;
      await setTimeout(250);
    }
    throw new Error(`${provider} did not finish the fixture turn within 120 seconds.`);
  }

  try {
    await mkdir(home);
    await mkdir(cwd);
    await writeFile(path.join(home, 'state.json'), JSON.stringify({
      projects: [], settings: { onboarded: true, prewarm: false }, sessions: [], accounts: [],
    }));
    await copyFile(new URL('./intelligence-fixture/checkout.ts', import.meta.url), path.join(cwd, 'checkout.ts'));
    let current = await restart();
    const claude = await session(current, 'claude', 'Live memory writer');
    const enabled = await current.call('intelligence.policy', { sessionId: claude, policy: { enabled: true, capture: false } });
    assert.equal(enabled.status, 'ready', enabled.error);
    await send(current, claude, 'Claude Code', [
      'Use remember_project_memory to save a project-wide technical constraint.',
      'Use title "Preserve checkout fields", include checkout.ts in relatedFiles, and save this exact content.',
      fields,
      'Leave the fixture file unchanged and return the memory ID.',
    ].join('\n'));
    const first = (await current.call('intelligence.search', { sessionId: claude, search: { files: ['checkout.ts'] } }))
      .find(memory => memory.provider === 'claude' && memory.content.includes(fields));
    assert(first, 'Claude Code did not persist the expected checkout constraint.');
    console.log('Claude Code saved the checkout constraint.');

    current = await restart();
    const codex = await session(current, 'codex', 'Live Codex transfer');
    const codexRun = await send(current, codex, 'Codex', [
      'Use search_project_memory for checkout.ts and state the existing response contract and why it matters.',
      'Then use remember_project_memory to save a second project-wide technical constraint.',
      'Use title "Round checkout discounts", include checkout.ts in relatedFiles, and save this exact content.',
      discount,
      'Leave the fixture file unchanged and report the two constraints.',
    ].join('\n'));
    assert(codexRun.items.some(item => item.type === 'tool' && item.name === 'search_project_memory' && item.status === 'done'),
      'Codex did not complete a native memory search.');
    const delivered = (await current.call('intelligence.status', { sessionId: codex })).delivery;
    assert(delivered?.ids.includes(first.id), 'Codex did not receive the Claude Code memory in automatic context.');
    const codexReply = codexRun.items.filter(item => item.type === 'text').map(item => item.text).join('\n');
    assert(/\btotal\b/i.test(codexReply) && /\bcurrency\b/i.test(codexReply) &&
      /\b(?:(?:older|existing|legacy) clients?|backwards? compatib\w*)\b/i.test(codexReply),
      'Codex did not report both checkout fields and the compatibility reason.');
    const second = (await current.call('intelligence.search', { sessionId: codex, search: { files: ['checkout.ts'] } }))
      .find(memory => memory.provider === 'codex' && memory.content.includes(discount));
    assert(second, 'Codex did not persist the expected discount rule.');
    console.log('Codex retrieved the Claude Code constraint and saved the discount rule in a fresh session after restart.');

    current = await restart();
    const reader = await session(current, 'claude', 'Live Claude reverse transfer');
    const claudeRun = await send(current, reader, 'Claude Code', [
      'Use search_project_memory to find how discounts are rounded in checkout.ts.',
      'Report the rule and the contributing provider. Leave the fixture file unchanged.',
    ].join('\n'));
    assert(claudeRun.items.some(item => item.type === 'tool' && item.name === 'mcp__sable__search_project_memory' && item.status === 'done'),
      'Claude Code did not complete a native memory search.');
    const reverse = (await current.call('intelligence.status', { sessionId: reader })).delivery;
    assert(reverse?.ids.includes(second.id), 'Claude Code did not receive the Codex memory in automatic context.');
    const evidence = await current.call('intelligence.detail', { sessionId: reader, id: second.id });
    assert(evidence?.evidence.some(item => item.sessionId === codex && item.provider === 'codex'));
    const claudeReply = claudeRun.items.filter(item => item.type === 'text').map(item => item.text).join('\n');
    assert(/\bround\w*\b/i.test(claudeReply) && /\bdiscounts?\b/i.test(claudeReply) && /\bcodex\b/i.test(claudeReply),
      'Claude Code did not report the discount rule and credit Codex.');
    console.log('Claude Code retrieved the Codex rule and its original provider/session evidence after restart.');
  } finally {
    try { await app?.dispose(); } finally { await rm(root, { recursive: true, force: true }); }
  }
}
