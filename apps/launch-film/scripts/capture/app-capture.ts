/**
 * capture-app: the app's footage for the launch film (design/SHOTS.md, the `app-*` rows).
 *
 *   flock /tmp/claude-0/s/651551482268/scratchpad/heavy.lock node_modules/.bin/tsx apps/launch-film/scripts/capture/app-capture.ts <group>
 *
 * Groups (each starts its own server and browser on a fresh throwaway profile, a few minutes each):
 *   main      app-home, app-type, app-send, app-turn, app-done, app-models, app-rail
 * More groups are in app-montage.ts. Writes stills and frame folders named app-... into public/footage, and app.manifest.json.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright-core';
import { freshProfile, H, openBrowser, outline, record, Recorder, regions, REPO, SCRATCH, sheet, sleep, startApp, still, union, W, type Profile, type Running } from './rig';

export const SCALE = 2;

// ───────────────────────────── sample projects ─────────────────────────────

function git(cwd: string, ...args: string[]) {
  execFileSync('git', ['-C', cwd, ...args], { stdio: 'ignore' });
}

/**
 * The Demo agent's own sample project (server/providers/demo-codebase.ts: relay-api, the sources its scripts read and
 * edit), written to disk and committed, so paths, files, git and diffs agree with what the turns show.
 */
export async function sampleProjects(p: Profile) {
  const C = await import(path.join(REPO, 'server/providers/demo-codebase.ts'));
  const api = path.join(p.work, 'relay-api');
  for (const [rel, text] of Object.entries(C.SOURCES as Record<string, string>)) {
    mkdirSync(path.dirname(path.join(api, rel)), { recursive: true });
    writeFileSync(path.join(api, rel), text);
  }
  for (const rel of C.FILES as string[]) {
    const abs = path.join(api, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    try {
      writeFileSync(abs, (C.SOURCES as Record<string, string>)[rel] ?? `// ${rel}\n`, { flag: 'wx' });
    } catch {
      /* written above */
    }
  }
  writeFileSync(path.join(api, '.gitignore'), 'node_modules\n');
  git(api, 'init', '-q', '-b', 'main');
  git(api, 'add', '.');
  git(api, 'commit', '-q', '-m', 'Relay API: sessions, auth and routes');
  // A second folder of the same project: the web client.
  const web = path.join(p.work, 'relay-web');
  for (const [rel, text] of Object.entries({
    'package.json': '{\n  "name": "relay-web",\n  "private": true,\n  "scripts": { "dev": "vite", "build": "vite build", "test": "vitest run" }\n}\n',
    'index.html': '<!doctype html>\n<title>Relay</title>\n<div id="root"></div>\n<script type="module" src="/src/main.ts"></script>\n',
    'src/main.ts': "import { mount } from './app';\nmount(document.getElementById('root')!);\n",
    'src/app.ts': "export function mount(el: HTMLElement) {\n  el.textContent = 'Relay';\n}\n",
  })) {
    mkdirSync(path.dirname(path.join(web, rel)), { recursive: true });
    writeFileSync(path.join(web, rel), text);
  }
  git(web, 'init', '-q', '-b', 'main');
  git(web, 'add', '.');
  git(web, 'commit', '-q', '-m', 'Relay web client');
  const docs = path.join(p.work, 'handbook');
  mkdirSync(docs, { recursive: true });
  writeFileSync(path.join(docs, 'README.md'), '# Relay handbook\n\nHow the team runs Relay.\n');
  return { api, web, docs };
}

export async function waitIdle(app: Running['app'], sessionId: string, ms = 120_000) {
  const end = Date.now() + ms;
  await sleep(300);
  while (Date.now() < end) {
    const snap = await app.call('session.snapshot', { sessionId, peek: true });
    if (snap.session.status === "idle" || snap.session.status === "error") return snap;
    await sleep(250);
  }
  throw new Error(`session ${sessionId} did not come to rest`);
}

/** A chat made and answered through the bridge (instant Demo pace), for the sidebar and history. */
export async function seedChat(app: Running['app'], o: { provider: 'claude' | 'codex'; cwd: string; title: string; text: string; mode?: string }) {
  const snap = await app.call('session.create', { provider: o.provider, cwd: o.cwd, title: o.title, mode: o.mode ?? 'bypassPermissions' });
  const id = snap.session.id as string;
  await app.call('session.send', { sessionId: id, text: o.text });
  await waitIdle(app, id);
  return id;
}

/** The sidebar of someone who has used Devpilot for a while: a project of two folders and a few chats. */
export async function seedSidebar(app: Running, dirs: { api: string; web: string; docs: string }) {
  app.setSpeed(0);
  for (const d of [dirs.api, dirs.web, dirs.docs]) await app.app.call('project.add', { path: d });
  await app.app.call('group.create', { name: 'Relay', paths: [dirs.api, dirs.web] });
  await seedChat(app.app, { provider: 'codex', cwd: dirs.web, title: 'Login error dashboard', text: 'Build a dashboard of login errors by route' });
  await seedChat(app.app, { provider: 'claude', cwd: dirs.docs, title: 'Webhook retry docs', text: 'Search the docs for how webhook retries work' });
  await seedChat(app.app, { provider: 'codex', cwd: dirs.api, title: 'p95 latency by route', text: 'Chart p95 latency by route for the last week' });
  await seedChat(app.app, { provider: 'claude', cwd: dirs.api, title: 'Session store migration', text: 'Plan the session store migration', mode: 'plan' });
  app.setSpeed(1);
}

// ───────────────────────────── page helpers ─────────────────────────────

export const evalJs = (page: Page, js: string) => page.evaluate(`(async () => { ${js} })()`);

export async function setHome(page: Page, cwd: string, provider: 'claude' | 'codex' = 'claude') {
  await evalJs(page, `sable.store.getState().setUi({ homeCwd: ${JSON.stringify(cwd)}, homeProvider: '${provider}', homeChat: false, activeSessionId: null });`);
}

export async function look(page: Page, name: string, css = 'body', depth = 12) {
  const dir = path.join(SCRATCH, 'look');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${name}.txt`), await outline(page, css, depth));
  await page.screenshot({ path: path.join(dir, `${name}.png`), scale: 'css' });
}

// ───────────────────────────── main: the film's app section ─────────────────────────────

const PROMPT = 'Refactor session expiry so it is enforced in one place and tested';

async function main() {
  const p = freshProfile('main');
  const dirs = await sampleProjects(p);
  const app = await startApp(p, { port: 5283, speed: 1 });
  try {
    await seedSidebar(app, dirs);
    const s = await openBrowser(app.url, { scale: SCALE });
    const { page } = s;
    await setHome(page, dirs.api);
    await sleep(2500);
    await look(page, 'home');

    // app-home: the field, the composer, the sidebar.
    const home = await regions(page, {
      composer: '.home .cmp-shell',
      sidebar: 'aside.app-side',
      send: '.home .cmp-send',
      mark: '.home-col .home-mark, .home-col svg',
    });
    await still(page, 'app-home');
    await record({ name: 'app-home', kind: 'still', w: W, h: H, scale: SCALE, about: 'Home: the dither field, the composer on relay-api, the sidebar with a project of two folders and a few chats (Demo agent as Claude Code and Codex).', regions: home });

    // app-type → app-send → app-turn: one recording, cut by time.
    const rec = new Recorder(page);
    await rec.start();
    await sleep(400);
    const field = page.locator('.home [role=combobox][aria-label=Message]').first();
    await field.click();
    const typeFrom = Date.now();
    await page.keyboard.type(PROMPT, { delay: 42 });
    await sleep(500);
    const typeTo = Date.now();
    const composerTyped = await regions(page, { composer: '.home .cmp-shell', send: '.home .cmp-send' });
    const sendFrom = Date.now() - 300;
    await page.keyboard.press('Enter');
    await sleep(3200);
    const sendTo = Date.now();
    await sleep(9000);
    const turnRegions = await regions(page, { timeline: '.tl-scroll, .timeline', live: '.tail, .work-line' });
    await sleep(6000);
    await rec.stop();
    const nType = rec.cut('app-type', { from: typeFrom - 200, to: typeTo, maxS: 4 });
    const nSend = rec.cut('app-send', { from: sendFrom, to: sendTo, maxS: 4 });
    const nTurn = rec.cut('app-turn', { from: sendTo, maxS: 8 });
    await record({ name: 'app-type', kind: 'seq', w: W, h: H, scale: SCALE, fps: 30, frames: nType, about: `Typing "${PROMPT}" into the composer on home.`, regions: { composer: composerTyped.composer } });
    await record({ name: 'app-send', kind: 'seq', w: W, h: H, scale: SCALE, fps: 30, frames: nSend, about: 'The send: the signal leaves the key and home hands over to the chat.', regions: composerTyped });
    await record({ name: 'app-turn', kind: 'seq', w: W, h: H, scale: SCALE, fps: 30, frames: nTurn, about: 'A live turn of the Demo agent (as Claude Code) refactoring session expiry: the live line, checkpoints folding.', regions: turnRegions });
    await look(page, 'turn');

    const id = (await evalJs(page, 'return sable.store.getState().ui.activeSessionId;')) as string;
    await waitIdle(app.app, id, 180_000);
    await sleep(2500);
    await look(page, 'done');
    await still(page, 'app-done');
    console.log('errors', s.errors.slice(0, 8));
    await s.browser.close();
  } finally {
    await app.close();
  }
}

const groups: Record<string, () => Promise<void>> = { main };
const which = process.argv.slice(2);
for (const g of which.length ? which : ['main']) {
  const t = Date.now();
  console.log(`[${g}]`);
  await groups[g]();
  console.log(`[${g}] ${((Date.now() - t) / 1000).toFixed(0)} s`);
}
for (const n of ['app-home', 'app-type', 'app-send', 'app-turn', 'app-done']) sheet(n);
void union;
process.exit(0);
