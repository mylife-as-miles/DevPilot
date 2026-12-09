/**
 * capture-app's shared helpers: the sample projects, seeded chats, page helpers. See app-capture.ts.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright-core';
import { outline, REPO, SCRATCH, sleep, type Profile, type Running } from './rig';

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

/** Waits until the chat's turn check (a tool item with `check`) has ended. */
export async function waitCheck(app: Running['app'], sessionId: string, ms = 60_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const snap = await app.call('session.snapshot', { sessionId, peek: true });
    const checks = snap.items.filter((i: any) => i.type === 'tool' && i.check);
    if (checks.length && checks.every((c: any) => c.status !== 'running' && c.status !== 'pending')) return;
    await sleep(300);
  }
  throw new Error('the check did not end');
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
  await seedChat(app.app, { provider: 'claude', cwd: dirs.docs, title: 'Webhook retry docs', text: 'Search the docs for how webhook retries work' });
  await seedChat(app.app, { provider: 'codex', cwd: dirs.web, title: 'Auth error dashboard', text: 'Build a dashboard of auth errors per route' });
  await seedChat(app.app, { provider: 'codex', cwd: dirs.api, title: 'p95 latency by route', text: 'Chart p95 latency by route for the last week' });
  await seedChat(app.app, { provider: 'claude', cwd: dirs.api, title: 'Auth flow write-up', text: 'Document the auth flow as a markdown showcase' });
  app.setSpeed(1);
}

/** Answers every permission the chat asks with its plain allow, through the bridge (the card shows, then leaves). */
export function allowAll(app: Running['app'], sessionId: string) {
  let on = true;
  void (async () => {
    while (on) {
      try {
        const snap = await app.call('session.snapshot', { sessionId, peek: true });
        for (const req of snap.permissions ?? []) {
          await sleep(600);
          const opt = req.options.find((o: { tone: string }) => o.tone === 'always') ?? req.options.find((o: { tone: string }) => o.tone === 'allow') ?? req.options[0];
          await app.call('permission.respond', { sessionId, requestId: req.id, optionId: opt.id });
        }
      } catch {
        /* the chat is going */
      }
      await sleep(200);
    }
  })();
  return () => {
    on = false;
  };
}

// ───────────────────────────── page helpers ─────────────────────────────

export const evalJs = (page: Page, js: string) => page.evaluate(`(async () => { ${js} })()`);

export async function setHome(page: Page, cwd: string, provider: 'claude' | 'codex' = 'claude', mode?: string) {
  await evalJs(page, `const s = sable.store.getState(); s.setUi({ homeCwd: ${JSON.stringify(cwd)}, homeProvider: '${provider}', homeChat: false, activeSessionId: null${mode ? `, homeMode: { ...s.ui.homeMode, ${provider}: '${mode}' }` : ''} });`);
}

/** The chat on screen. */
export const activeId = async (page: Page) => (await evalJs(page, 'return sable.store.getState().ui.activeSessionId;')) as string;

export async function look(page: Page, name: string, css = 'body', depth = 12) {
  const dir = path.join(SCRATCH, 'look');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${name}.txt`), await outline(page, css, depth));
  await page.screenshot({ path: path.join(dir, `${name}.png`), scale: 'css' });
}


/** A chat made and sent through the bridge, not waited for. */
export async function startChat(app: Running['app'], o: { provider: 'claude' | 'codex'; cwd: string; title?: string; text: string; mode?: string }) {
  const snap = await app.call('session.create', { provider: o.provider, cwd: o.cwd, ...(o.title ? { title: o.title } : {}), mode: o.mode ?? 'bypassPermissions' });
  const id = snap.session.id as string;
  await app.call('session.send', { sessionId: id, text: o.text });
  return id;
}

/** Waits until `fn` (page JS returning a truthy value) holds, or `ms` passes. */
export async function until(page: Page, js: string, ms = 15_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await page.evaluate(`(() => { try { return !!(${js}); } catch { return false; } })()`)) return true;
    await sleep(150);
  }
  console.warn(`  until: gave up on ${js}`);
  return false;
}

/** Opens a chat in the window and waits for its conversation. */
export async function openChat(page: Page, id: string) {
  await evalJs(page, `sable.actions.openSession(${JSON.stringify(id)});`);
  await until(page, `document.querySelector('.session .tl-content .tg')`);
  await sleep(900);
}
