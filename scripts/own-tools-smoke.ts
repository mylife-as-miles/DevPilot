/**
 * Devpilot's own tools (propose_check, show_proof, propose_brief) with a real agent.
 *
 *   pnpm exec tsx scripts/own-tools-smoke.ts codex          # free: does this Codex take them (a thread, no turn)
 *   pnpm exec tsx scripts/own-tools-smoke.ts claude         # free: does Claude Code list them (a process, no turn)
 *   pnpm exec tsx scripts/own-tools-smoke.ts codex --turn   # one real turn; add --model <id> to choose
 *
 * `--turn` costs quota: ask the owner first. It is one turn and never a second: what the project's
 * checks would send back is not sent. The project and Devpilot's data are throwaway folders; the
 * agent's own sign-in is used as it is, and never read here.
 */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { App } from '../server/app';
import { ClaudeProvider } from '../server/providers/claude';
import { CodexProvider } from '../server/providers/codex';
import { CodexRpc } from '../server/providers/codex-rpc';
import { OWN_TOOLS } from '../server/providers/own-tools';
import { registerServices } from '../server/services';
import type { PermissionRequest, ToolItem } from '../shared/protocol';

const [who, ...rest] = process.argv.slice(2);
if (who !== 'claude' && who !== 'codex') {
  console.log('Usage: tsx scripts/own-tools-smoke.ts claude|codex [--turn] [--model <id>]');
  process.exit(2);
}
const turn = rest.includes('--turn');
const model = rest.includes('--model') ? rest[rest.indexOf('--model') + 1] : undefined;
const TURN_MS = 6 * 60_000;

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'devpilot-smoke-')));
const home = path.join(root, 'data');
const cwd = path.join(root, 'project');
mkdirSync(home);
mkdirSync(path.join(cwd, 'src'), { recursive: true });
mkdirSync(path.join(cwd, '.devpilot'));
const put = (rel: string, text: string) => writeFileSync(path.join(cwd, rel), text);
put('src/total.mjs', '/** The total in cents. */\nexport function total(prices) {\n  const sum = prices.reduce((a, b) => a + b, 0);\n  return Math.floor(sum * 100);\n}\n');
put('total.test.mjs', "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { total } from './src/total.mjs';\n\ntest('rounds to the nearest cent', () => {\n  assert.equal(total([0.29]), 29);\n  assert.equal(total([1.15]), 115);\n});\n");
// Its own check, which a sensible fix passes: the look after the turn is part of the test.
put('.devpilot/checks.json', `${JSON.stringify({ version: 1, checks: [{ id: 'no-trunc', kind: 'ban', say: 'Round cents, never cut them.', pattern: 'Math\\.trunc\\(', files: ['src/**/*.mjs'], bad: 'Math.trunc(x)' }] }, null, 2)}\n`);

const PROMPT = `Four small things, in this order, nothing else:
1. src/total.mjs cuts the cents instead of rounding them. Fix that line.
2. Run \`node --test\`, then show me proof of that run with show_proof.
3. Propose a check for this project with propose_check: no Math.floor in src.
4. Write a brief for this task with propose_brief, and do not start on it: let total() take a currency with other than two digits.
Reply in one sentence.`;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const app = new App({ home, userHome: homedir(), quiet: true, providers: [(ctx) => (who === 'claude' ? new ClaudeProvider(ctx) : new CodexProvider(ctx))] });
registerServices(app, { userHome: homedir() });

async function free() {
  const provider = app.provider(who as 'claude' | 'codex');
  if (provider instanceof CodexProvider) {
    const rpc = await CodexRpc.start({ log: () => {}, clientVersion: '0.0.0', experimental: true });
    try {
      const dynamicTools = provider.dynamicTools({ id: 'smoke', options: { browserTab: false } });
      const r = await rpc.request<{ thread?: { id?: string } }>('thread/start', { cwd, ephemeral: true, dynamicTools }, 60_000);
      console.log(r.thread?.id ? 'Codex took them:' : 'No thread:', (dynamicTools ?? []).map((t) => (t.type === 'namespace' ? `${t.name}{${t.tools.map((f) => f.name).join(', ')}}` : t.name)).join(', '));
      return !!r.thread?.id;
    } finally {
      await rpc.close();
    }
  }
  const { query } = await import('@anthropic-ai/claude-agent-sdk');
  const made = await app.call('session.create', { provider: 'claude', cwd, mode: 'default' });
  const input = (async function* () { await wait(60_000); })();
  const q = query({ prompt: input as never, options: { ...(provider as ClaudeProvider).agentOptions(app.runtime(made.session.id).meta, {}), persistSession: false } as never });
  await q.initializationResult();
  let tools: string[] = [];
  // Its servers connect after it is up.
  for (let n = 0; n < 40 && !tools.length; n++) {
    if (n) await wait(250);
    tools = ((await q.mcpServerStatus()) as { tools?: { name: string }[] }[]).flatMap((s) => (s.tools ?? []).map((t) => t.name));
  }
  const missing = OWN_TOOLS.filter((t) => !tools.some((n) => n === t.name || n.endsWith(`__${t.name}`)));
  console.log(missing.length ? `Claude Code lacks: ${missing.map((t) => t.name).join(', ')}` : `Claude Code has them: ${OWN_TOOLS.map((t) => t.name).join(', ')}`);
  q.close?.();
  return !missing.length;
}

async function real() {
  if (!(await app.provider(who as 'claude' | 'codex').info()).auth.loggedIn) throw new Error(`Not signed in. Sign in with \`${who === 'claude' ? 'claude auth login' : 'codex login'}\` first.`);
  // No second request of any kind: no title by a small model, no agent started ahead of time.
  await app.call('app.setSettings', { patch: { chatTitles: false, prewarm: false, conciseReplies: true } as never });
  const made = await app.call('session.create', { provider: who as 'claude' | 'codex', cwd, mode: who === 'claude' ? 'acceptEdits' : 'default', effort: 'low', options: { browserTab: false, remoteControl: false }, title: 'Smoke', ...(model ? { model } : {}) });
  const rt = app.runtime(made.session.id);
  // The project's own test is the one command it may run; whatever else it asks for is declined.
  app.subscribe((e) => {
    if (e.type !== 'permission.added') return;
    const r: PermissionRequest = e.request;
    const command = r.detail.command ?? '';
    const ours = r.kind === 'edit' || r.kind === 'write' || /(^|["'\s])node --test\b[\w\s./"'-]*$/.test(command);
    const pick = r.options.find((o) => (ours ? o.tone === 'allow' : o.tone === 'deny')) ?? r.options.at(ours ? 0 : -1)!;
    console.log(`  asked: ${r.title}${command ? ` (${command})` : ''} -> ${pick.label}`);
    void app.call('permission.respond', { sessionId: rt.id, requestId: r.id, optionId: pick.id });
  });
  const at = Date.now();
  await app.call('session.send', { sessionId: rt.id, text: PROMPT });
  while (!rt.items.some((i) => i.type === 'turn') && Date.now() - at < TURN_MS) await wait(100);
  if (rt.turnActive) await app.call('session.interrupt', { sessionId: rt.id });
  // The checks look at what it wrote; what they would send back would be a second turn.
  while (rt.meta.checking && !rt.turnActive && Date.now() - at < TURN_MS + 60_000) await wait(50);
  if (rt.turnActive) await app.call('session.interrupt', { sessionId: rt.id });

  const steps = rt.items.filter((i): i is ToolItem => i.type === 'tool');
  const last = (name: string) => steps.filter((s) => s.name === name || s.name.endsWith(`__${name}`));
  const say = (ok: unknown, what: string) => (console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`), !!ok);
  console.log(`\n${steps.length} steps in ${Math.round((Date.now() - at) / 1000)} s on ${rt.meta.model || 'its default model'}`);
  for (const s of steps) console.log(`  ${s.status.padEnd(9)} ${s.name}: ${s.title.slice(0, 100)}${s.status === 'error' ? `\n    ${(s.result?.text ?? '').slice(0, 300)}` : ''}`);
  const proof = last('show_proof').find((s) => s.proof)?.proof;
  const check = last('propose_check').find((s) => s.proposal)?.proposal;
  const brief = last('propose_brief').find((s) => s.brief)?.brief;
  const results = [
    say(readFileSync(path.join(cwd, 'src/total.mjs'), 'utf8').includes('Math.round('), 'the line is fixed'),
    say(proof?.claims.some((c) => c.evidence.some((e) => e.kind === 'command')), `proof with a recorded command: ${JSON.stringify(proof?.claims ?? null).slice(0, 400)}`),
    say(check, `a proposed check: ${JSON.stringify(check?.check ?? null)} trial ${JSON.stringify(check?.trial ?? null)}`),
    say(brief, `a brief: ${JSON.stringify(brief?.brief ?? null)}`),
    say(!rt.items.some((i) => i.type === 'user' && i.until), 'the project check found nothing to send back'),
  ];
  const end = rt.items.find((i) => i.type === 'turn');
  if (end?.type === 'turn') console.log(`tokens: ${end.inputTokens ?? '?'} in, ${end.outputTokens ?? '?'} out${end.error ? `; the turn failed: ${end.error.slice(0, 300)}` : ''}`);
  for (const i of rt.items) if (i.type === 'notice') console.log(`notice (${i.variant}): ${i.text}${i.detail ? `: ${i.detail.slice(0, 300)}` : ''}`);
  console.log(`reply: ${rt.items.findLast((i) => i.type === 'text')?.text ?? ''}`);
  return results.every(Boolean);
}

let ok = false;
try {
  ok = await (turn ? real() : free());
} catch (err) {
  console.error((err as Error).message);
} finally {
  await app.dispose();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(ok ? 0 : 1);
