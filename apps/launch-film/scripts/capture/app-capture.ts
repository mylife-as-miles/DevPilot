/**
 * capture-app: the app's footage for the launch film (design/SHOTS.md, the `app-*` rows).
 *
 *   flock /tmp/claude-0/s/651551482268/scratchpad/heavy.lock node_modules/.bin/tsx apps/launch-film/scripts/capture/app-capture.ts <group>
 *
 * Groups (each starts its own server and browser on a fresh throwaway profile, a few minutes each):
 *   main      app-home, app-type, app-send, app-turn, app-done, app-models, app-rail
 * More groups are in app-montage.ts. Writes stills and frame folders named app-... into public/footage, and app.manifest.json.
 */
import path from 'node:path';
import { freshProfile, H, openBrowser, record, Recorder, regions, sheet, sleep, startApp, still, union, W } from './rig';
import { activeId, allowAll, evalJs, look, sampleProjects, SCALE, seedSidebar, setHome, waitIdle } from './app-lib';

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
    await setHome(page, dirs.api, 'claude', 'acceptEdits');
    await sleep(2500);
    await look(page, 'home');

    // app-home: the field, the composer, the sidebar.
    const home = await regions(page, {
      composer: '.home .cmp-card',
      sidebar: 'aside.app-side',
      send: '.home .cmp-keys',
      mark: '.home-mark',
    });
    await still(page, 'app-home');
    await record({ name: 'app-home', kind: 'still', w: W, h: H, scale: SCALE, about: 'Home: the dither field, the composer on relay-api, the sidebar with a project of two folders and a few chats (Demo agent as Claude Code and Codex).', regions: home });

    // app-type → app-send → app-turn: one recording, cut by time.
    const rec = new Recorder(page);
    await rec.start();
    await sleep(400);
    const field = page.locator('.home textarea.cmp-input:not(.cmp-mirror)').first();
    await field.click();
    const typeFrom = Date.now();
    await page.keyboard.type(PROMPT, { delay: 42 });
    await sleep(500);
    const typeTo = Date.now();
    const composerTyped = await regions(page, { composer: '.home .cmp-card', send: '.home .cmp-keys' });
    const sendFrom = Date.now() - 300;
    app.setSpeed(0.6);
    await page.keyboard.press('Enter');
    let stopAllow = () => {};
    void (async () => {
      for (let i = 0; i < 40; i++) {
        const sid = await activeId(page).catch(() => '');
        if (sid) {
          stopAllow = allowAll(app.app, sid);
          return;
        }
        await sleep(100);
      }
    })();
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

    const id = await activeId(page);
    await waitIdle(app.app, id, 180_000);
    stopAllow();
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
