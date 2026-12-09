/**
 * capture-app: the app's footage for the launch film (design/SHOTS.md, the `app-*` rows).
 *
 *   flock /tmp/claude-0/s/651551482268/scratchpad/heavy.lock node_modules/.bin/tsx apps/launch-film/scripts/capture/app-capture.ts <group>
 *
 * Groups (each starts its own server and browser on a fresh throwaway profile, a few minutes each):
 *   main      app-home, app-type, app-send, app-turn, app-done, app-models, app-rail
 * More groups are in app-montage.ts. Writes stills and frame folders named app-... into public/footage, and app.manifest.json.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { freshProfile, H, openBrowser, record, Recorder, regions, SCRATCH, sheet, sleep, startApp, still, union, W } from './rig';
import { activeId, allowAll, evalJs, look, sampleProjects, SCALE, seedSidebar, setHome, waitCheck, waitIdle } from './app-lib';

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
    // The live line moves down as the turn grows: the first reading frames the early cut, the last the end.
    let earlyRegions: Record<string, [number, number, number, number]> = {};
    let liveRegions: Record<string, [number, number, number, number]> = {};
    const liveSel = { timeline: '.session .tl-content', live: '.tl-work[data-live] .work-head' };
    for (let i = 0; i < 6; i++) {
      await sleep(400);
      const r = await regions(page, liveSel, true);
      if (r.live && !earlyRegions.live) earlyRegions = r;
    }
    const idle = waitIdle(app.app, id, 180_000);
    let resting = false;
    idle.then(() => (resting = true), () => (resting = true));
    while (!resting) {
      const r = await regions(page, liveSel, true);
      if (r.live) liveRegions = r;
      await sleep(300);
    }
    await idle;
    const turnEnd = Date.now();
    stopAllow();
    await sleep(1200);
    // Where the turn ends up: the Worked line and the answer (the last frames of app-turn).
    const ended = await regions(page, { worked: '.work-head, .turn-line', answer: '.tg .md, .tg .tl-text, .tg .text' }, true);
    await sleep(800);
    await rec.stop();
    const nType = rec.cut('app-type', { from: typeFrom - 200, to: typeTo, maxS: 4 });
    const nSend = rec.cut('app-send', { from: sendFrom, to: sendTo, maxS: 4 });
    const nTurn = rec.cut('app-turn', { from: turnEnd - 6500, to: turnEnd + 1500, maxS: 8 });
    const nEarly = rec.cut('app-turn-early', { from: sendTo, maxS: 8 });
    await record({ name: 'app-type', kind: 'seq', w: W, h: H, scale: SCALE, fps: 30, frames: nType, about: `Typing "${PROMPT}" into the composer on home (Demo agent as Claude Code, relay-api).`, regions: { composer: composerTyped.composer } });
    await record({ name: 'app-send', kind: 'seq', w: W, h: H, scale: SCALE, fps: 30, frames: nSend, about: 'The send: the signal leaves the key, home hands over to the chat, the live line says Thinking.', regions: composerTyped });
    await record({ name: 'app-turn', kind: 'seq', w: W, h: H, scale: SCALE, fps: 30, frames: nTurn, about: 'The last 6.5 s of a live turn (Demo agent as Claude Code refactoring session expiry) and its end: the live line, checkpoints, everything gathering into the Worked line and the answer.', regions: { ...liveRegions, ...ended } });
    await record({ name: 'app-turn-early', kind: 'seq', w: W, h: H, scale: SCALE, fps: 30, frames: nEarly, about: 'The first 8 s of the same turn after the send: thinking, the reply under the message, the first checkpoint, the first checkpoint closing.', regions: earlyRegions });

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

    // app-m-check: "Check with Codex" under the finished turn, the other agent's findings.
    await page.locator('.turn-line button', { hasText: 'Check with Codex' }).first().click();
    await sleep(1200);
    await waitCheck(app.app, id);
    await sleep(1800);
    await look(page, 'check', '.tl-content', 14);
    const check = await regions(page, { focus: '.tg .agent:has(.check-findings), .tg .agent', findings: '.check-findings' });
    await still(page, 'app-m-check');
    await record({ name: 'app-m-check', kind: 'still', w: W, h: H, scale: SCALE, about: 'Check with Codex: the other agent (Demo as Codex) reviewed the turn\'s changes read-only; its findings under the turn, ready for the composer.', regions: check });

    // app-rail: the side panel on Changes with a diff (the Demo's edits, written to the sample project).
    await evalJs(page, "localStorage.setItem('sable.rail.w', '520'); document.querySelector('.app').style.setProperty('--rail-w', '520px'); sable.actions.showRailTab('changes')");
    await sleep(1200);
    await page.locator('.ch-row').first().click();
    await sleep(1500);
    await look(page, 'rail');
    const rail = await regions(page, { rail: 'aside.app-rail', diff: 'aside.app-rail .dv' });
    await still(page, 'app-rail');
    await record({ name: 'app-rail', kind: 'still', w: W, h: H, scale: SCALE, about: 'The side panel on Changes: the two files the turn changed in relay-api, src/auth/middleware.ts open on its diff.', regions: rail });

    // app-m-review: two comments on diff lines, gathered in the review bar above the composer.
    const comment = async (i: number, j: number, text: string) => {
      const g1 = page.locator(`aside.app-rail .dv-row[data-i="${i}"] .dv-gutter`).first();
      const g2 = page.locator(`aside.app-rail .dv-row[data-i="${j}"] .dv-gutter`).first();
      const b1 = await g1.boundingBox();
      const b2 = await g2.boundingBox();
      if (!b1 || !b2) throw new Error(`no diff row ${i} or ${j}`);
      await page.mouse.move(b1.x + b1.width / 2, b1.y + b1.height / 2);
      await page.mouse.down();
      await page.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2, { steps: 4 });
      await page.mouse.up();
      await sleep(500);
      await page.locator('.rv-field').first().fill(text);
      await sleep(200);
      await page.locator('.rv-submit').first().click();
      await sleep(700);
    };
    const rows = (await evalJs(page, "return [...document.querySelectorAll('aside.app-rail .dv-row')].map((r) => [r.dataset.i, r.className, r.textContent.slice(0, 60)])")) as [string, string, string][];
    writeFileSync(path.join(SCRATCH, 'look', 'diff-rows.json'), JSON.stringify(rows, null, 1));
    const added = rows.filter((r) => /add|ins/.test(r[1]));
    const removed = rows.filter((r) => /del|rem/.test(r[1]));
    await comment(Number((removed[0] ?? rows[3])[0]), Number((removed[1] ?? removed[0] ?? rows[3])[0]), 'Keep the 401 body the same shape as before, clients parse it.');
    await comment(Number((added.at(-1) ?? rows[8])[0]), Number((added.at(-1) ?? rows[8])[0]), 'Name the reason in the log line too.');
    await sleep(1000);
    await look(page, 'review');
    const review = await regions(page, { diff: 'aside.app-rail .dv', bar: '.us-slot .us, .us-slot', comments: 'aside.app-rail .rv-note' });
    review.focus = union(review.diff, review.bar);
    await still(page, 'app-m-review');
    await record({ name: 'app-m-review', kind: 'still', w: W, h: H, scale: SCALE, about: 'Review comments: two comments on lines of the diff in the Changes tab, gathered in the review bar above the composer, to go as one message.', regions: review });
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
for (const n of ['app-home', 'app-type', 'app-send', 'app-turn', 'app-turn-early', 'app-done', 'app-models', 'app-rail', 'app-m-check', 'app-m-review']) sheet(n);
process.exit(0);
