/**
 * capture-relate: the film's RelateDB footage (design/SHOTS.md, the `relate-*` rows).
 *
 *   pnpm exec tsx apps/launch-film/scripts/capture/relate-capture.ts [--only relate-memory,relate-enable] [--keep]
 *
 * The real bridge (server/bridge.ts) on a throwaway profile, the real built UI in headless Chromium at 1440x900 and
 * device scale 2, and two controlled agents as in scripts/handover-ui-smoke.ts: the Demo provider dressed as Claude
 * Code and Codex, whose turns are scripted here (no model is asked) but whose tool calls go through the app's own
 * project-knowledge dispatcher, so every memory, decision, failure episode, attempt and checkpoint is a real RelateDB
 * write, and every test run is a real `node --test` in the sample project. Delivery of memories to the other agent,
 * the codebase graph, handover packages and failure capture are the app's own work.
 *
 * Everything lives under SCRATCH (profile, HOME, agent config folders, the sample project, the UI build); nothing
 * personal can show. Browser work runs under the shared heavy lock, a group at a time.
 */
import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, type Browser, type BrowserContext, type CDPSession, type Locator, type Page } from 'playwright-core';
import {
  BASE, CHECKOUT_DISCOUNT, CHECKOUT_STABLE, DISCOUNT_BUGGY, DISCOUNT_FIXED, DISCOUNT_TEST, PROJECT, ROUTES_DISCOUNT, V1_DISCOUNT, V1_TEST,
} from './relate-fixture';

// ─────────────────────────────── where things are ───────────────────────────────

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILM = path.resolve(HERE, '../..');
const REPO = path.resolve(FILM, '../..');
const FOOTAGE = path.join(FILM, 'public/footage');
// Outside the git tree. Another container: point both at its own scratch folder.
const SCRATCH = process.env.RELATE_SCRATCH ?? '/tmp/claude-0/s/651551482268/scratchpad/capture-relate';
const LOCK = process.env.RELATE_LOCK ?? path.join(path.dirname(SCRATCH), 'heavy.lock');
const DIST = path.join(SCRATCH, 'dist');
const RUN = path.join(SCRATCH, 'run');
const HOME = path.join(RUN, 'home');
const PROFILE = path.join(RUN, 'profile');
const CWD = path.join(HOME, 'projects', PROJECT);
const CHROME = [process.env.RELATE_CHROME ?? '', '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', '/usr/bin/google-chrome'].find((p) => p && existsSync(p));

const W = 1440;
const H = 900;
const SCALE = Number(process.env.RELATE_SCALE ?? 2);
const FPS = 30;
/** The side panel's width: the Context tab reads at this width without wrapping every line. */
const RAIL_W = 540;
/** Where the pointer rests between acts: the sidebar's empty lower part (no row, no tooltip). */
const REST: [number, number] = [120, 760];

const args = process.argv.slice(2);
const onlyArg = args.find((a) => a.startsWith('--only'));
const ONLY = onlyArg ? new Set((onlyArg.includes('=') ? onlyArg.split('=')[1] : args[args.indexOf(onlyArg) + 1]).split(',')) : undefined;
const want = (name: string) => !ONLY || ONLY.has(name);
const KEEP = args.includes('--keep');

// The server reads these at import time: set before anything of the app is loaded.
rmSync(RUN, { recursive: true, force: true });
for (const dir of [HOME, PROFILE, path.join(RUN, 'claude'), path.join(RUN, 'codex'), path.join(RUN, 'tmp')]) mkdirSync(dir, { recursive: true });
Object.assign(process.env, {
  HOME, USERPROFILE: HOME, SABLE_HOME: PROFILE, CLAUDE_CONFIG_DIR: path.join(RUN, 'claude'), CODEX_HOME: path.join(RUN, 'codex'),
  TMPDIR: path.join(RUN, 'tmp'), SABLE_NO_GITHUB: '1', TZ: 'America/Los_Angeles',
});
delete process.env.SABLE_CLAUDE_BIN;
delete process.env.SABLE_WEB;

const { attachBridge } = await import('../../../../server/bridge');
const { createStaticServer } = await import('../../../../server/serve');
const { DemoProvider } = await import('../../../../server/providers/demo');
const { Script } = await import('../../../../server/providers/demo-script');
const { projectMemoryToolTitle } = await import('../../../../shared/project-memory-tools');
type App = ReturnType<typeof attachBridge>['app'];
type Provider = import('../../../../server/providers/types').Provider;
type ProviderContext = import('../../../../server/providers/types').ProviderContext;
type SessionRuntime = import('../../../../server/core/runtime').SessionRuntime;
type ScriptT = InstanceType<typeof Script>;
type UserItem = import('../../../../shared/protocol').UserItem;
type KnowledgeName = import('../../../../server/providers/knowledge-tool').KnowledgeName;

const log = (...a: unknown[]) => console.log(`[relate ${new Date().toISOString().slice(11, 19)}]`, ...a);

// ─────────────────────────────── the heavy lock ───────────────────────────────

/** Holds the shared heavy lock while `fn` runs: a `flock` child that says when it has the lock and keeps it until its stdin closes. */
async function locked<T>(what: string, fn: () => Promise<T>): Promise<T> {
  const t0 = Date.now();
  const child = spawn('flock', ['-x', LOCK, 'sh', '-c', 'echo held; cat >/dev/null'], { stdio: ['pipe', 'pipe', 'inherit'] });
  await new Promise<void>((resolve, reject) => {
    child.stdout!.on('data', (d) => String(d).includes('held') && resolve());
    child.on('exit', (code) => reject(new Error(`flock exited ${code}`)));
  });
  log(`lock: ${what} (waited ${Math.round((Date.now() - t0) / 1000)} s)`);
  try {
    return await fn();
  } finally {
    child.stdin!.end();
    await once(child, 'exit').catch(() => {});
    log(`unlock: ${what} after ${Math.round((Date.now() - t0) / 1000)} s`);
  }
}

// ─────────────────────────────── the sample project ───────────────────────────────

function git(...a: string[]) {
  return execFileSync('git', ['-C', CWD, '-c', 'core.hooksPath=/dev/null', ...a], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'Demo', GIT_AUTHOR_EMAIL: 'demo@example.invalid',
      GIT_COMMITTER_NAME: 'Demo', GIT_COMMITTER_EMAIL: 'demo@example.invalid' },
  }).trim();
}

function writeProject(files: Record<string, string>) {
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(CWD, rel)), { recursive: true });
    writeFileSync(path.join(CWD, rel), text);
  }
}
const readProject = (rel: string) => (existsSync(path.join(CWD, rel)) ? readFileSync(path.join(CWD, rel), 'utf8') : '');

/** Runs a command in the project for real; the controlled agent shows exactly its output and exit code. */
function runReal(argv: string[]): Promise<{ code: number; text: string }> {
  return new Promise((resolve, reject) => execFile(argv[0], argv.slice(1), { cwd: CWD, timeout: 20_000, maxBuffer: 400_000 }, (error, out, err) => {
    if (error && typeof error.code !== 'number') reject(error);
    else resolve({ code: typeof error?.code === 'number' ? error.code : 0, text: (out + err).trimEnd() });
  }));
}

// ─────────────────────────────── the controlled agents ───────────────────────────────

/** Pace of the scripted turns: quick while setting up, real time while a sequence records. */
const pace = { speed: 0.12 };
const PRICING = { input: 3, output: 15, cacheRead: 0.3, pace: 1 };
const ALLOW_ALL = { has: () => true } as unknown as Set<string>;

type Turn = (t: { s: ScriptT; rt: SessionRuntime; item: UserItem; ctx: ProviderContext; agent: 'claude' | 'codex' }) => Promise<void>;
/** The next turn of each session, by session id: the rig queues a script before it sends the message. */
const turns = new Map<string, Turn[]>();
const finished = new Map<string, number>();
const queueTurn = (sessionId: string, turn: Turn) => turns.set(sessionId, [...(turns.get(sessionId) ?? []), turn]);

function controlled(agent: 'claude' | 'codex') {
  return (ctx: ProviderContext): Provider => {
    const demo = new DemoProvider(ctx, { speed: 0 });
    const name = agent === 'claude' ? 'Claude Code' : 'Codex';
    Object.assign(demo, { id: agent, name });
    const info = demo.info.bind(demo);
    demo.info = async () => ({ ...(await info()), id: agent, name });
    const open = demo.open.bind(demo);
    demo.open = async (rt, options) => {
      const handle = await open(rt, options);
      handle.send = async (item, opts) => {
        opts?.check?.();
        rt.taken(item.id);
        opts?.taken?.();
        rt.beginTurn('Thinking');
        const ctrl = new AbortController();
        const s = new Script({ rt, signal: ctrl.signal, speed: pace.speed, pricing: PRICING, allowed: ALLOW_ALL, thinking: true });
        const turn = turns.get(rt.id)?.shift();
        try {
          if (!turn) throw new Error(`No scripted turn for ${rt.meta.title}`);
          s.step();
          await turn({ s, rt, item, ctx, agent });
          s.finish();
        } catch (error) {
          log('turn failed', (error as Error).message);
          s.finish({ error: (error as Error).message });
        }
        rt.endTurn();
        finished.set(rt.id, (finished.get(rt.id) ?? 0) + 1);
      };
      return handle;
    };
    return demo;
  };
}

/** A project-knowledge tool call as the agent makes it: a step in the conversation, dispatched by the app. */
async function knowledge<T = unknown>(t: Parameters<Turn>[0], name: KnowledgeName, input: Record<string, unknown>): Promise<T> {
  const { s, rt, ctx, agent } = t;
  const tool = agent === 'claude' ? `mcp__sable__${name}` : name;
  const id = await s.tool({ name: tool, kind: 'mcp', title: projectMemoryToolTitle(tool, agent) ?? name, input });
  s.activity(projectMemoryToolTitle(tool, agent) ?? name);
  s.start(id);
  const result = await ctx.knowledge!(rt, name, input, id);
  await s.pause(260, 420);
  s.complete(id, { text: result.text, isError: !result.ok || undefined }, result.ok ? 'done' : 'error');
  if (!result.ok) throw new Error(`${name}: ${result.text}`);
  return JSON.parse(result.text) as T;
}

/** A real test run in the project, shown as the agent's Bash step with its real output and exit code. */
async function test(t: Parameters<Turn>[0], files: string[], description: string) {
  const argv = ['node', '--experimental-strip-types', '--test', ...files];
  const outcome = await runReal(argv);
  const lines = outcome.text.split('\n').slice(-60).map((line) => [line, 8] as [string, number]);
  await t.s.bash(argv.join(' '), { description, lines, exitCode: outcome.code, startDelay: 300 });
  const step = t.rt.items.findLast((i) => i.type === 'tool' && i.kind === 'bash');
  return { code: outcome.code, id: step!.id };
}

async function edit(t: Parameters<Turn>[0], rel: string, after: string, description?: string) {
  const before = readProject(rel);
  writeProject({ [rel]: after });
  if (before) await t.s.edit(rel, before, after, { description });
  else await t.s.write(rel, after, { description });
}

// ─────────────────────────────── the server ───────────────────────────────

async function startServer() {
  const server = createStaticServer(DIST);
  const bridge = attachBridge(server, { home: PROFILE, userHome: HOME, quiet: true, providers: [controlled('claude'), controlled('codex')] });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('no address');
  return {
    app: bridge.app as App,
    url: `http://127.0.0.1:${address.port}/`,
    async close() {
      try { await bridge.dispose(); } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    },
  };
}

async function until<T>(read: () => Promise<T> | T, what: string, ms = 20_000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  do {
    const v = await read();
    if (v) return v as NonNullable<T>;
    await sleep(80);
  } while (Date.now() < end);
  throw new Error(`timed out waiting for ${what}`);
}

// ─────────────────────────────── the browser ───────────────────────────────

interface Region { [id: string]: [number, number, number, number] }
interface Footage {
  name: string; kind: 'still' | 'seq'; w: number; h: number; scale: number; fps?: number; frames?: number;
  about: string; regions?: Region; file?: string;
}
const manifest: Footage[] = [];
const MANIFEST = path.join(FOOTAGE, 'relate.manifest.json');

async function launch() {
  if (!CHROME) throw new Error('no Chromium found');
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    // The emulated scale alone gives screenshots at 2x but screencast frames in CSS pixels; forcing it too gives both.
    args: ['--hide-scrollbars', '--force-color-profile=srgb', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', `--force-device-scale-factor=${SCALE}`],
  });
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE, colorScheme: 'dark', locale: 'en-US', timezoneId: 'America/Los_Angeles' });
  await context.addInitScript((w) => {
    try { localStorage.setItem('sable.rail.w', String(w)); } catch { /* first paint */ }
  }, RAIL_W);
  // tsx keeps function names with a `__name` helper; page functions that name a closure need it in the page too.
  await context.addInitScript('window.__name = (f) => f;');
  return { browser, context };
}

async function openApp(context: BrowserContext, url: string) {
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.on('pageerror', (e) => log('pageerror', e.message));
  page.on('console', (m) => m.type() === 'error' && log('console', m.text().slice(0, 200)));
  await page.goto(url);
  await page.locator('.app-side').getByText(TITLES.a, { exact: true }).first().waitFor();
  await page.waitForTimeout(2500);
  return page;
}

async function openChat(page: Page, title: string) {
  await page.locator('.app-side').getByText(title, { exact: true }).first().click();
  await page.getByRole('combobox', { name: 'Message', exact: true }).waitFor();
  await page.waitForTimeout(700);
}

/** The side panel on Context (Alt+6 opens it there when it is closed or on another tab). */
async function openContext(page: Page) {
  if (!(await page.getByRole('region', { name: 'Project memory' }).isVisible().catch(() => false))) {
    await page.keyboard.press('Alt+6');
  }
  await page.getByRole('region', { name: 'Project memory' }).waitFor();
  await page.waitForTimeout(600);
}

async function expand(page: Page, region: string) {
  const section = page.getByRole('region', { name: region, exact: true });
  const toggle = section.getByRole('button', { name: region, exact: true });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  return section;
}
async function collapse(page: Page, region: string) {
  const toggle = page.getByRole('region', { name: region, exact: true }).getByRole('button', { name: region, exact: true });
  if ((await toggle.getAttribute('aria-expanded')) === 'true') await toggle.click();
}

/** Puts the panel's scroll so `target` stands at `top` px below the panel's top edge (or as near as the scroll allows). */
async function scrollRail(page: Page, target: Locator, top = 8, smooth = false) {
  const to = await target.evaluate((el, top) => {
    const scroller = el.closest('.rail-scroll') as HTMLElement | null;
    if (!scroller) return null;
    return scroller.scrollTop + el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - top;
  }, top);
  if (to !== null) await glideRail(page, target, to, smooth);
}

/** Scrolls the panel so `last` ends `margin` px above the panel's lower edge, unless that would put `first` above its top. */
async function fitRail(page: Page, first: Locator, last: Locator, smooth = false, margin = 12) {
  const lastHandle = await last.elementHandle();
  const to = await first.evaluate((a, [b, margin]) => {
    const scroller = a.closest('.rail-scroll') as HTMLElement | null;
    if (!scroller || !b) return null;
    const box = scroller.getBoundingClientRect();
    const delta = (b as Element).getBoundingClientRect().bottom - (box.bottom - (margin as number));
    const room = a.getBoundingClientRect().top - box.top - 4;
    return scroller.scrollTop + Math.min(delta, room);
  }, [lastHandle, margin] as const);
  if (to !== null) await glideRail(page, first, to, smooth);
}

/** Sets the panel's scroll, at once or in a 520 ms ease (for sequences: a jump reads as a cut). */
async function glideRail(page: Page, inside: Locator, to: number, smooth: boolean) {
  await inside.evaluate((el, [to, smooth]) => {
    const s = el.closest('.rail-scroll') as HTMLElement;
    const goal = Math.max(0, Math.min(to as number, s.scrollHeight - s.clientHeight));
    const from = s.scrollTop;
    if (!smooth || Math.abs(goal - from) < 2) { s.scrollTop = goal; return; }
    return new Promise<void>((done) => {
      const t0 = performance.now();
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / 520);
        const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        s.scrollTop = from + (goal - from) * e;
        if (k < 1) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
    });
  }, [to, smooth] as const);
  await page.waitForTimeout(250);
}

/** Moves the pointer out of the way: no hover state, no tooltip. */
async function rest(page: Page) {
  await page.mouse.move(REST[0], REST[1]);
  await page.waitForTimeout(350);
}

/** A rectangle in CSS px of the view, clipped to the view (a scene zooms to it). */
async function box(target: Locator | Page, selector?: string): Promise<[number, number, number, number]> {
  const l = selector ? (target as Page).locator(selector).first() : (target as Locator);
  const r = await l.evaluate((el) => {
    const b = el.getBoundingClientRect();
    return [b.left, b.top, b.right, b.bottom];
  });
  const x0 = Math.max(0, r[0]);
  const y0 = Math.max(0, r[1]);
  const x1 = Math.min(W, r[2]);
  const y1 = Math.min(H, r[3]);
  return [Math.round(x0), Math.round(y0), Math.round(Math.max(0, x1 - x0)), Math.round(Math.max(0, y1 - y0))];
}

/** The smallest rectangle holding both. */
function union(a: [number, number, number, number], b: [number, number, number, number]): [number, number, number, number] {
  const x = Math.min(a[0], b[0]);
  const y = Math.min(a[1], b[1]);
  return [x, y, Math.max(a[0] + a[2], b[0] + b[2]) - x, Math.max(a[1] + a[3], b[1] + b[3]) - y];
}

/** The rail's visible part: the side panel column. */
const railBox = (page: Page) => box(page, '.app-rail');
/** The conversation's stage beside it. */
const chatBox = (page: Page) => box(page, '.stage');

/** Hides any model chip whose words could name a Claude model (Demo models only here, so this only guards). */
async function guardModels(page: Page) {
  const named = await page.evaluate(() => /\b(Opus|Sonnet|Haiku|Fable)\b/.test(document.body.innerText));
  if (named) throw new Error('a Claude model name is on screen');
}

async function still(page: Page, name: string, about: string, regions: Region) {
  await guardModels(page);
  const file = path.join(FOOTAGE, `${name}.png`);
  await page.screenshot({ path: file, animations: 'allow', scale: 'device' });
  manifest.push({ name, kind: 'still', w: W, h: H, scale: SCALE, about, regions: inView(name, regions) });
  writeManifest();
  log(`still ${name}`);
}

/**
 * Records every frame Chromium paints (CDP screencast, with its timestamps) while `act` runs, then resamples to 30 fps
 * by time into `<name>/f00001.jpg …`: a frame shows the last painted picture at or before its time.
 */
async function sequence(page: Page, name: string, about: string, act: () => Promise<void>, opts: { lead?: number; tail?: number; max?: number } = {}) {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  const frames: { t: number; data: string }[] = [];
  cdp.on('Page.screencastFrame', (f) => {
    frames.push({ t: f.metadata.timestamp ?? Date.now() / 1000, data: f.data });
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: W * SCALE, maxHeight: H * SCALE, everyNthFrame: 1 });
  // A first frame of the page as it stands: the screencast sends one when it starts, and a tiny scroll-free nudge forces one.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const start = Date.now() / 1000;
  await page.waitForTimeout(opts.lead ?? 400);
  await act();
  await page.waitForTimeout(opts.tail ?? 600);
  const end = Date.now() / 1000;
  await cdp.send('Page.stopScreencast').catch(() => {});
  await cdp.detach().catch(() => {});
  if (!frames.length) throw new Error(`${name}: no frames`);
  frames.sort((a, b) => a.t - b.t);
  const t0 = Math.min(start, frames[0].t);
  const length = Math.min(opts.max ?? 8, end - t0);
  if (end - t0 > (opts.max ?? 8) + 0.05) log(`WARNING ${name}: the act ran ${(end - t0).toFixed(2)} s, cut to ${length} s`);
  const count = Math.max(1, Math.round(length * FPS));
  const dir = path.join(FOOTAGE, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  let k = 0;
  for (let i = 0; i < count; i++) {
    const t = t0 + i / FPS;
    while (k + 1 < frames.length && frames[k + 1].t <= t) k++;
    writeFileSync(path.join(dir, `f${String(i + 1).padStart(5, '0')}.jpg`), Buffer.from(frames[k].data, 'base64'));
  }
  const painted = frames.filter((f) => f.t >= t0 && f.t <= t0 + length).length;
  log(`seq ${name}: ${count} frames over ${length.toFixed(2)} s from ${painted} painted (${(painted / length).toFixed(1)} fps painted)`);
  return { count, painted, length };
}

function addSeq(name: string, about: string, count: number, regions: Region) {
  manifest.push({ name, kind: 'seq', w: W, h: H, scale: SCALE, fps: FPS, frames: count, about, regions: inView(name, regions) });
  writeManifest();
}

/** Only regions a scene can zoom to: one clipped to nothing (scrolled out of the view) is left out and logged. */
function inView(name: string, regions: Region): Region {
  const out: Region = {};
  for (const [id, r] of Object.entries(regions)) {
    if (r[2] > 0 && r[3] > 0) out[id] = r;
    else log(`${name}: region ${id} is out of view, left out`);
  }
  return out;
}

function writeManifest() {
  mkdirSync(FOOTAGE, { recursive: true });
  // A partial run (--only) keeps the other shots' entries.
  let old: Footage[] = [];
  try { old = JSON.parse(readFileSync(MANIFEST, 'utf8')); } catch { /* first run */ }
  const ours = new Set(manifest.map((m) => m.name));
  const order = SHOTS;
  const all = [...old.filter((m) => !ours.has(m.name)), ...manifest].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  writeFileSync(MANIFEST, JSON.stringify(all, null, 2) + '\n');
}

const SHOTS = [
  'relate-context', 'relate-enable', 'relate-memory-save', 'relate-memory', 'relate-memory-search', 'relate-delivered',
  'relate-codebase', 'relate-codebase-build', 'relate-codebase-explore', 'relate-codebase-impact',
  'relate-handover', 'relate-handover-preview', 'relate-handover-continue', 'relate-failures', 'relate-failures-search',
];

/** Opens a browser for one group of shots, under the lock, and closes it after. */
async function group(what: string, url: string, fn: (page: Page) => Promise<void>) {
  await locked(what, async () => {
    const { browser, context } = await launch();
    try {
      const page = await openApp(context, url);
      await fn(page);
    } finally {
      await browser.close();
    }
  });
}

// ─────────────────────────────── the story ───────────────────────────────

// Titles as the website's project-memory path names them (apps/landing, #project-memory) and the graph scenes draw them.
const DECISION = {
  title: 'Keep total and currency for older clients',
  decision: 'The checkout response keeps total and currency at the top level for the mobile app before 4.0.',
  rationale: 'Older clients cannot update in lockstep.',
  affectedFiles: ['src/checkout.ts', 'src/legacy/v1.ts'],
  scope: 'project',
};
const CENTS = {
  kind: 'project_convention',
  title: 'Money stays in whole cents',
  content: 'Amounts are integer cents inside the service. Format them only at the edge, with formatMoney.',
  relatedFiles: ['src/money.ts', 'src/legacy/v1.ts'],
  scope: 'project',
};
const ROUNDING = {
  kind: 'technical_constraint',
  title: 'Round the discount first',
  content: 'Discounts are rounded to whole cents before they are applied to the checkout subtotal.',
  relatedFiles: ['src/discount.ts', 'src/checkout.ts'],
  scope: 'project',
};
const ATTEMPT = 'Round the discount to whole cents with Math.round before it is subtracted from the subtotal.';
const TASK = {
  objective: 'Show discount codes in the mobile checkout',
  requirements: ['Keep total and currency unchanged for the mobile app before 4.0.'],
};
const TITLES = {
  a: 'Update the checkout response',
  b: 'Add discount codes to checkout',
  c: 'Discounts in the mobile checkout',
  d: 'A code for large orders',
};

const ALL_TESTS = ['test/checkout.test.ts', 'test/money.test.ts', 'test/discount.test.ts'];

/** What the rig learned on the way (the failure episode Codex's first turn left). */
const story: { episode?: string } = {};

/** A: Claude Code marks the two fields the old app reads in checkout.ts and records the API-compatibility decision. */
const turnA: Turn = async (t) => {
  const { s } = t;
  await s.think('Older mobile clients read total and currency straight from the response. Check the response shape and the v1 adapter, mark the two fields, then record the decision so every agent working on checkout sees it.');
  await s.read('src/checkout.ts', readProject('src/checkout.ts'));
  await s.read('src/legacy/v1.ts', readProject('src/legacy/v1.ts'));
  await edit(t, 'src/checkout.ts', CHECKOUT_STABLE, 'Mark total and currency as read by the old app');
  await knowledge(t, 'remember_project_decision', DECISION);
  await knowledge(t, 'remember_project_memory', CENTS);
  await s.say('Marked `total` and `currency` in `src/checkout.ts` and recorded the project decision: they stay at the top level, because the mobile app before 4.0 reads both directly through `src/legacy/v1.ts`. I also saved that amounts stay in whole cents until `formatMoney` formats them at the edge. Both are in project memory for any agent that works on checkout here.');
};

/** B1: Codex, in a new chat, receives the decision and adds discounts; its new test fails for real. */
const turnB1: Turn = async (t) => {
  const { s, item } = t;
  const delivered = item.text.includes('total and currency');
  await s.think(delivered
    ? 'Project memory delivered a decision: the checkout response keeps total and currency at the top level for the mobile app before 4.0. Add the discount as a new field and leave those two alone.'
    : 'Add a discount field to the checkout result without changing the existing fields.');
  await s.read('src/checkout.ts', readProject('src/checkout.ts'));
  await s.read('src/api/routes.ts', readProject('src/api/routes.ts'));
  await edit(t, 'src/discount.ts', DISCOUNT_BUGGY);
  await edit(t, 'src/checkout.ts', CHECKOUT_DISCOUNT);
  await edit(t, 'src/api/routes.ts', ROUTES_DISCOUNT);
  await edit(t, 'test/discount.test.ts', DISCOUNT_TEST);
  await test(t, ['test/discount.test.ts'], 'Run the discount tests');
  await s.say('Discount codes are in: `src/discount.ts` finds a code and `checkout()` takes an optional `discountCode`, adding `discount` beside the existing fields. `total` and `currency` stay where the mobile app reads them, as the project decision says.\n\nThe new test fails, though: a 15% code on $49.99 gives a discount of 749.85 cents instead of 750. The discount is not rounded to whole cents before it is applied.');
};

/** B2: Codex finds the failure, proposes the fix, verifies it with a real passing run and saves the rule. */
const turnB2: Turn = async (t) => {
  const { s } = t;
  const found = await knowledge<{ episode: { id: string } }[]>(t, 'find_previous_failures', { files: ['test/discount.test.ts'] });
  const episode = found[0]?.episode.id ?? story.episode;
  if (!episode) throw new Error('no failure episode');
  const attempt = await knowledge<{ id: string }>(t, 'record_failure_attempt', { action: 'propose', id: episode, description: ATTEMPT });
  await edit(t, 'src/discount.ts', DISCOUNT_FIXED, 'Round the discount to whole cents');
  const run = await test(t, ['test/discount.test.ts'], 'Run the discount tests');
  if (run.code !== 0) throw new Error('the fix did not pass');
  await knowledge(t, 'record_failure_attempt', { action: 'outcome', id: episode, attemptId: attempt.id, evidenceId: run.id });
  await knowledge(t, 'remember_project_memory', ROUNDING);
  await test(t, ALL_TESTS, 'Run all tests');
  await s.say('Fixed: `discountFor` rounds to whole cents with `Math.round` before the discount is subtracted, and the discount tests pass. The failure, the attempt and the passing run are linked in engineering experience, and the rule "round the discount first" is in project memory, so the next agent that touches discounts gets it.');
};

/** C1: Claude Code works on the handover task and leaves a checkpoint. */
const turnC1: Turn = async (t) => {
  const { s } = t;
  await s.read('src/legacy/v1.ts', readProject('src/legacy/v1.ts'));
  await edit(t, 'src/legacy/v1.ts', V1_DISCOUNT, 'Add the discount to the v1 response');
  await test(t, ALL_TESTS, 'Run all tests');
  await s.todos([
    { content: 'Add the discount to the v1 response', status: 'completed', activeForm: 'Adding the discount to the v1 response' },
    { content: 'Cover the v1 discount in a test', status: 'pending', activeForm: 'Covering the v1 discount in a test' },
    { content: 'Show the discount line on the mobile receipt', status: 'pending', activeForm: 'Showing the discount line on the mobile receipt' },
  ]);
  await knowledge(t, 'save_task_checkpoint', {
    completed: ['Added discount to the v1 response, formatted with formatMoney'],
    outstanding: ['Cover the v1 discount in a test', 'Show the discount line on the mobile receipt'],
    files: ['src/legacy/v1.ts'],
  });
  await s.say('The v1 response the older mobile app reads now carries `discount`, formatted at the edge with `formatMoney`; `total` and `currency` are unchanged and all tests pass. Still open: a test for the v1 discount, and the discount line on the mobile receipt.');
};

/** C2: Codex continues after the switch, from the handover package. */
const turnC2: Turn = async (t) => {
  const { s, item } = t;
  const handed = item.text.includes(TASK.objective);
  await s.think(handed
    ? 'The handover names the task, its requirement and Claude Code\'s checkpoint: the v1 discount is done, a test for it is next.'
    : 'Continue with a test for the v1 discount.');
  await edit(t, 'test/v1.test.ts', V1_TEST);
  await test(t, ['test/v1.test.ts'], 'Run the v1 test');
  await s.say('Picked up from Claude Code\'s checkpoint: the v1 discount is now covered by `test/v1.test.ts`, which checks that `total` and `currency` are unchanged. Next is the discount line on the mobile receipt.');
};

/** D: a later Claude Code chat looks up what went wrong with discounts before it plans new discount work. */
const turnD: Turn = async (t) => {
  const { s } = t;
  await s.think('Discount math may have failed here before. Check engineering experience for the discount files before planning.');
  const found = await knowledge<{ episode: { id: string } }[]>(t, 'find_previous_failures', { files: ['test/discount.test.ts'] });
  const id = found[0]?.episode.id ?? story.episode;
  if (!id) throw new Error('no failure episode for D');
  await knowledge(t, 'get_failure_experience', { id });
  await s.read('src/discount.ts', readProject('src/discount.ts'));
  await s.say('Engineering experience has one verified episode for discounts: in a Codex chat, the test "a 15% code rounds the discount to whole cents" failed with exit 1, and passed once `discountFor` rounded with `Math.round` before the discount was subtracted. `src/discount.ts` still does that, so a 10% code for orders over $100 belongs in `CODES` behind the same `discountFor`, with a test on an odd amount such as $100.05.');
};

// ─────────────────────────────── run ───────────────────────────────

async function ensureBuild() {
  if (existsSync(path.join(DIST, 'index.html')) && !args.includes('--rebuild')) return;
  await locked('vite build', async () => {
    execFileSync(path.join(REPO, 'node_modules/.bin/vite'), ['build', '--outDir', DIST, '--emptyOutDir', '--logLevel', 'error'], { cwd: REPO, stdio: 'inherit' });
  });
}

async function send(app: App, sessionId: string, text: string, turn: Turn, wait = true) {
  queueTurn(sessionId, turn);
  const before = finished.get(sessionId) ?? 0;
  const r = await app.call('session.send', { sessionId, text });
  if (!r.ok) throw new Error(`send refused: ${r.error}`);
  if (wait) await until(() => (finished.get(sessionId) ?? 0) > before, `turn of ${sessionId}`, 60_000);
  await sleep(300);
}

async function main() {
  await ensureBuild();
  mkdirSync(CWD, { recursive: true });
  writeProject(BASE);
  git('init', '-qb', 'main');
  git('add', '.');
  git('commit', '-qm', 'Checkout service');
  writeFileSync(path.join(PROFILE, 'state.json'), JSON.stringify({
    projects: [], sessions: [], accounts: [],
    settings: { onboarded: true, prewarm: false, chatTitles: false, notifyOnDone: false },
  }));

  const server = await startServer();
  const { app, url } = server;
  const create = async (provider: 'claude' | 'codex', title: string) =>
    (await app.call('session.create', { provider, cwd: CWD, title })).session.id;
  try {
    // ── A: Claude Code, the decision ──
    const a = await create('claude', TITLES.a);

    await group('enable + save', url, async (page) => {
      await openChat(page, TITLES.a);
      await openContext(page);
      const panel = page.getByRole('region', { name: 'Project memory' });
      const button = panel.getByRole('button', { name: 'Enable project memory' });
      await button.waitFor();
      await rest(page);
      if (want('relate-enable')) {
        const buttonBox = await box(button);
        const { count } = await sequence(page, 'relate-enable', '', async () => {
          await button.hover();
          await page.waitForTimeout(450);
          await button.click();
          await panel.getByText('This project has no saved memories.').waitFor();
          await page.mouse.move(REST[0], REST[1], { steps: 8 });
        }, { lead: 500, tail: 1400, max: 4 });
        addSeq('relate-enable', 'Enabling project memory in the Context tab of a Claude Code chat: the click, then the RelateDB store opens and the panel comes alive (saved count, RelateDB version, search, Add memory).', count, {
          button: buttonBox, panel: await box(panel),
        });
      } else {
        await button.click();
        await panel.getByText('This project has no saved memories.').waitFor();
      }
      // Structured turn observations off: the list keeps the agents' own memories (a setting a person can choose).
      await app.call('intelligence.policy', { sessionId: a, policy: { capture: false } });
      await page.waitForTimeout(500);

      // The decision is saved while the panel is on screen: the row arrives in the list.
      const message = 'Older mobile clients read total and currency straight from the checkout response. Mark both in checkout.ts, keep them stable whatever we change, and record that as a project decision.';
      if (want('relate-memory-save')) {
        await page.getByRole('combobox', { name: 'Message', exact: true }).fill(message);
        await rest(page);
        pace.speed = 0.9;
        const { count } = await sequence(page, 'relate-memory-save', '', async () => {
          queueTurn(a, turnA);
          await page.keyboard.press('Enter');
          await until(() => (finished.get(a) ?? 0) > 0, 'turn A', 30_000);
          await panel.getByRole('button', { name: new RegExp(DECISION.title) }).waitFor();
        }, { lead: 300, tail: 1200, max: 8 });
        pace.speed = 0.12;
        await page.waitForTimeout(800);
        addSeq('relate-memory-save', 'Claude Code marks total and currency in checkout.ts and saves an architectural decision through its project memory tool while the Context tab is open: the steps land in the chat and the decision arrives in the Project memory list.', count, {
          chat: await chatBox(page), panel: await box(panel), list: await box(panel.locator('.pm-list')),
        });
      } else {
        await send(app, a, message, turnA);
      }
    });
    if (!finished.get(a)) await until(() => finished.get(a), 'turn A');

    // ── B: Codex, a new chat: receives the decision, adds discounts, the test fails ──
    await app.call('failures.configure', { sessionId: a, policy: { enabled: true } });
    const b = await create('codex', TITLES.b);
    await send(app, b, 'Add discount codes to checkout.ts. The mobile app must keep working.', turnB1);
    const status = await app.call('intelligence.status', { sessionId: b });
    log('delivered to Codex:', status.delivery?.ids.length ?? 0);
    const overview = await until(async () => (await app.call('failures.overview', { sessionId: b })).matches[0], 'failure episode');
    story.episode = overview.episode.id;
    log('failure episode:', overview.episode.signature.diagnostic, overview.episode.signature.category);

    await group('delivered', url, async (page) => {
      await openChat(page, TITLES.b);
      await openContext(page);
      const panel = page.getByRole('region', { name: 'Project memory' });
      const delivered = panel.getByRole('button', { name: /^Project memory · \d+ relevant memor/ });
      await delivered.waitFor();
      await delivered.click();
      await panel.getByRole('button', { name: 'Show all memories' }).waitFor();
      await scrollRail(page, panel, 4);
      await rest(page);
      if (want('relate-delivered')) {
        await still(page, 'relate-delivered', 'A new Codex chat beside its Context tab: Project memory shows the memories delivered to Codex with its first message, saved earlier by Claude Code (the API-compatibility decision).', {
          delivered: await box(panel), list: await box(panel.locator('.pm-list')), chat: await chatBox(page),
          'agent-mark': await box(page, '.tb-agent'), rail: await railBox(page),
        });
      }
    });

    // ── B2: the fix, verified, and the rounding rule ──
    await send(app, b, 'Round the discount to whole cents before it is applied, and remember that for the project.', turnB2);
    git('add', '.');
    git('commit', '-qm', 'Add discount codes');

    // ── the codebase graph, built from the panel ──
    await group('codebase', url, async (page) => {
      await openChat(page, TITLES.b);
      await openContext(page);
      const panel = await expand(page, 'Codebase graph');
      const build = panel.getByRole('button', { name: 'Build graph' });
      await build.waitFor();
      await scrollRail(page, panel, 4);
      await rest(page);
      if (want('relate-codebase-build')) {
        const { count } = await sequence(page, 'relate-codebase-build', '', async () => {
          await build.hover();
          await page.waitForTimeout(350);
          await build.click();
          await panel.getByRole('button', { name: 'Refresh graph' }).waitFor({ timeout: 60_000 });
          await page.mouse.move(REST[0], REST[1], { steps: 6 });
        }, { lead: 400, tail: 900, max: 6 });
        addSeq('relate-codebase-build', 'Building the codebase graph of the checkout project from the Context tab: discovery, analysis and publication progress, then files, symbols and relationships counted.', count, {
          panel: await box(panel), button: await box(panel.getByRole('button', { name: 'Refresh graph' })),
        });
      } else {
        await build.click();
        await panel.getByRole('button', { name: 'Refresh graph' }).waitFor({ timeout: 60_000 });
      }
      await rest(page);
      if (want('relate-codebase')) {
        const counts = panel.locator('.cg-provenance .cx-note').first();
        await still(page, 'relate-codebase', 'The codebase graph built in RelateDB for the checkout project: files, symbols and relationships counted, the indexed commit and time.', {
          panel: await box(panel), status: await box(panel.locator('.cg-provenance')), counts: await box(counts), rail: await railBox(page),
        });
      }

      // The explorer: a symbol found by search, then its impact.
      const search = panel.getByRole('searchbox', { name: 'Search codebase symbols' });
      const match = panel.getByRole('list', { name: 'Symbol matches' }).getByRole('button', { name: /^discountFor/ }).first();
      const details = panel.getByRole('region', { name: 'Indexed symbol details' });
      const runImpact = async (film: boolean) => {
        const wait = (ms: number) => page.waitForTimeout(film ? ms : 120);
        await search.click();
        await wait(150);
        await search.pressSequentially('discountFor', { delay: film ? 45 : 10 });
        await match.waitFor();
        await wait(300);
        await match.click();
        await details.waitFor();
        await details.locator('.cg-signature').waitFor();
        await wait(200);
        await scrollRail(page, details, 4, film);
        await details.locator('summary', { hasText: 'Explore impact' }).click();
        await wait(250);
        await details.locator('label', { hasText: 'Direction' }).locator('select').selectOption('incoming');
        await wait(150);
        await details.locator('label', { hasText: 'Depth' }).locator('select').selectOption('3');
        await wait(150);
        await details.getByRole('button', { name: 'Find impact' }).click();
        await details.getByRole('region', { name: 'Relationship paths' }).waitFor();
        await wait(350);
        await scrollRail(page, details.locator('summary', { hasText: 'Explore impact' }), 4, film);
      };
      if (want('relate-codebase-impact')) {
        await rest(page);
        const { count } = await sequence(page, 'relate-codebase-impact', '', async () => {
          await runImpact(true);
        }, { lead: 300, tail: 600, max: 6 });
        addSeq('relate-codebase-impact', 'The code graph explorer: "discountFor" typed into the symbol search, the function opened (signature, linked memory), then its incoming impact traced to depth 3.', count, {
          explorer: await box(panel),
        });
      } else await runImpact(false);
      log('impact paths:', (await details.getByRole('region', { name: 'Relationship paths' }).innerText()).replace(/\s+/g, ' ').slice(0, 600));
      log('related tests:', (await details.getByRole('region', { name: 'Related tests' }).innerText()).replace(/\s+/g, ' ').slice(0, 300));
      await scrollRail(page, details, 4);
      await rest(page);
      if (want('relate-codebase-explore')) {
        await still(page, 'relate-codebase-explore', 'The code graph explorer on the discountFor symbol: its declaration and signature, the rule Codex linked to it in project memory, and its incoming impact paths (called by discount, referenced by checkout in src/checkout.ts), from static analysis stored in RelateDB.', {
          explorer: await box(panel), symbol: union(await box(details.locator('.pm-head').first()), await box(details.locator('.cg-signature'))),
          impact: await box(details.getByRole('region', { name: 'Relationship paths' })), tests: await box(details.getByRole('region', { name: 'Related tests' })),
          rail: await railBox(page),
        });
      }
    });

    // ── project memory: the list, a decision opened, and a search ──
    await group('memory', url, async (page) => {
      await openChat(page, TITLES.a);
      await openContext(page);
      const panel = page.getByRole('region', { name: 'Project memory' });
      const decision = panel.getByRole('button', { name: new RegExp(`^${DECISION.title}`) });
      const rule = panel.getByRole('button', { name: /^Round the discount first/ });
      await rule.waitFor();
      await decision.click();
      const detail = panel.getByRole('region', { name: 'Memory details' });
      await detail.waitFor();
      await page.waitForTimeout(400);
      await fitRail(page, panel.locator('.pm-list'), detail.locator('.pm-evidence'));
      await rest(page);
      if (want('relate-memory')) {
        await still(page, 'relate-memory', 'Project memory with memories saved by both agents (a decision by Claude Code, a rule by Codex); the decision is opened with its evidence: agent, time, session, task and the commit it was made on, and the files it affects.', {
          list: await box(panel.locator('.pm-list')), 'row-decision': await box(decision), 'row-rule': await box(rule),
          detail: await box(detail), provenance: await box(detail.locator('.pm-evidence')), rail: await railBox(page),
        });
      }
      if (want('relate-memory-search')) {
        await detail.getByRole('button', { name: 'Close' }).click();
        const field = panel.getByRole('searchbox', { name: 'Search project memory' });
        await scrollRail(page, panel, 4);
        await rest(page);
        const { count } = await sequence(page, 'relate-memory-search', '', async () => {
          await field.click();
          await page.waitForTimeout(250);
          await field.pressSequentially('discount', { delay: 110 });
          await page.waitForTimeout(900);
          await page.mouse.move(REST[0], REST[1], { steps: 6 });
        }, { lead: 400, tail: 1200, max: 6 });
        addSeq('relate-memory-search', 'A search typed into project memory ("discount"): RelateDB returns the memories that match, the rounding rule Codex saved first.', count, {
          field: await box(field), results: await box(panel.locator('.pm-list')), panel: await box(panel),
        });
      }
    });

    // ── engineering experience: the failure and what fixed it, found from a later Claude Code chat ──
    const d = await create('claude', TITLES.d);
    await send(app, d, 'Add a 10% code for orders over $100. Check what went wrong with discounts before.', turnD);
    await group('failures', url, async (page) => {
      await openChat(page, TITLES.d);
      await openContext(page);
      const panel = await expand(page, 'Engineering experience');
      const episode = panel.getByRole('button', { name: /rounds the discount to whole cents/ }).first();
      await episode.waitFor();
      await rest(page);
      if (want('relate-failures-search')) {
        const field = panel.getByRole('searchbox', { name: 'Search failure diagnostics' });
        const { count } = await sequence(page, 'relate-failures-search', '', async () => {
          await field.click();
          await page.waitForTimeout(200);
          await field.pressSequentially('discount', { delay: 100 });
          await page.waitForTimeout(250);
          await panel.getByRole('button', { name: 'Search experience' }).click();
          await panel.getByText('Searching experience…').waitFor({ state: 'detached' }).catch(() => {});
          await episode.waitFor();
          await page.waitForTimeout(600);
          await episode.click();
          await panel.locator('[aria-label="Failure episode details"]').waitFor();
          await page.waitForTimeout(500);
          await fitRail(page, panel.locator('.ho-heading'), panel.locator('[aria-label="Failure episode details"]'), true);
          await page.mouse.move(REST[0], REST[1], { steps: 6 });
        }, { lead: 400, tail: 1200, max: 6 });
        addSeq('relate-failures-search', 'In a later Claude Code chat, a search of engineering experience for "discount" finds the failure Codex hit and fixed, and opens it.', count, {
          field: await box(field), results: await box(panel.locator('ul.ho-list').first()), panel: await box(panel),
        });
      } else {
        await episode.click();
      }
      const detail = panel.locator('[aria-label="Failure episode details"]');
      await detail.waitFor();
      await page.waitForTimeout(400);
      await fitRail(page, panel.locator('.ho-heading'), detail);
      await rest(page);
      if (want('relate-failures')) {
        await still(page, 'relate-failures', 'Engineering experience: a recorded failure (the discount test, its command and exit 1, observed in a Codex chat), the attempt that fixed it and the later passing run that verified it.', {
          panel: await box(panel), failure: await box(detail.locator('h4').first()), fix: await box(detail.locator('p', { hasText: 'Historical approach' })),
          observations: await box(detail.getByRole('list', { name: 'Observations and attempts' })), rail: await railBox(page),
        });
      }
    });

    // ── C: intelligent handover, Claude Code → Codex ──
    const c = await create('claude', TITLES.c);
    await app.call('handover.configure', { sessionId: c, policy: { enabled: true } });
    // The first message becomes the task's objective (the app's own path); the person then adds a requirement in the panel's terms.
    await send(app, c, `${TASK.objective}. Start with the v1 response the older mobile app reads.`, turnC1);
    await until(async () => (await app.call('handover.overview', { sessionId: c })).checkpoint, 'checkpoint');
    await sleep(1500);
    await app.call('handover.editTask', { sessionId: c, edit: { action: 'requirement', text: TASK.requirements[0] } });
    log('task:', JSON.stringify((await app.call('handover.overview', { sessionId: c })).task?.objective.text));

    await group('handover', url, async (page) => {
      await openChat(page, TITLES.c);
      await openContext(page);
      const panel = await expand(page, 'Intelligent handover');
      const latest = panel.getByRole('region', { name: 'Latest checkpoint' });
      await latest.waitFor();
      for (const label of [/^Outstanding work/, /^Reported implementation/, /^Verification evidence/]) {
        const summary = latest.locator('summary', { hasText: label }).first();
        if (await summary.count()) await summary.click();
      }
      const requirements = panel.locator('summary', { hasText: /^Requirements/ }).first();
      if (await requirements.count()) await requirements.click();
      await page.waitForTimeout(400);
      await scrollRail(page, panel, 4);
      await rest(page);
      if (want('relate-handover')) {
        await still(page, 'relate-handover', 'Intelligent handover: the active task with its requirement, and the checkpoint Claude Code\'s turn left (outstanding work from its todos, the passing test run as verification evidence, the observed edit).', {
          panel: await box(panel), task: await box(panel.getByRole('region', { name: 'Active task' })), checkpoint: await box(latest), rail: await railBox(page),
        });
      }

      // Switch to Codex in place: a handover is prepared and can be inspected before the next message.
      await app.call('session.switchAgent', { sessionId: c, provider: 'codex' });
      await until(async () => (await app.call('handover.overview', { sessionId: c })).transfers.find((x) => x.to === 'codex' && x.state === 'prepared'), 'prepared handover');
      await page.waitForTimeout(800);
      await panel.getByRole('button', { name: 'Inspect transfer' }).click();
      const selected = panel.getByRole('region', { name: 'Selected handover' });
      const preview = selected.getByRole('region', { name: 'Continuation preview' });
      await preview.waitFor();
      for (const label of [/^Relevant memories/, /^Code references/, /^Authoritative requirements/]) {
        const summary = preview.locator('summary', { hasText: label }).first();
        if (await summary.count()) await summary.click();
      }
      await page.waitForTimeout(400);
      await scrollRail(page, selected, 4);
      await rest(page);
      if (want('relate-handover-preview')) {
        await still(page, 'relate-handover-preview', 'The continuation preview after switching the chat from Claude Code to Codex: what Codex will receive with the next message (the objective and requirement, workspace, relevant project memories and code references from the graph).', {
          preview: await box(preview), panel: await box(selected), rail: await railBox(page),
        });
      }

      // Codex continues: the next message carries the package and the reply lands.
      const field = page.getByRole('combobox', { name: 'Message', exact: true });
      await field.fill('Continue the mobile checkout work.');
      await rest(page);
      if (want('relate-handover-continue')) {
        pace.speed = 0.6;
        const before = finished.get(c) ?? 0;
        const { count } = await sequence(page, 'relate-handover-continue', '', async () => {
          queueTurn(c, turnC2);
          await page.keyboard.press('Enter');
          await until(() => (finished.get(c) ?? 0) > before, 'turn C2', 30_000);
          await selected.getByRole('region', { name: 'Delivered context receipt' }).waitFor();
        }, { lead: 300, tail: 700, max: 6 });
        pace.speed = 0.12;
        addSeq('relate-handover-continue', 'Codex continues the task in the same chat after the switch: the message goes with the handover package, the panel records the delivered receipt, and Codex\'s reply lands (a test for the v1 discount, run for real).', count, {
          chat: await chatBox(page), panel: await box(selected), rail: await railBox(page),
        });
      } else {
        queueTurn(c, turnC2);
        await page.keyboard.press('Enter');
        await until(() => (finished.get(c) ?? 1) > 1, 'turn C2', 30_000);
      }
    });

    // ── the overview: a chat with the four RelateDB sections ──
    if (want('relate-context')) {
      await group('context', url, async (page) => {
        await openChat(page, TITLES.b);
        await openContext(page);
        await expand(page, 'Codebase graph');
        await page.waitForTimeout(800);
        await page.locator('.rail-scroll').first().evaluate((el) => { el.scrollTop = 0; });
        await rest(page);
        await still(page, 'relate-context', 'A Codex chat with the side panel on Context: Engineering experience, Intelligent handover, Codebase graph and Project memory, all from one local RelateDB graph.', {
          rail: await railBox(page), failures: await box(page.getByRole('region', { name: 'Engineering experience', exact: true })),
          handover: await box(page.getByRole('region', { name: 'Intelligent handover', exact: true })),
          codebase: await box(page.getByRole('region', { name: 'Codebase graph', exact: true })),
          memory: await box(page.getByRole('region', { name: 'Project memory', exact: true })), chat: await chatBox(page),
        });
      });
    }
    log('done');
  } finally {
    await server.close();
    if (!KEEP) rmSync(RUN, { recursive: true, force: true });
  }
}

await main();
