/**
 * The capture rig for the app's footage (capture-app): the real Devpilot interface (Vite dev build, so the
 * `sable` console helpers exist) and the real bridge, on a throwaway profile, with scripted agents only.
 *
 * - Agents: the Demo provider, registered twice under the ids of Claude Code and Codex (the UI smokes'
 *   "controlled provider" pattern, scripts/handover-ui-smoke.ts). The marks and names are the app's own; every
 *   turn, model ("Demo Large", "Demo Deep"...), account and limit is the Demo's. No real CLI can start: the
 *   providers are injected, the environment is scrubbed of every agent and token variable, and PATH holds no
 *   `claude`, `codex` or `opencode`.
 * - Profile: SABLE_HOME, HOME, CLAUDE_CONFIG_DIR and CODEX_HOME are empty folders under the scratchpad.
 * - Pictures: 1440x900 CSS at device scale 2 (stills 2880x1800 PNG). Sequences are recorded with CDP
 *   `Page.startScreencast` (every painted frame with its time) and resampled to 30 fps by time into
 *   `f00001.jpg…` (the screencast's own JPEG, quality 90).
 */
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, type Browser, type BrowserContext, type CDPSession, type Page } from 'playwright-core';

export const REPO = path.resolve(new URL('../../../../', import.meta.url).pathname);
export const FILM = path.join(REPO, 'apps/launch-film');
export const OUT = path.join(FILM, 'public/footage');
/** Throwaway profiles, logs and sheets. `APP_SCRATCH` moves it (a fresh container has another scratch folder). */
export const SCRATCH = process.env.APP_SCRATCH ?? '/tmp/claude-0/s/651551482268/scratchpad/capture-app';
export const W = 1440;
export const H = 900;

/** Every variable that could reach a real agent, a token or the owner's own config. */
const SCRUB = /^(CLAUDE|ANTHROPIC|OPENAI|CODEX|OPENCODE|GH_|GITHUB|AWS_|CLOUDSDK|GOOGLE|SABLE|CCR_|BUN_|GIT_CONFIG|NODE_OPTIONS|ELECTRON)/;

export interface Profile {
  root: string;
  home: string;
  sable: string;
  work: string;
}

/** A fresh profile: empty home, agent config folders, Sable data folder, and a folder for sample projects. */
export function freshProfile(name: string): Profile {
  const root = path.join(SCRATCH, 'run', name);
  rmSync(root, { recursive: true, force: true });
  const p: Profile = { root, home: path.join(root, 'home'), sable: path.join(root, 'home', '.sable'), work: path.join(root, 'home', 'code') };
  for (const d of [p.home, p.sable, p.work, path.join(p.home, '.claude'), path.join(p.home, '.codex'), path.join(p.sable, 'sessions')]) mkdirSync(d, { recursive: true });
  writeFileSync(
    path.join(p.sable, 'state.json'),
    JSON.stringify({ projects: [], settings: { onboarded: true, prewarm: false, chatsFolder: path.join(p.home, 'chats') }, sessions: [], accounts: [] }),
  );
  writeFileSync(path.join(p.home, '.gitconfig'), '[user]\n\tname = Demo\n\temail = demo@example.invalid\n[init]\n\tdefaultBranch = main\n');
  return p;
}

/** The process environment for the bridge: nothing of the owner's, nothing that names a real agent. */
export function scrubEnv(p: Profile) {
  for (const k of Object.keys(process.env)) if (SCRUB.test(k)) delete process.env[k];
  // A PATH with node and git but no agent CLI (this machine has `claude` beside node in /opt/node22/bin).
  const bin = path.join(SCRATCH, 'bin');
  mkdirSync(bin, { recursive: true });
  for (const tool of ['node']) {
    const link = path.join(bin, tool);
    if (!existsSync(link)) symlinkSync(process.execPath, link);
  }
  // npm for the Terminal tab's Run (package.json scripts only; nothing is installed).
  const npm = path.join(path.dirname(process.execPath), 'npm');
  if (existsSync(npm) && !existsSync(path.join(bin, 'npm'))) symlinkSync(npm, path.join(bin, 'npm'));
  process.env.PATH = [bin, '/usr/local/sbin', '/usr/sbin', '/usr/bin', '/sbin', '/bin'].join(':');
  Object.assign(process.env, {
    HOME: p.home,
    USERPROFILE: p.home,
    CLAUDE_CONFIG_DIR: path.join(p.home, '.claude'),
    CODEX_HOME: path.join(p.home, '.codex'),
    SABLE_HOME: p.sable,
    SABLE_DEMO: '1',
    SABLE_NO_GITHUB: '1',
    // npm asks the registry whether it is current and prints a notice in red: not in a shot.
    NPM_CONFIG_UPDATE_NOTIFIER: 'false',
    NPM_CONFIG_FUND: 'false',
    NPM_CONFIG_AUDIT: 'false',
    NO_UPDATE_NOTIFIER: '1',
    VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true',
    GIT_CONFIG_GLOBAL: path.join(p.home, '.gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
    TZ: 'UTC',
  });
  for (const k of ['https_proxy', 'http_proxy', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'no_proxy']) delete process.env[k];
}

export interface Running {
  url: string;
  /** the Demo's pace for every agent from now on (1 realistic, 0 instant) */
  setSpeed(k: number): void;
  app: { call(method: string, params?: unknown): Promise<any> } & Record<string, any>;
  close(): Promise<void>;
}

/** The Demo provider under another agent's id and name (scripts/handover-ui-smoke.ts `controlled`). */
function standIn(DemoProvider: any, id: 'claude' | 'codex' | 'demo', speed: number, models?: string[]) {
  return (ctx: any) => {
    const demo = new DemoProvider(ctx, { speed });
    if (id === 'demo') return demo;
    const name = id === 'claude' ? 'Claude Code' : 'Codex';
    Object.defineProperty(demo, 'id', { value: id });
    Object.defineProperty(demo, 'name', { value: name });
    const info = demo.info.bind(demo);
    demo.info = async () => ({ ...(await info()), id, name });
    if (models) {
      const caps = demo.caps.bind(demo);
      demo.caps = async () => {
        const c = await caps();
        return { ...c, models: c.models.filter((m: { id: string }) => models.includes(m.id)) };
      };
    }
    return demo;
  };
}

export interface StartOptions {
  port: number;
  /** Demo pace: 1 realistic, below 1 faster */
  speed?: number;
  /** which agents: the default is Claude Code and Codex stand-ins */
  agents?: ('claude' | 'codex' | 'demo')[];
}

/** The real bridge and the Vite dev build of the interface on 127.0.0.1:<port>, scripted agents only. */
export async function startApp(p: Profile, o: StartOptions): Promise<Running> {
  scrubEnv(p);
  process.env.SABLE_DEMO_SPEED = String(o.speed ?? 1);
  const { createServer: createVite } = await import('vite');
  const { attachBridge } = await import(path.join(REPO, 'server/bridge.ts'));
  const { DemoProvider } = await import(path.join(REPO, 'server/providers/demo.ts'));
  const { customOf } = await import(path.join(REPO, 'server/services/custom.ts'));
  const { Script } = await import(path.join(REPO, 'server/providers/demo-script.ts'));
  // The Demo writes its edits for real only inside a lane (demo-script.ts `applyInLane`). Here it writes them in
  // the sample project too, by the same rule (a file missing or still as the script's `before`), so git, the
  // Changes tab, a turn check and review comments see the diff the turn shows. Never outside the chat's folder.
  Script.prototype.applyInLane = function (this: any, abs: string, content: string, before: string | null) {
    const root = this.rt.meta.lane?.path ?? this.rt.meta.cwd;
    const rel = path.relative(path.resolve(root), path.resolve(abs));
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || !path.resolve(abs).startsWith(p.home)) return;
    try {
      if (existsSync(abs) && (before === null || readFileSync(abs, 'utf8') !== before)) return;
      mkdirSync(path.dirname(abs), { recursive: true });
      writeFileSync(abs, content);
    } catch {
      /* the scripted turn goes on */
    }
  };
  const http: Server = createServer();
  const vite = await createVite({
    root: REPO,
    configFile: path.join(REPO, 'vite.config.ts'),
    cacheDir: path.join(SCRATCH, 'vite-cache'),
    appType: 'spa',
    logLevel: 'warn',
    // Vite's client socket rides on the same server (a refused HMR socket raised page errors).
    server: { middlewareMode: true, ws: { server: http }, watch: null },
    // Only the app's own page: the root also holds mobile/ and apps/, whose pages need other packages.
    optimizeDeps: { entries: ['index.html'] },
  } as any);
  const agents = o.agents ?? ['claude', 'codex'];
  const speed = o.speed ?? 1;
  const providers = agents.map((id) => standIn(DemoProvider, id, speed, id === 'codex' ? ['demo-deep', 'demo-fast'] : undefined));
  const bridge = attachBridge(http, { home: p.sable, userHome: p.home, quiet: true, providers });
  const custom = customOf(bridge.app);
  http.on('request', (req, res) => {
    if (custom.serveStyles(req, res)) return;
    vite.middlewares(req, res);
  });
  http.listen(o.port, '127.0.0.1');
  await once(http, 'listening');
  return {
    url: `http://127.0.0.1:${o.port}/`,
    app: bridge.app,
    setSpeed(k: number) {
      for (const pr of bridge.app.providers.values()) (pr as any).speed = k;
    },
    async close() {
      try {
        await bridge.dispose();
      } catch {
        /* closing anyway */
      }
      await vite.close().catch(() => {});
      http.closeAllConnections();
      await new Promise<void>((r) => http.close(() => r()));
    },
  };
}

// ───────────────────────────── browser ─────────────────────────────

export interface Shooter {
  browser: Browser;
  context: BrowserContext;
  page: Page;
  errors: string[];
}

export async function openBrowser(url: string, opts: { scale?: number; w?: number; h?: number } = {}): Promise<Shooter> {
  // the screencast sends frames in CSS pixels (1440x900) when the scale is only emulated: the flag makes it the device's
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--hide-scrollbars', '--force-color-profile=srgb', '--font-render-hinting=none', '--disable-features=Translate', `--force-device-scale-factor=${opts.scale ?? 2}`],
  });
  const context = await browser.newContext({
    viewport: { width: opts.w ?? W, height: opts.h ?? H },
    deviceScaleFactor: opts.scale ?? 2,
    colorScheme: 'dark',
    locale: 'en-US',
    timezoneId: 'UTC',
  });
  // tsx (esbuild keepNames) wraps named functions in `__name(...)`: give pages a no-op one for page.evaluate.
  await context.addInitScript('window.__name = (f) => f;');
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 300)}`);
  });
  page.setDefaultTimeout(20_000);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  try {
    await ready(page);
  } catch (e) {
    await page.screenshot({ path: path.join(SCRATCH, 'not-ready.png') }).catch(() => {});
    console.error('not ready; errors:', errors.slice(0, 12));
    throw e;
  }
  return { browser, context, page, errors };
}

/** The app is ready and the launch has left the screen. */
export async function ready(page: Page) {
  await page.waitForFunction(() => (window as any).sable?.store.getState().ready, null, { timeout: 120_000 });
  await page.waitForFunction(() => !document.querySelector('.launch, .boot, .logo-intro, [data-launch]'), null, { timeout: 20_000 }).catch(() => {});
}

export const store = (page: Page, fn: string) => page.evaluate(`(() => { const s = window.sable.store.getState(); return (${fn})(s); })()`);

// ───────────────────────────── regions ─────────────────────────────

export type Rect = [number, number, number, number];

/** The box of the first visible element matching css, in CSS pixels of the view, rounded; null when none. */
export async function rect(page: Page, css: string): Promise<Rect | null> {
  return page.evaluate((css) => {
    for (const el of Array.from(document.querySelectorAll(css))) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] as [number, number, number, number];
    }
    return null;
  }, css);
}

/** Several regions at once: name → css (first visible match), clipped to the view. Missing names are left out. */
export async function regions(page: Page, map: Record<string, string | Rect>, quiet = false): Promise<Record<string, Rect>> {
  const out: Record<string, Rect> = {};
  for (const [name, css] of Object.entries(map)) {
    const r = typeof css === 'string' ? await rect(page, css) : css;
    if (!r) {
      if (!quiet) console.warn(`  region ${name}: nothing visible for ${css}`);
      continue;
    }
    const x = Math.max(0, r[0]);
    const y = Math.max(0, r[1]);
    out[name] = [x, y, Math.min(W, r[0] + r[2]) - x, Math.min(H, r[1] + r[3]) - y];
  }
  return out;
}

/** The union of several rectangles. */
export function union(...rs: (Rect | null | undefined)[]): Rect {
  const list = rs.filter(Boolean) as Rect[];
  const x0 = Math.min(...list.map((r) => r[0]));
  const y0 = Math.min(...list.map((r) => r[1]));
  const x1 = Math.max(...list.map((r) => r[0] + r[2]));
  const y1 = Math.max(...list.map((r) => r[1] + r[3]));
  return [x0, y0, x1 - x0, y1 - y0];
}

// ───────────────────────────── manifest ─────────────────────────────

export interface Footage {
  name: string;
  kind: 'still' | 'seq';
  w: number;
  h: number;
  scale: number;
  fps?: number;
  frames?: number;
  about: string;
  regions?: Record<string, Rect>;
  file?: string;
}

const MANIFEST = path.join(OUT, 'app.manifest.json');

/** Adds or replaces one entry in app.manifest.json, kept in the shot list's order by name. */
export async function record(f: Footage) {
  let list: Footage[] = [];
  try {
    list = JSON.parse(readFileSync(MANIFEST, 'utf8'));
  } catch {
    list = [];
  }
  list = list.filter((x) => x.name !== f.name);
  list.push(f);
  list.sort((a, b) => a.name.localeCompare(b.name));
  writeFileSync(MANIFEST, JSON.stringify(list, null, 2) + '\n');
  console.log(`  manifest: ${f.name} (${f.kind}${f.frames ? `, ${f.frames} frames` : ''})`);
}

// ───────────────────────────── stills ─────────────────────────────

export async function still(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, animations: 'allow', caret: 'initial' });
  return file;
}

// ───────────────────────────── sequences ─────────────────────────────

interface Frame {
  t: number;
  data: Buffer;
}

export class Recorder {
  private cdp?: CDPSession;
  frames: Frame[] = [];
  constructor(private page: Page) {}

  async start() {
    this.frames = [];
    this.cdp = await this.page.context().newCDPSession(this.page);
    const cdp = this.cdp;
    cdp.on('Page.screencastFrame', (f: any) => {
      this.frames.push({ t: f.metadata.timestamp * 1000, data: Buffer.from(f.data, 'base64') });
      cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: 4000, maxHeight: 4000, everyNthFrame: 1 });
  }

  async stop() {
    const cdp = this.cdp!;
    await cdp.send('Page.stopScreencast').catch(() => {});
    await sleep(150);
    await cdp.detach().catch(() => {});
    if (!this.frames.length) throw new Error('no frames were painted');
  }

  /**
   * Writes the span [from, to] (epoch ms, as Date.now(); default: all) resampled to `fps` by the frames' own
   * timestamps: each output frame is the newest painted frame at or before its time. At most `maxS` seconds.
   */
  cut(name: string, o: { from?: number; to?: number; fps?: number; maxS?: number } = {}) {
    const frames = this.frames;
    const fps = o.fps ?? 30;
    const t0 = Math.max(o.from ?? frames[0].t, frames[0].t);
    const tEnd = Math.min(o.to ?? frames.at(-1)!.t + 1000 / fps, t0 + (o.maxS ?? 8) * 1000);
    const dir = path.join(OUT, name);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    let n = 0;
    let j = 0;
    let painted = 0;
    for (let t = t0; t < tEnd - 1; t += 1000 / fps) {
      while (j + 1 < frames.length && frames[j + 1].t <= t) j++;
      n++;
      writeFileSync(path.join(dir, `f${String(n).padStart(5, '0')}.jpg`), frames[j].data);
    }
    for (const f of frames) if (f.t >= t0 && f.t < tEnd) painted++;
    const span = (tEnd - t0) / 1000;
    console.log(`  ${name}: ${painted} painted frames in ${span.toFixed(2)} s (${(painted / Math.max(span, 0.001)).toFixed(1)}/s) → ${n} frames at ${fps} fps`);
    return n;
  }
}

/** An outline of the DOM under `css` (tag.class [x,y,w,h]) for finding selectors. */
export async function outline(page: Page, css = 'body', depth = 9) {
  return page.evaluate(
    ({ css, depth }) => {
      const out: string[] = [];
      const walk = (el: Element, d: number) => {
        if (d > depth) return;
        const r = el.getBoundingClientRect();
        if (r.width > 4 && r.height > 4) {
          const cls = typeof (el as HTMLElement).className === 'string' ? (el as HTMLElement).className.split(' ').filter(Boolean).slice(0, 4).join('.') : '';
          const label = el.getAttribute('aria-label') ?? '';
          const text = el.children.length === 0 ? (el.textContent ?? '').trim().slice(0, 40) : '';
          out.push(`${'  '.repeat(d)}${el.tagName.toLowerCase()}${cls ? '.' + cls : ''}${label ? ` "${label}"` : ''} [${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(r.height)}]${text ? ' ' + text : ''}`);
        }
        for (const c of Array.from(el.children)) walk(c, d + 1);
      };
      const root = document.querySelector(css);
      if (root) walk(root, 0);
      return out.join('\n');
    },
    { css, depth },
  );
}

// ───────────────────────────── sheets ─────────────────────────────

/** A contact sheet of a sequence (every k-th frame) or a downscaled copy of a still, for looking. */
export function sheet(name: string, every = 15) {
  const dir = path.join(SCRATCH, 'sheets');
  mkdirSync(dir, { recursive: true });
  const seq = path.join(OUT, name);
  if (existsSync(seq) && readdirSync(seq).length) {
    const n = readdirSync(seq).length;
    const count = Math.ceil(n / every);
    const cols = 4;
    const rows = Math.ceil(count / cols);
    spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', path.join(seq, 'f%05d.jpg'), '-vf', `select='not(mod(n\\,${every}))',scale=720:-1,tile=${cols}x${rows}`, '-frames:v', '1', path.join(dir, `${name}.jpg`)]);
  } else {
    spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', path.join(OUT, `${name}.png`), '-vf', 'scale=1440:-1', path.join(dir, `${name}.jpg`)]);
  }
  return path.join(dir, `${name}.jpg`);
}

export { sleep };
