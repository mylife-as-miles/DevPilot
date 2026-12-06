import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { chromium, type Page } from 'playwright-core';
import { WebSocket } from 'ws';
import type { RpcMethods, RpcName, ServerFrame } from '../shared/protocol';
import { projectScope } from '../server/intelligence/scope';

const profile = await mkdtemp(path.join(os.tmpdir(), 'devpilot-memory-ui-'));
process.env.SABLE_HOME = profile;
process.env.SABLE_DEMO = '1';
process.env.SABLE_DEMO_SPEED = '0.1';
process.env.SABLE_NO_GITHUB = '1';
const cwd = path.join(profile, 'Checkout fixture');
const badCwd = path.join(profile, 'Unavailable memory fixture');
await mkdir(cwd);
await mkdir(badCwd);
await writeFile(path.join(cwd, 'checkout.ts'), 'export const total = 100\n');
await writeFile(path.join(profile, 'state.json'), JSON.stringify({
  projects: [], settings: { onboarded: true, prewarm: false }, sessions: [], accounts: [],
}));
const { startServer } = await import('../server/serve');
const assets = path.resolve('dist');

async function start() {
  const server = await startServer({ root: assets, port: 0 });
  const wire = new WebSocket(`ws://127.0.0.1:${server.port}/__sable`);
  const pending = new Map<number, (frame: Extract<ServerFrame, { id: number }>) => void>();
  let next = 0;
  wire.on('message', raw => {
    const frame = JSON.parse(raw.toString()) as ServerFrame;
    if ('id' in frame) pending.get(frame.id)?.(frame);
  });
  try {
    await once(wire, 'open');
  } catch (error) {
    await server.close();
    throw error;
  }
  function call<M extends RpcName>(method: M, params: RpcMethods[M]['params']): Promise<RpcMethods[M]['result']> {
    const id = ++next;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`${method} timed out`)); }, 15_000);
      pending.set(id, frame => {
        clearTimeout(timer);
        pending.delete(id);
        if (frame.ok) resolve(frame.result as RpcMethods[M]['result']);
        else reject(new Error(frame.error));
      });
      wire.send(JSON.stringify({ id, method, params }));
    });
  }
  return {
    url: server.url,
    call,
    close: async () => {
      if (wire.readyState === WebSocket.OPEN) {
        const closed = once(wire, 'close');
        wire.close();
        await closed;
      }
      await server.close();
    },
  };
}

async function openMemory(page: Page, title: string) {
  await page.getByText(title, { exact: true }).first().click();
  await page.getByText(title, { exact: true }).last().waitFor();
  await page.keyboard.press('Alt+6');
  const panel = page.getByRole('region', { name: 'Project memory' });
  await panel.waitFor();
  return panel;
}

let app: Awaited<ReturnType<typeof start>> | undefined;
let browser;
try {
  app = await start();
  const { session } = await app.call('session.create', { provider: 'demo', cwd, title: 'Record the checkout contract' });
  browser = await chromium.launch({ executablePath: process.env.DEVPILOT_CHROMIUM ?? '/usr/bin/chromium', headless: true });
  let page = await browser.newPage({ viewport: { width: 1450, height: 1000 }, colorScheme: 'dark' });
  await page.goto(app.url);
  let panel = await openMemory(page, session.title);
  await panel.getByRole('button', { name: 'Enable project memory' }).click();
  await panel.getByText('This project has no saved memories.').waitFor();
  await panel.getByRole('button', { name: 'Settings', exact: true }).click();
  await panel.getByLabel('Save structured turn observations').click();
  await panel.getByRole('checkbox', { name: 'Save structured turn observations', checked: false }).waitFor();
  await panel.getByLabel('Maximum memories').selectOption('4');
  await panel.getByLabel('Maximum memories').locator('option:checked').filter({ hasText: /^4$/ }).waitFor({ state: 'attached' });
  await panel.getByRole('button', { name: 'Settings', exact: true }).click();
  await panel.getByRole('button', { name: 'Add memory' }).click();
  const form = panel.getByRole('form', { name: 'Add memory' });
  await form.getByLabel('Title').fill('Checkout response contract');
  await form.getByLabel('Memory', { exact: true }).fill('Older clients require total and currency.');
  await form.getByLabel('Files, separated by commas').fill('checkout.ts');
  await form.getByRole('button', { name: 'Save memory' }).click();
  await panel.getByRole('heading', { name: 'Evidence' }).waitFor();
  assert.equal((await app.call('intelligence.status', { sessionId: session.id })).total, 1);

  await page.close();
  await app.close();
  app = await start();
  const { session: fresh } = await app.call('session.create', { provider: 'demo', cwd, title: 'Plan the next checkout change' });
  const restored = await app.call('intelligence.status', { sessionId: fresh.id });
  assert.equal(restored.status, 'ready');
  assert.equal(restored.total, 1);
  assert.equal(restored.policy.enabled, true);
  assert.equal(restored.policy.capture, false);
  assert.equal(restored.policy.maxMemories, 4);

  page = await browser.newPage({ viewport: { width: 1450, height: 1000 }, colorScheme: 'dark' });
  await page.goto(app.url);
  panel = await openMemory(page, fresh.title);
  await panel.getByRole('button', { name: /Checkout response contract/ }).waitFor();
  const prompt = 'Describe the currency contract in checkout.ts as a markdown showcase.';
  assert.equal((await app.call('session.send', { sessionId: fresh.id, text: prompt })).ok, true);
  const delivery = panel.getByRole('button', { name: /Project memory · 1 relevant memor/ });
  await delivery.waitFor();
  assert.equal((await app.call('intelligence.status', { sessionId: fresh.id })).delivery?.ids.length, 1);
  await panel.getByRole('button', { name: /Checkout response contract/ }).click();
  await panel.getByRole('heading', { name: 'Evidence' }).waitFor();
  if (process.env.DEVPILOT_MEMORY_SCREENSHOT) {
    await panel.screenshot({ path: process.env.DEVPILOT_MEMORY_SCREENSHOT, animations: 'disabled', scale: 'device' });
  }
  await delivery.click();
  await panel.getByRole('button', { name: /Checkout response contract/ }).waitFor();
  await panel.getByRole('button', { name: 'Show all memories' }).click();
  await panel.getByRole('searchbox').fill('currency');
  await panel.getByRole('combobox', { name: 'Memory category' }).selectOption('technical_constraint');
  await panel.getByRole('combobox', { name: 'Contributing agent' }).selectOption('user');
  await panel.getByRole('button', { name: /Checkout response contract/ }).waitFor();
  await panel.getByRole('button', { name: 'Archive', exact: true }).click();
  await panel.getByText('No matching memories.').waitFor();
  await panel.getByLabel('Include archived and superseded').check();
  await panel.getByRole('button', { name: /Checkout response contract/ }).waitFor();
  await panel.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('dialog', { name: 'Delete this memory?' }).getByRole('button', { name: 'Delete memory' }).click();
  await panel.getByText(/0 saved · RelateDB/).waitFor();
  await panel.getByRole('button', { name: 'Settings', exact: true }).click();
  await panel.getByRole('button', { name: 'Disable', exact: true }).click();
  await panel.getByRole('button', { name: 'Enable project memory' }).waitFor();
  assert.equal((await app.call('intelligence.status', { sessionId: fresh.id })).policy.enabled, false);

  const { session: bad } = await app.call('session.create', { provider: 'demo', cwd: badCwd, title: 'Recover project storage' });
  const scope = await projectScope(bad);
  assert(scope);
  const store = path.join(profile, 'intelligence', 'projects', scope.id, 'knowledge');
  const marker = 'intentionally invalid store in an isolated smoke profile';
  await mkdir(path.dirname(store), { recursive: true });
  await writeFile(store, marker, { flag: 'wx' });
  panel = await openMemory(page, bad.title);
  await panel.getByRole('button', { name: 'Enable project memory' }).click();
  await panel.getByText('The project memory store could not be opened.').waitFor();
  assert.equal((await app.call('intelligence.status', { sessionId: bad.id })).status, 'unavailable');
  assert.equal(await readFile(store, 'utf8'), marker);
  await unlink(store);
  await panel.getByRole('button', { name: 'Retry', exact: true }).click();
  await panel.getByText('This project has no saved memories.').waitFor();
  console.log('Standalone and Chromium verified activation, restart persistence, independent-session context and evidence, text/category/contributor filters, archive, confirmed deletion, disablement, and unavailable-store recovery.');
} finally {
  await browser?.close();
  await app?.close();
  await rm(profile, { recursive: true, force: true });
}
