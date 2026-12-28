#!/usr/bin/env node
/**
 * Writes design/sync-story.json and design/sync-relate.json from the scenes themselves: the story's points from
 * `syncPoints()` in src/kit/story-plan.ts, the Relate part's from `window.SYNC_RELATE()` once every scene is built.
 * The mix (scripts/audio-mix.sh) and the captions (publish/make-srt.mjs) read these files: run this after any
 * change to a scene's times, then the mix and make-srt.
 *
 *   node apps/launch-film/scripts/dump-sync.mjs
 *
 * Starts its own Vite server and a headless Chromium (CHROME=<path> or /opt/pw-browsers/chromium). Short, but it is
 * a browser: on a shared machine run it under the heavy lock.
 */
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const exe = [process.env.CHROME, '/opt/pw-browsers/chromium'].find((p) => p && existsSync(p));
const { createServer } = await import('vite');
const server = await createServer({ root, logLevel: 'error', server: { port: 0, strictPort: false, hmr: false, watch: null } });
await server.listen();
const url = `http://127.0.0.1:${server.httpServer.address().port}/?film`;
const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) });
const line = (p) => JSON.stringify(p);
const write = (file, points) => {
  writeFileSync(path.join(root, 'design', file), `[\n${points.map((p) => `  ${line(p)}`).join(',\n')}\n]\n`);
  console.log(`design/${file}: ${points.length} points, ${points.filter((p) => p.kind === 'caption').length} captions`);
};
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.FILM?.ready, null, { timeout: 60_000 });
  const relate = await page.evaluate(() => window.SYNC_RELATE());
  const story = await page.evaluate(async () => (await import('/src/kit/story-plan.ts')).syncPoints());
  // every caption's words, as they land on the grid (src/kit/beat.ts): the score stomps on them
  const have = new Set(story.filter((p) => p.kind === 'word').map((p) => p.t));
  const words = (await page.evaluate(() => window.SYNC_WORDS?.() ?? [])).filter((t) => !have.has(t));
  story.push(...words.map((t) => ({ t, kind: 'word', about: 'a caption word lands on the beat' })));
  story.sort((a, b) => a.t - b.t || a.kind.localeCompare(b.kind));
  if (errors.length) console.warn('page errors:', errors.slice(0, 5));
  write('sync-story.json', story);
  write('sync-relate.json', relate);
} finally {
  await browser.close();
  await server.close();
}
