/**
 * The montage's app shots (`app-m-<id>`), each a still or a short sequence with a measured `focus`
 * region, made against the dev server on a throwaway profile with the Demo agent standing in for
 * Claude Code and Codex (see app-capture.ts and rig.ts).
 *
 *   cd <repo> && flock /tmp/claude-0/s/651551482268/scratchpad/heavy.lock \
 *     node_modules/.bin/tsx apps/launch-film/scripts/capture/app-montage.ts desk
 *
 * Groups: desk, work, lanes, web (each on its own profile and port).
 */
import { SCALE, activeId, allowAll, evalJs, look, openChat, sampleProjects, seedChat, seedSidebar, setHome, startChat, until, waitIdle } from './app-lib';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { H, Recorder, W, freshProfile, openBrowser, record, regions, sheet, sleep, startApp, still, union, type Rect, type Running, type Shooter } from './rig';

type Ctx = { app: Running; page: Shooter['page']; shot: Shooter; dirs: { api: string; web: string; docs: string }; sable: string };

/** The person's own look for app-m-customize: a warmer ink for the window's body and its sheets. */
const STYLES = `/* A warmer ink */\n:root {\n  --shell: #2a1d14;\n  --sheet: #170f0a;\n}\n`;

async function setup(name: string, port: number, o: { seed?: boolean } = {}): Promise<Ctx> {
  const p = freshProfile(name);
  const dirs = await sampleProjects(p);
  const app = await startApp(p, { port, speed: 1 });
  if (o.seed !== false) await seedSidebar(app, dirs);
  const shot = await openBrowser(app.url, { scale: SCALE });
  return { app, page: shot.page, shot, dirs, sable: p.sable };
}

const settle = (ms = 900) => sleep(ms);

/** One still with its regions; `focus` is required. */
async function stillShot(c: Ctx, name: string, about: string, map: Record<string, string | Rect>) {
  const r = await regions(c.page, map);
  if (!r.focus) console.warn(`  ${name}: no focus region`);
  await still(c.page, name);
  await record({ name, kind: 'still', w: W, h: H, scale: SCALE, about, regions: r });
  return r;
}

// ───────────────────────────── desk: widget, navigator, triage, spare, accounts, usage, customize, phone ─────────────────────────────

async function desk() {
  const c = await setup('desk', 5284);
  const { app, page, dirs } = c;
  try {
    // app-m-widget: the seeded chat whose answer is a chart widget.
    const chats = (await evalJs(page, `return Object.values(sable.store.getState().sessions).map(s => ({ id: s.id, title: s.title }));`)) as { id: string; title: string }[];
    const chart = chats.find((s) => /p95/.test(s.title))!;
    await openChat(page, chart.id);
    await until(page, `document.querySelector('.gw-iframe')`);
    await sleep(2500);
    await look(page, 'widget', '.session .tl-content', 9);
    await stillShot(c, 'app-m-widget', 'A widget in an answer: the Demo agent (as Codex) charts p95 latency by route; the chart is the widget the agent drew, live in its sandboxed frame.', { focus: '.session .gw-box, .session .gw-iframe' });

    // app-m-navigator: a long chat of many prompts, the rail at the conversation's edge and its index open.
    app.setSpeed(0);
    const prompts = [
      'Search the docs for how rate limits are set',
      'Make a table of every route and its auth rule',
      'Search the web for the SameSite cookie defaults',
      'Draw the session lifecycle as a diagram',
      'Search the docs for the webhook signing secret',
      'Write the auth flow up as markdown',
      'Make a table of error codes and their status',
      'Search the docs for token refresh timing',
      'Draw the retry backoff as a diagram',
      'Search the documentation for admin roles',
      'Make a table of the session fields',
      'Search the docs for log retention',
    ];
    const navId = await seedChat(app.app, { provider: 'claude', cwd: dirs.docs, title: 'Handbook questions', text: prompts[0] });
    for (const t of prompts.slice(1)) {
      await app.app.call('session.send', { sessionId: navId, text: t });
      await waitIdle(app.app, navId);
    }
    app.setSpeed(1);
    await openChat(page, navId);
    await until(page, `document.querySelector('.session .nav')`);
    await sleep(1200);
    await page.mouse.move(900, 400);
    await page.keyboard.press('Control+g');
    await until(page, `document.querySelector('.nav-index')`, 4000);
    await sleep(700);
    await look(page, 'navigator', '.session', 8);
    await stillShot(c, 'app-m-navigator', 'The navigator of a long chat: the rail at the conversation\'s right edge and its index of every prompt (Ctrl+G), the one in view marked.', {
      focus: union(...(await Promise.all(['.session .nav', '.nav-index'].map((s) => regions(page, { r: s }, true).then((x) => x.r))))),
      rail: '.session .nav',
      index: '.nav-index',
    });
    await page.keyboard.press('Escape');
    await sleep(400);

    // app-m-triage: three chats waiting on the person at once (permissions and a question), the deck over them.
    const waiting = [
      await startChat(app.app, { provider: 'claude', cwd: dirs.web, title: 'Build script cleanup', text: 'Refactor the build script and run it', mode: 'default' }),
      await startChat(app.app, { provider: 'codex', cwd: dirs.docs, title: 'Retry policy page', text: 'Ask me which retry policy the handbook should document', mode: 'default' }),
      await startChat(app.app, { provider: 'claude', cwd: dirs.api, title: 'Token refresh', text: 'Fix the token refresh and test it', mode: 'default' }),
    ];
    const asks = async () => {
      let n = 0;
      for (const id of waiting) {
        const s = await app.app.call('session.snapshot', { sessionId: id, peek: true });
        if ((s.permissions?.length ?? 0) + (s.questions?.length ?? 0) > 0) n++;
      }
      return n;
    };
    for (let i = 0; i < 120 && (await asks()) < waiting.length; i++) await sleep(250);
    console.log(`  triage: ${await asks()} of ${waiting.length} chats waiting`);
    await evalJs(page, `sable.actions.openSession(${JSON.stringify(chart.id)});`);
    await sleep(800);
    await evalJs(page, `sable.store.getState().setUi({ triageOpen: true });`);
    await until(page, `document.querySelector('.tri-card')`, 5000);
    await sleep(1200);
    await look(page, 'triage', '.tri', 8);
    await stillShot(c, 'app-m-triage', 'The triage deck: every permission and question waiting across chats (Demo agent as Claude Code and Codex) as one stack of cards, answered by key.', { focus: '.tri-stack', card: '.tri-card' });
    await page.keyboard.press('Escape');
    await sleep(500);
    for (const id of waiting) await app.app.call('session.interrupt', { sessionId: id }).catch(() => {});

    // app-m-spare: /spare holds a message in the queue until quota would otherwise expire unused.
    const docsChat = chats.find((s) => /Webhook/.test(s.title))!;
    await openChat(page, docsChat.id);
    const field = page.locator('.dock textarea.cmp-input:not(.cmp-mirror)').first();
    await field.click();
    await page.keyboard.type('/spare Proofread every page of the handbook', { delay: 18 });
    await sleep(300);
    await page.keyboard.press('Enter');
    await sleep(400);
    await page.keyboard.press('Enter').catch(() => {});
    await sleep(1500);
    await look(page, 'spare', '.dock', 10);
    {
      const r = await regions(page, { strip: '.dock .us-slot', tray: '.dock .cq', composer: '.dock .cmp-card' }, true);
      await stillShot(c, 'app-m-spare', '/spare: a message held in the queue with its hand mark until an account has weekly quota that would otherwise expire unused (Demo agent as Claude Code).', {
        focus: union(r.strip, r.tray, r.composer),
        ...r,
      });
    }

    // Two more accounts of the same agent (made-up Demo people), read once by Settings › Usage.
    for (const label of ['Work', 'Side project']) {
      const res = await app.app.call('account.add', { provider: 'claude', label });
      await app.app.call('auth.login', { provider: 'claude', accountId: res.account.id });
      await sleep(3000);
    }
    await setHome(page, dirs.api, 'claude');
    await sleep(800);

    // app-m-usage: Settings › Usage, every account's windows.
    await evalJs(page, `sable.actions.openSettings('usage');`);
    await until(page, `[...document.querySelectorAll('.ulx-account')].length >= 4 && ![...document.querySelectorAll('.ulx-account')].some(e => /not read/.test(e.getAttribute('aria-label') || ''))`, 8000);
    await sleep(2500);
    await page.mouse.move(1300, 850);
    await look(page, 'usage', '[role=dialog]', 10);
    await stillShot(c, 'app-m-usage', 'Limits in view: Settings › Usage, every account\'s 5-hour and weekly windows with their use and resets (made-up Demo accounts under the Claude Code and Codex marks). The Activity card below reads empty: the Demo writes no transcripts to count.', { focus: '.ulx.card', dialog: '[role=dialog]' });
    await page.keyboard.press('Escape');
    await sleep(700);

    // app-m-accounts: the switcher's menu, the pointer on another account with its limits beside.
    await page.click('button.acs-trigger');
    await sleep(900);
    await page.hover('.acs-row:has-text("Side project")').catch(() => {});
    await sleep(900);
    await look(page, 'accounts', 'body', 14);
    {
      const r = await regions(page, { menu: '.pop.acs-pop', trigger: 'button.acs-trigger' }, true);
      const beside = await regions(page, { limits: '.pop:not(.acs-pop)' }, true);
      await stillShot(c, 'app-m-accounts', 'Several accounts of one agent (made-up Demo accounts under the Claude Code mark): the switcher\'s menu with each account\'s 5-hour and weekly use, the pointed-at account\'s limits beside it.', { focus: union(r.menu, r.trigger, beside.limits), ...r, ...beside });
    }
    await page.keyboard.press('Escape');
    await sleep(500);

    // app-m-customize: the person's own stylesheet saved while Settings › Customize is open; it applies at once.
    await evalJs(page, `sable.actions.openSettings('customize');`);
    await sleep(1500);
    await page.mouse.move(1300, 850);
    {
      const rec = new Recorder(page);
      await rec.start();
      await sleep(900);
      const at = Date.now();
      mkdirSync(path.join(c.sable, 'custom'), { recursive: true });
      writeFileSync(path.join(c.sable, 'custom', 'styles.css'), STYLES);
      await sleep(1100);
      await look(page, 'customize', '[role=dialog]', 10);
      const dialog = await regions(page, { dialog: '[role=dialog]' }, true);
      await page.keyboard.press('Escape');
      await sleep(1500);
      await rec.stop();
      const n = rec.cut('app-m-customize', { from: at - 500, to: at + 2500, maxS: 3 });
      const r = await regions(page, { sidebar: 'aside.app-side', stage: '.stage' }, true);
      await record({ name: 'app-m-customize', kind: 'seq', w: W, h: H, scale: SCALE, fps: 30, frames: n, about: 'Customize the look: Settings › Customize as the person\'s own stylesheet (a warmer ink, written to ~/.sable/custom/styles.css) is saved; the app takes it at once, no reload, and the dialog closes onto the restyled window. focus is the dialog (first 1.6 s), then the whole window.', regions: { focus: dialog.dialog!, ...r } });
      await still(page, 'app-m-customize-end');
      await record({ name: 'app-m-customize-end', kind: 'still', w: W, h: H, scale: SCALE, about: 'The window in the person\'s own warmer ink (Settings › Customize, ~/.sable/custom/styles.css).', regions: { focus: [0, 0, W, H], ...r } });
    }
    // Back to Devpilot's own look for what follows.
    rmSync(path.join(c.sable, 'custom', 'styles.css'), { force: true });
    await sleep(1200);
    await app.app.call('phone.setEnabled', { on: true }).catch((e: Error) => console.warn('  phone.setEnabled', e.message));
    await sleep(800);
    await app.app.call('phone.pair', {}).catch((e: Error) => console.warn('  phone.pair', e.message));
    await evalJs(page, `sable.actions.openSettings('phone');`);
    await sleep(1800);
    await look(page, 'phone', '[role=dialog]', 12);
    await stillShot(c, 'app-m-phone', 'Phone remote (fallback: the phone app\'s web build cannot be built here): Settings › Phone with phone access on and the one-time pairing code.', { focus: '.phone-pair, [role=dialog]', qr: '.phone-qr' });
    await app.app.call('phone.pair', { cancel: true }).catch(() => {});
    await app.app.call('phone.setEnabled', { on: false }).catch(() => {});
  } finally {
    console.log('errors', c.shot.errors.slice(0, 8));
    await c.shot.browser.close();
    await app.close();
  }
}

// ───────────────────────────── work: subagents, tracked, steer, away, stopall ─────────────────────────────

async function work() {
  const c = await setup('work', 5285);
  const { app, page, dirs } = c;
  const railWide = async (w = 440) => {
    await evalJs(page, `localStorage.setItem('sable.rail.w', '${w}'); document.querySelector('.app')?.style.setProperty('--rail-w', '${w}px');`);
  };
  try {
    await setHome(page, dirs.api, 'claude', 'bypassPermissions');
    await sleep(1500);
    // The away ledger as it stands now, with every seeded chat at rest: the base the report is read against.
    await page.mouse.move(700, 300);
    await sleep(300);
    await page.mouse.move(720, 320);
    await sleep(600);
    const ledger0 = (await evalJs(page, `return JSON.parse(JSON.stringify(window.sableAway.getState().ledger));`)) as { lastTouch: number; base: Record<string, unknown> };
    console.log(`  away: base holds ${Object.keys(ledger0.base).length} chats`);

    // app-m-subagents: four agents at once, one of them delegated to the other agent (Codex).
    const crewId = await startChat(app.app, { provider: 'claude', cwd: dirs.api, title: 'Auth errors, four ways', text: 'Delegate the auth review to a crew, Codex included' });
    await openChat(page, crewId);
    await railWide(460);
    await evalJs(page, `sable.actions.showRailTab('agents');`);
    await sleep(4200);
    await look(page, 'subagents', 'body', 16);
    {
      const r = await regions(page, { rail: 'aside.app-rail', delegate: '.session .agent:has([class*=agent-task])', timeline: '.session .tl-content' }, true);
      await stillShot(c, 'app-m-subagents', 'Sub-agents across agents: the Demo agent (as Claude Code) runs four agents at once, one delegated to Codex with delegate_to_codex; the Agents tab lists who works now, each with its model and time.', { focus: union(r.timeline, r.rail), ...r });
    }
    await waitIdle(app.app, crewId, 120_000).catch(() => console.warn('  crew did not rest'));

    // app-m-tracked: a detached job the agent started and handed to Devpilot to watch (track_work).
    const trackId = await startChat(app.app, { provider: 'codex', cwd: dirs.web, title: 'Sign-in refresh fix', text: 'Start the fix as a tracked job and let it run' });
    await openChat(page, trackId);
    await waitIdle(app.app, trackId, 30_000);
    await evalJs(page, `sable.actions.showRailTab('agents');`);
    await sleep(5000);
    await look(page, 'tracked', 'body', 16);
    {
      const r = await regions(page, { rail: 'aside.app-rail .rail-body', tail: '.session .tail, .session .tl-tail', row: '.session .tl-content' }, true);
      await stillShot(c, 'app-m-tracked', 'Tracked work: the agent (Demo as Codex) started a detached job and handed it to Devpilot with track_work; the job is a real process. Its row, the chat\'s working line and the Agents tab say what runs now and its last log line.', { focus: union(r.row, r.rail), ...r });
    }

    // app-m-steer: a turn that runs long; one message queued (Enter), one steered (Ctrl+Enter).
    const steerId = await startChat(app.app, { provider: 'claude', cwd: dirs.docs, title: 'Error body audit', text: 'Audit the error bodies and send progress reports' });
    await openChat(page, steerId);
    await evalJs(page, `sable.store.getState().setUi({ railOpen: false });`).catch(() => {});
    await sleep(2500);
    const field = page.locator('.dock textarea.cmp-input:not(.cmp-mirror)').first();
    await field.click();
    await page.keyboard.type('Then add a test for the admin guard', { delay: 16 });
    await page.keyboard.press('Enter');
    await sleep(700);
    await page.keyboard.type('Keep the old body for one release', { delay: 16 });
    await page.keyboard.press('Control+Enter');
    await sleep(900);
    await look(page, 'steer', '.session', 14);
    {
      const r = await regions(page, { tray: '.dock .cq', steered: '.session .tg:last-of-type .user[data-steer], .session .user-card[data-steer]', composer: '.dock .cmp-card' }, true);
      const tl = await regions(page, { end: '.session .tl-content' }, true);
      const steerCard = r.steered ?? null;
      await stillShot(c, 'app-m-steer', 'Queued or steered: while a turn runs (Demo agent as Claude Code), Enter queued "Then add a test for the admin guard" in the tray, Ctrl+Enter steered "Keep the old body for one release", which waits at the turn\'s end.', {
        focus: union(r.tray, r.composer, steerCard ?? [r.composer![0], Math.max(0, r.composer![1] - 160), r.composer![2], 160]),
        ...r,
        ...(tl.end ? {} : {}),
      });
    }

    // A chat left waiting on the person, and one that ends in an error, for the away report.
    await startChat(app.app, { provider: 'claude', cwd: dirs.web, title: 'Release notes', text: 'Refactor the release notes script and run it', mode: 'default' });
    await startChat(app.app, { provider: 'codex', cwd: dirs.docs, title: 'Link checker', text: 'Run the link checker and fail hard on errors' });
    await app.app.call('session.send', { sessionId: (await evalJs(page, `return Object.values(sable.store.getState().sessions).find(s => /Auth flow/.test(s.title))?.id;`)) as string, text: 'Add the refresh flow to the markdown showcase' });
    await sleep(9000);

    // app-m-away: the clock of the last sign of presence moved back 7h 20m, the window reloaded, one move of the pointer.
    await setHome(page, dirs.api, 'claude');
    await sleep(1500);
    const away = { ...ledger0, lastTouch: Date.now() - (7 * 60 + 20) * 60_000 };
    await page.evaluate((v) => {
      localStorage.setItem('sable.away.v1', v);
      location.reload();
    }, JSON.stringify(away));
    await sleep(800);
    await page.waitForFunction(() => (window as any).sable?.store?.getState().ready, null, { timeout: 30_000 });
    await setHome(page, dirs.api, 'claude');
    await sleep(600);
    await page.mouse.move(600, 300);
    await page.mouse.move(640, 320);
    await until(page, `document.querySelector('.away')`, 6000);
    await sleep(1500);
    await page.mouse.move(1300, 120);
    await sleep(500);
    await look(page, 'away', '.home', 12);
    await stillShot(c, 'app-m-away', 'While you were away: home after the last sign of presence was moved 7h 20m back (the ledger\'s clock only; every row is what really happened in the chats since). Turns finished, files changed, a chat waiting on you in amber, one failed, one still working.', { focus: '.away', composer: '.home .cmp-card' });

    // app-m-stopall: three chats working; the palette's Stop all chats, armed, then confirmed; the strip with Resume.
    const busy = [
      await startChat(app.app, { provider: 'claude', cwd: dirs.api, title: 'Marathon refactor', text: 'Run the marathon refactor' }),
      await startChat(app.app, { provider: 'codex', cwd: dirs.web, title: 'Stress the client', text: 'Run a long stress pass on the client' }),
    ];
    await openChat(page, busy[0]);
    await sleep(2500);
    const rec = new Recorder(page);
    await rec.start();
    await page.keyboard.press('Control+k');
    await sleep(500);
    await page.keyboard.type('Stop all', { delay: 40 });
    await sleep(500);
    const armAt = Date.now();
    await page.keyboard.press('Enter');
    await sleep(1100);
    await look(page, 'stopall-armed', '[role=dialog]', 10);
    const pal = await regions(page, { palette: '[role=dialog]' }, true);
    await page.keyboard.press('Enter');
    await sleep(2200);
    await rec.stop();
    await look(page, 'stopall', 'body', 16);
    const n = rec.cut('app-m-stopall', { from: armAt - 1200, to: armAt + 3000, maxS: 3 });
    const r = await regions(page, { strip: '.dock .us-slot', sidebar: 'aside.app-side .side-list' }, true);
    await record({ name: 'app-m-stopall', kind: 'seq', w: W, h: H, scale: SCALE, fps: 30, frames: n, about: '"Stop all chats" in the palette: the first Enter arms it ("Stop N chats"), the second stops every chat that works; each stopped chat gets its pause mark in the sidebar and a Stopped strip with Resume (Demo agents as Claude Code and Codex).', regions: { focus: union(pal.palette, r.strip), ...pal, ...r } });
    await still(page, 'app-m-stopall-end');
    await record({ name: 'app-m-stopall-end', kind: 'still', w: W, h: H, scale: SCALE, about: 'After "Stop all chats": the Stopped strip with Resume and "Resume all" above the composer, the pause marks on the stopped chats\' rows.', regions: { focus: union(r.strip, r.sidebar), ...r } });
  } finally {
    console.log('errors', c.shot.errors.slice(0, 8));
    await c.shot.browser.close();
    await app.close();
  }
}

// ───────────────────────────── main ─────────────────────────────

const groups: Record<string, () => Promise<void>> = { desk, work };
const want = process.argv.slice(2);
for (const g of want.length ? want : Object.keys(groups)) {
  const t = Date.now();
  console.log(`[${g}]`);
  await groups[g]();
  console.log(`[${g}] ${Math.round((Date.now() - t) / 1000)} s`);
}
for (const n of ['app-m-widget', 'app-m-navigator', 'app-m-triage', 'app-m-spare', 'app-m-accounts', 'app-m-usage', 'app-m-customize', 'app-m-customize-end', 'app-m-phone', 'app-m-subagents', 'app-m-tracked', 'app-m-steer', 'app-m-away', 'app-m-stopall', 'app-m-stopall-end']) {
  try {
    sheet(n);
  } catch {
    /* not made in this run */
  }
}
process.exit(0);
