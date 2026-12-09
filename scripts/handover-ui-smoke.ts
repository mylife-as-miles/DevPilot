import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, type Page } from 'playwright-core';
import type { NoticeItem, ProviderId, TextItem, ToolItem, TurnItem } from '../shared/protocol';
import { attachBridge } from '../server/bridge';
import { DemoProvider } from '../server/providers/demo';
import type { Provider, ProviderContext } from '../server/providers/types';
import { createStaticServer } from '../server/serve';

const profile = await mkdtemp(path.join(os.tmpdir(), 'devpilot-handover-ui-'));
const cwd = path.join(profile, 'checkout');
const source = path.join(cwd, 'checkout.ts');
const title = 'Checkout continuity';
const objective = 'Add checkout discounts and preserve compatibility';
const userHome = path.join(profile, 'home');
const prompt = 'Continue the checkout work in checkout.ts.';
const sent: { provider: ProviderId; text: string }[] = [];

process.env.SABLE_NO_GITHUB = '1';

function git(...args: string[]) {
  execFileSync('git', ['-C', cwd, '-c', 'user.name=DevPilot smoke', '-c', 'user.email=smoke@example.invalid', ...args], {
    stdio: 'ignore', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull },
  });
}

/** Only the provider transport is controlled. The browser uses DevPilot's real desktop bridge. */
function controlled(provider: 'claude' | 'codex') {
  return (context: ProviderContext): Provider => {
    const demo = new DemoProvider(context, { speed: 0 });
    Object.assign(demo, { id: provider, name: provider === 'claude' ? 'Claude Code' : 'Codex' });
    const open = demo.open.bind(demo);
    demo.open = async (rt, options) => {
      const handle = await open(rt, options);
      handle.send = async (item, sendOptions) => {
        sendOptions?.check?.();
        sent.push({ provider, text: item.text });
        rt.taken(item.id);
        sendOptions?.taken?.();
        rt.beginTurn('Controlled replay');
        if (provider === 'claude') {
          await writeFile(source, 'export function quote(amount: number) { return amount - 1; }\n');
          rt.add<ToolItem>({ type: 'tool', name: 'Edit', title: 'Edit checkout.ts', kind: 'edit', status: 'done', detail: { path: source }, input: {}, result: { text: '' }, endedAt: Date.now() });
          rt.add<ToolItem>({ type: 'tool', name: 'Bash', title: 'Run checkout test', kind: 'bash', status: 'done', detail: { command: 'pnpm test checkout.test.ts' }, input: {}, result: { exitCode: 0 }, endedAt: Date.now() });
          rt.setTodos([
            { content: 'Implement discount calculation', status: 'completed' },
            { content: 'Wire in mobile checkout', status: 'pending' },
          ]);
        }
        rt.add<TextItem>({ type: 'text', text: 'Controlled provider reply.', streaming: false });
        rt.add<TurnItem>({ type: 'turn', durationMs: 1, stopReason: 'completed' });
        rt.endTurn();
      };
      return handle;
    };
    return demo;
  };
}

async function start() {
  const server = createStaticServer(path.resolve(process.env.DEVPILOT_HANDOVER_ASSETS ?? 'dist'));
  const bridge = attachBridge(server, { home: profile, userHome, quiet: true, providers: [controlled('claude'), controlled('codex')] });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  return { app: bridge.app, url: `http://127.0.0.1:${address.port}`, close: async () => {
    try { await bridge.dispose(); }
    finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  } };
}

async function openPanel(page: Page, url: string) {
  await page.goto(url);
  await page.getByText(title, { exact: true }).first().click();
  await page.getByRole('combobox', { name: 'Message', exact: true }).waitFor();
  const panel = page.getByRole('region', { name: 'Intelligent handover' });
  const toggle = panel.getByRole('button', { name: 'Intelligent handover', exact: true });
  if (!await toggle.isVisible()) {
    const meter = page.getByRole('button', { name: /Open the Context tab/ });
    if (await meter.isVisible()) await meter.click();
    else await page.keyboard.press('Alt+6');
  }
  await toggle.waitFor();
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  return panel;
}

async function until<T>(read: () => Promise<T>, what: string): Promise<NonNullable<T>> {
  const deadline = Date.now() + 12_000;
  do {
    const value = await read();
    if (value) return value;
    await sleep(100);
  } while (Date.now() < deadline);
  throw new Error(`Timed out waiting for ${what}`);
}

let running: Awaited<ReturnType<typeof start>> | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let page: Page | undefined;
try {
  await mkdir(cwd);
  await mkdir(userHome);
  await writeFile(source, 'export function quote(amount: number) { return amount; }\n');
  await writeFile(path.join(cwd, 'checkout.test.ts'), 'import { quote } from "./checkout";\nexport function check() { return quote(2); }\n');
  git('init', '-b', 'main');
  git('add', '.');
  git('commit', '-m', 'Checkout fixture');
  await writeFile(path.join(profile, 'state.json'), JSON.stringify({ projects: [], settings: { onboarded: true, prewarm: false }, sessions: [], accounts: [] }));
  running = await start();
  const { session } = await running.app.call('session.create', { title, provider: 'claude', cwd });
  const sessionId = session.id;
  browser = await chromium.launch({ executablePath: process.env.DEVPILOT_CHROMIUM ?? '/usr/bin/chromium', headless: true });
  const errors: Error[] = [];
  const tab = async () => {
    const next = await browser!.newPage({ viewport: { width: 1450, height: 1250 }, colorScheme: 'dark' });
    next.on('pageerror', error => errors.push(error));
    next.setDefaultTimeout(12_000);
    return next;
  };
  page = await tab();
  let panel = await openPanel(page, running.url);
  await panel.getByRole('button', { name: 'Enable intelligent handover' }).click();
  await panel.getByText('Handover settings', { exact: true }).click();
  await panel.getByText('Usage-limit fallback', { exact: true }).click();
  const fallback = panel.getByRole('combobox', { name: 'First fallback', exact: true });
  const continueAfterLimit = panel.getByRole('checkbox', { name: 'Send the interrupted request automatically after switching' });
  assert(await continueAfterLimit.isDisabled());
  await fallback.selectOption('codex');
  await panel.getByRole('combobox', { name: 'Second fallback', exact: true }).selectOption('opencode');
  await panel.getByRole('combobox', { name: 'Automatic switches per task', exact: true }).selectOption('2');
  await continueAfterLimit.click();
  const limitPolicy = await until(async () => {
    const { policy } = await running!.app.call('handover.overview', { sessionId });
    return policy.continueAfterLimit ? policy : undefined;
  }, 'opt-in usage-limit settings');
  assert.deepEqual(limitPolicy.fallbackProviders, ['codex', 'opencode']);
  assert.equal(limitPolicy.maxAutomaticTransitions, 2);
  await panel.getByRole('checkbox', { name: 'Send the interrupted request automatically after switching', checked: true }).waitFor();
  await fallback.selectOption('');
  await until(async () => {
    const { policy } = await running!.app.call('handover.overview', { sessionId });
    return !policy.continueAfterLimit && !policy.fallbackProviders?.length;
  }, 'usage-limit fallback disabled');
  await panel.getByText('Handover settings', { exact: true }).click();
  await panel.getByRole('button', { name: 'Start task', exact: true }).click();
  const form = panel.getByRole('form', { name: 'New task' });
  await form.getByLabel('Task objective').fill(objective);
  await form.getByLabel('Acceptance criteria').fill('Keep the public checkout response fields stable.');
  await form.getByRole('button', { name: 'Save new task' }).click();
  await panel.getByText(objective, { exact: true }).waitFor();
  await panel.getByRole('button', { name: 'Add requirement' }).click();
  await panel.getByRole('textbox', { name: 'Requirement', exact: true }).fill('Retain compatibility with legacy clients.');
  await panel.getByRole('button', { name: 'Save requirement' }).click();
  await panel.getByText('Requirements · 2', { exact: true }).click();
  await panel.getByText('Retain compatibility with legacy clients.', { exact: true }).waitFor();

  assert((await running.app.call('session.send', { sessionId, text: 'Work on checkout.ts.' })).ok);
  const first = await until(async () => {
    const checkpoint = (await running!.app.call('handover.overview', { sessionId })).checkpoint;
    return checkpoint?.reason === 'turn' ? checkpoint : undefined;
  }, 'settled checkpoint');
  await panel.getByRole('region', { name: 'Latest checkpoint' }).getByText('Outstanding work · 1').click();
  await panel.getByText('Wire in mobile checkout', { exact: true }).waitFor();
  await panel.getByText('Verification evidence · 1').click();
  await panel.getByText('test succeeded · exit 0').waitFor();
  assert(first.observedFiles.includes('checkout.ts'));

  await running.app.call('session.switchAgent', { sessionId, provider: 'codex' });
  const prepared = await until(async () => (await running!.app.call('handover.overview', { sessionId })).transfers.find(transfer => transfer.to === 'codex' && transfer.state === 'prepared'), 'prepared switch');
  await page.getByRole('button', { name: 'Inspect handover', exact: true }).click();
  await panel.getByRole('region', { name: 'Continuation preview' }).getByText(objective, { exact: true }).waitFor();
  assert.deepEqual(sent.map(entry => entry.provider), ['claude']);

  await page.close();
  await running.close();
  running = await start();
  page = await tab();
  panel = await openPanel(page, running.url);
  await panel.getByRole('button', { name: 'Inspect transfer' }).click();
  const selection = panel.getByRole('region', { name: 'Selected handover' });
  await selection.getByRole('region', { name: 'Continuation preview' }).getByText(objective, { exact: true }).waitFor();
  assert.equal((await running.app.call('handover.overview', { sessionId })).transfers.find(transfer => transfer.id === prepared.id)?.checkpointId, prepared.checkpointId);

  assert((await running.app.call('session.send', { sessionId, text: prompt })).ok);
  const delivered = await until(async () => (await running!.app.call('handover.overview', { sessionId })).transfers.find(transfer => transfer.id === prepared.id && transfer.state === 'delivered'), 'provider receipt');
  const receipt = selection.getByRole('region', { name: 'Delivered context receipt' });
  await receipt.getByText(/bytes accepted by Codex/).waitFor();
  assert(delivered.manifest?.bytes);
  assert.equal(sent.filter(entry => entry.provider === 'codex').length, 1);
  assert(sent.some(entry => entry.provider === 'codex' && entry.text.includes(objective) && entry.text.includes(prompt)));
  const runtime = running.app.sessions.get(sessionId)!;
  const card = runtime.items.find(item => item.type === 'user' && item.text === prompt);
  assert(card, 'The timeline kept the original user prompt');
  const switchLine = runtime.items.find((item): item is NoticeItem => item.type === 'notice' && item.agentSwitch?.to === 'codex');
  assert.equal(switchLine?.agentSwitch?.handoverId, prepared.id);
  if (process.env.DEVPILOT_HANDOVER_SCREENSHOT) await panel.screenshot({ path: process.env.DEVPILOT_HANDOVER_SCREENSHOT, animations: 'disabled' });

  const followup = 'List the remaining work.';
  assert((await running.app.call('session.send', { sessionId, text: followup })).ok);
  const next = await until(async () => sent.find(entry => entry.provider === 'codex' && entry.text.includes(followup)), 'next personal message');
  assert(!next.text.includes(objective), 'The accepted handover must not be delivered a second time');

  await running.app.call('session.switchAgent', { sessionId, provider: 'claude' });
  const reverse = await until(async () => (await running!.app.call('handover.overview', { sessionId })).transfers.find(transfer => transfer.to === 'claude' && transfer.state === 'prepared'), 'reverse switch');
  await panel.getByRole('button', { name: 'Inspect transfer' }).click();
  await selection.getByRole('button', { name: 'Cancel handover', exact: true }).click();
  await page.getByRole('dialog', { name: 'Cancel intelligent handover?' }).getByRole('button', { name: 'Cancel handover', exact: true }).click();
  await selection.getByText(/Cancelled · switch/).waitFor();
  assert.equal((await running.app.call('handover.overview', { sessionId })).transfers.find(transfer => transfer.id === reverse.id)?.state, 'cancelled');
  assert.equal(sent.length, 3);
  assert.deepEqual(errors, []);
  console.log('Chromium verified task editing, evidence, switch preview, restart, accepted delivery receipt, timeline privacy and cancellation through the production bridge. Providers were controlled.');
} finally {
  try { await browser?.close(); }
  finally { try { await running?.close(); } finally { await rm(profile, { recursive: true, force: true }); } }
}
