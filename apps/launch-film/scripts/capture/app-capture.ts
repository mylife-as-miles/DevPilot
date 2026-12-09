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

const PROMPT = 'Refactor session expiry and test it';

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
    let id = '';
    for (let i = 0; i < 50 && !id; i++) {
      id = await activeId(page).catch(() => '');
      if (!id) await sleep(100);
    }
    const stopAllow = allowAll(app.app, id);
    await sleep(3200);
    const sendTo = Date.now();
    let liveRegions: Record<string, [number, number, number, number]> = {};
    for (let i = 0; i < 12; i++) {
      await sleep(500);
      const r = await regions(page, { timeline: '.tl-scroll', live: '.tail' });
      if (r.live) liveRegions = r;
    }
    await waitIdle(app.app, id, 180_000);
    const turnEnd = Date.now();
    stopAllow();
    await sleep(2000);
    await rec.stop();
    const nType = rec.cut('app-type', { from: typeFrom - 200, to: typeTo, maxS: 4 });
    const nSend = rec.cut('app-send', { from: sendFrom, to: sendTo, maxS: 4 });
    const nTurn = rec.cut('app-turn', { from: turnEnd - 6500, to: turnEnd + 1500, maxS: 8 });
    const nEarly = rec.cut('app-turn-early', { from: sendTo, maxS: 8 });
    await record({ name: 'app-type', kind: 'seq', w: W, h: H, scale: SCALE, fps: 30, frames: nType, about: `Typing "${PROMPT}" into the composer on home (Demo agent as Claude Code, relay-api).`, regions: { composer: composerTyped.composer } });
    await record({ name: 'app-send', kind: 'seq', w: W, h: H, scale: SCALE, fps: 30, frames: nSend, about: 'The send: the signal leaves the key, home hands over to the chat, the live line says Thinking.', regions: composerTyped });
    await record({ name: 'app-turn', kind: 'seq', w: W, h: H, scale: SCALE, fps: 30, frames: nTurn, about: 'The last 6.5 s of a live turn (Demo agent as Claude Code refactoring session expiry) and its end: the live line, checkpoints, everything gathering into the Worked line and the answer.', regions: liveRegions });
    await record({ name: 'app-turn-early', kind: 'seq', w: W, h: H, scale: SCALE, fps: 30, frames: nEarly, about: 'The first 8 s of the same turn after the send: thinking, the reply under the message, the first checkpoint, an edit permission card answered.', regions: liveRegions });

    await sleep(1500);
    await look(page, 'done');
    const done = await regions(page, {
      worked: '.work-head, .turn-line',
      answer: '.tg .md, .tg .tl-text, .tg .text',
      acts: '.acts, .turn-acts, .tl-acts',
    });
    await still(page, 'app-done');
    await record({ name: 'app-done', kind: 'still', w: W, h: H, scale: SCALE, about: 'The finished turn: "Worked 17s · 9 steps" with 2 files +42 -12, the answer, the acts row with Check with Codex.', regions: done });

    // app-models: the model and effort panel.
    await page.locator('.cmp-bar button:has(.ph-name)').first().click();
    await sleep(900);
    await look(page, 'models');
    const models = await regions(page, { panel: '.pop.mx', phrase: '.cmp-bar button:has(.ph-name)' });
    await still(page, 'app-models');
    await record({ name: 'app-models', kind: 'still', w: W, h: H, scale: SCALE, about: 'The composer\'s model panel: effort slider, speeds, both agents\' models (the Demo\'s: Demo Large, Deep, Fast, Mini under Claude Code; Demo Deep, Fast under Codex).', regions: models });
    await page.keyboard.press('Escape');
    await sleep(500);

    // app-rail: the side panel on Changes with a diff.
    await evalJs(page, "sable.actions.showRailTab('changes')");
    await sleep(1500);
    await look(page, 'rail');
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
