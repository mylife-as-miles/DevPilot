import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser } from 'playwright-core';
import { attachBridge } from '../server/bridge';
import { createStaticServer } from '../server/serve';
import { DemoProvider } from '../server/providers/demo';
import type { ToolItem, TurnItem } from '../shared/protocol';

const temp = await mkdtemp(path.join(os.tmpdir(), 'devpilot-failures-ui-'));
const cwd = path.join(temp, 'checkout');
const profile = path.join(temp, 'profile');
const title = 'Checkout regression';
process.env.SABLE_NO_GITHUB = '1';
let browser: Browser | undefined;
let server: ReturnType<typeof createStaticServer> | undefined;
let wire: ReturnType<typeof attachBridge> | undefined;

function git(...args: string[]) {
  execFileSync('git', ['-C', cwd, '-c', `core.hooksPath=${os.devNull}`, '-c', 'user.name=DevPilot Test', '-c', 'user.email=test@example.invalid', ...args],
    { stdio: 'ignore', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull } });
}

try {
  await mkdir(cwd); await mkdir(profile);
  await writeFile(path.join(cwd, 'checkout.ts'), 'export const quote = (value: number) => value - 1;\n');
  await writeFile(path.join(cwd, 'checkout.test.ts'), `import test from 'node:test';
import assert from 'node:assert/strict';
import { quote } from './checkout.ts';
test('checkout preserves the total for legacy clients', () => assert.equal(quote(5), 5));
`);
  await writeFile(path.join(profile, 'state.json'), JSON.stringify({ projects: [], sessions: [], accounts: [], settings: { onboarded: true, prewarm: false } }));
  git('init', '-qb', 'main'); git('add', '.'); git('commit', '-qm', 'Checkout fixture');
  const run = spawnSync(process.execPath, ['--experimental-strip-types', '--test', 'checkout.test.ts'], { cwd, encoding: 'utf8', timeout: 8000 });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /checkout preserves the total for legacy clients/);
  server = createStaticServer(path.resolve(process.env.DEVPILOT_FAILURE_ASSETS ?? 'dist'));
  wire = attachBridge(server, { home: profile, quiet: true, userHome: temp, providers: [context => {
    const provider = new DemoProvider(context, { speed: 0 });
    const open = provider.open.bind(provider);
    provider.open = async (rt, options) => {
      const handle = await open(rt, options);
      handle.send = async (item, send) => {
        send?.check?.();
        rt.taken(item.id);
        send?.taken?.();
        rt.beginTurn();
        rt.add<ToolItem>({ type: 'tool', kind: 'bash', name: 'Bash', title: 'Run checkout check', status: 'error',
          detail: { command: 'node --experimental-strip-types --test checkout.test.ts', cwd },
          result: { exitCode: 1, isError: true, text: run.stdout }, endedAt: Date.now() });
        rt.add<TurnItem>({ type: 'turn', durationMs: 1, stopReason: 'completed' });
        rt.endTurn();
      };
      return handle;
    };
    return provider;
  }] });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); assert(address && typeof address !== 'string');
  const sessionId = (await wire.app.call('session.create', { cwd, provider: 'demo', title })).session.id;
  browser = await chromium.launch({ executablePath: process.env.DEVPILOT_CHROMIUM ?? '/usr/bin/chromium', headless: true });
  const page = await browser.newPage({ viewport: { width: 1360, height: 1100 }, deviceScaleFactor: 1.5 });
  page.setDefaultTimeout(20000);
  await page.goto(`http://127.0.0.1:${address.port}`);
  await page.getByText(title, { exact: true }).first().click();
  await page.getByRole('combobox', { name: 'Message', exact: true }).waitFor();
  const panel = page.getByRole('region', { name: 'Engineering experience' });
  const section = panel.getByRole('button', { name: 'Engineering experience', exact: true });
  if (!await section.isVisible()) {
    const meter = page.getByRole('button', { name: /Open the Context tab/ });
    if (await meter.isVisible()) await meter.click(); else await page.keyboard.press('Alt+6');
  }
  await section.click();
  await panel.getByRole('button', { name: 'Enable failure learning' }).click();
  await panel.getByText('No failure episodes captured yet.').waitFor();
  assert((await wire.app.call('session.send', { sessionId, text: 'Check checkout compatibility.' })).ok);
  const episode = panel.getByRole('button', { name: /checkout preserves the total/ });
  const failureEvidence = panel.getByText(/failed · exit 1/);
  await episode.click();
  await failureEvidence.waitFor();
  await page.waitForTimeout(350); // Wait out the update notification from the initial capture.
  await episode.click();
  assert(await failureEvidence.isVisible());
  await panel.getByRole('button', { name: 'Correct diagnosis' }).click();
  await panel.getByRole('textbox', { name: 'Corrected hypothesis' }).fill('The discount path may be applying rounding too early.');
  await panel.getByRole('button', { name: 'Save correction' }).click();
  await panel.getByText(/Diagnosis under review/).waitFor();
  if (process.env.DEVPILOT_FAILURE_SCREENSHOT) await panel.screenshot({ path: process.env.DEVPILOT_FAILURE_SCREENSHOT, animations: 'disabled' });
  if (process.env.DEVPILOT_FAILURE_WINDOW_SCREENSHOT) await page.screenshot({ path: process.env.DEVPILOT_FAILURE_WINDOW_SCREENSHOT, animations: 'disabled' });

  const search = panel.getByRole('button', { name: 'Search experience' });
  const fileFilter = panel.getByRole('textbox', { name: 'Filter by project file' });
  const diagnostic = panel.getByRole('searchbox', { name: 'Search failure diagnostics' });
  const pathError = panel.getByRole('alert').filter({ hasText: 'Use eligible project-relative failure paths.' });
  await fileFilter.fill('../outside.ts');
  await search.click();
  await pathError.waitFor();
  await wire.app.call('failures.configure', { sessionId, policy: { advisories: false } });
  await page.waitForTimeout(400); // The unrelated overview read must have had time to refresh.
  assert(await pathError.isVisible());

  await fileFilter.clear();
  await diagnostic.fill('checkout');
  await search.click();
  await pathError.waitFor({ state: 'hidden' });
  await episode.waitFor();
  const other = (await wire.app.call('session.create', { cwd, provider: 'demo', title: 'Clear from a second session' })).session.id;
  assert((await wire.app.call('failures.clear', { sessionId: other, confirm: true })).ok);
  await panel.getByText('No matching episodes.').waitFor();
  await episode.waitFor({ state: 'hidden' });
  await panel.getByText('This episode is unavailable in the current workspace.').waitFor();

  await diagnostic.clear();
  await search.click();
  await panel.getByText('No failure episodes captured yet.').waitFor();
  assert((await wire.app.call('session.send', { sessionId, text: 'Check checkout compatibility again.' })).ok);
  await episode.click();
  await failureEvidence.waitFor();
  await panel.getByRole('button', { name: 'Delete episode' }).click();
  await panel.getByRole('button', { name: 'Confirm deletion' }).click();
  await panel.getByText('No failure episodes captured yet.').waitFor();
  console.log('Chromium verified failure capture, reselection, persistent search errors, cross-session clearing, correction and deletion.');
} finally {
  await browser?.close();
  await wire?.dispose();
  if (server) { server.closeAllConnections(); await new Promise<void>(resolve => server!.close(() => resolve())); }
  await rm(temp, { recursive: true, force: true });
}
