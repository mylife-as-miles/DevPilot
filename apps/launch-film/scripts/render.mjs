#!/usr/bin/env node
/**
 * Renders the launch film frame by frame: the page in film mode draws any instant (`await FILM.frame(t)`), every
 * frame is taken and piped to ffmpeg, and the score (audio/out/mix.wav, mastered by the sound tools) is muxed in.
 *
 *   node scripts/render.mjs [--from 0] [--to <end>] [--fps 30] [--out out/launch.mp4] [--audio on|off]
 *   node scripts/render.mjs --stills 3,14.5,44 [--dir out/stills]     single frames as PNG, for reviews
 *
 * Starts its own Vite server (or --url http://127.0.0.1:5192/). Needs ffmpeg and Chromium (CHROME=<path>,
 * /opt/pw-browsers/chromium, or an installed Chrome or Edge). One render at a time on this machine: wrap it in the
 * heavy-job lock (see design/TEAM.md).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const opts = { from: '0', to: '', fps: '', out: 'out/launch.mp4', audio: 'on', url: '', stills: '', dir: 'out/stills', crf: '16' };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const k = argv[i].replace(/^--/, '');
  if (!(k in opts)) {
    console.error(`Unknown option --${k}. Options: ${Object.keys(opts).map((o) => `--${o}`).join(' ')}`);
    process.exit(2);
  }
  opts[k] = argv[++i] ?? '';
}

function browserPath() {
  if (process.env.CHROME) return process.env.CHROME;
  return ['/opt/pw-browsers/chromium', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe']
    .find((p) => existsSync(p));
}

let server;
let url = opts.url;
if (!url) {
  const { createServer } = await import('vite');
  // No HMR and no watching: the scene agents edit while a render runs, and a reload mid-render loses it.
  server = await createServer({ root, logLevel: 'error', server: { port: 0, strictPort: false, hmr: false, watch: null } });
  await server.listen();
  url = `http://127.0.0.1:${server.httpServer.address().port}/`;
}
url += (url.includes('?') ? '&' : '?') + 'film';

const exe = browserPath();
const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}), args: ['--force-color-profile=srgb'] });
let ff;
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.FILM?.ready, null, { timeout: 60_000 });
  const { dur, fps: filmFps } = await page.evaluate(() => ({ dur: window.FILM.dur, fps: window.FILM.fps }));
  const fps = Number(opts.fps) || filmFps;
  const stage = page.locator('.stage');

  if (opts.stills) {
    const dir = path.resolve(root, opts.dir);
    mkdirSync(dir, { recursive: true });
    for (const t of opts.stills.split(',').map(Number)) {
      await page.evaluate((t) => window.FILM.frame(t), t);
      const file = path.join(dir, `t${t.toFixed(2).padStart(6, '0')}.png`);
      await stage.screenshot({ path: file });
      console.log(file);
    }
  } else {
    const t0 = Number(opts.from) || 0;
    const t1 = opts.to ? Math.min(Number(opts.to), dur) : dur;
    const count = Math.max(1, Math.round((t1 - t0) * fps));
    const outFile = path.resolve(root, opts.out);
    mkdirSync(path.dirname(outFile), { recursive: true });
    const mix = path.join(root, 'audio/out/mix.wav');
    const withAudio = opts.audio !== 'off' && existsSync(mix);
    const picture = withAudio ? outFile.replace(/(\.\w+)?$/, '.picture$1') : outFile;
    console.log(`Film ${dur} s · ${t0}–${t1} s · ${count} frames at ${fps} fps${withAudio ? ' · with audio/out/mix.wav' : ''}`);
    ff = spawn(process.env.FFMPEG || 'ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-i', '-',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', opts.crf, '-preset', 'medium', '-movflags', '+faststart', picture], { stdio: ['pipe', 'inherit', 'inherit'] });
    const done = new Promise((res, rej) => {
      ff.on('error', rej);
      ff.on('close', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg exited with ${c}`))));
    });
    const started = Date.now();
    for (let i = 0; i < count; i++) {
      await page.evaluate((t) => window.FILM.frame(t), t0 + i / fps);
      const png = await stage.screenshot({ type: 'png' });
      if (!ff.stdin.write(png)) await new Promise((r) => ff.stdin.once('drain', r));
      if (i % fps === 0) process.stdout.write(`\r  ${i}/${count}`);
    }
    ff.stdin.end();
    await done;
    process.stdout.write(`\r  ${count}/${count}\n`);
    if (withAudio) {
      // the mix is mastered already (audio tools): cut to the rendered span and muxed, never normalised here
      const len = count / fps;
      const mux = spawn(process.env.FFMPEG || 'ffmpeg', ['-y', '-loglevel', 'error', '-i', picture, '-ss', String(t0), '-t', String(len), '-i', mix,
        '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart', outFile], { stdio: 'inherit' });
      await new Promise((res, rej) => mux.on('close', (c) => (c === 0 ? res() : rej(new Error(`mux exited with ${c}`)))));
      rmSync(picture);
    }
    console.log(`Wrote ${path.relative(process.cwd(), outFile)} in ${((Date.now() - started) / 1000).toFixed(0)} s.`);
  }
  if (errors.length) console.warn(`The page reported:\n  ${errors.join('\n  ')}`);
} catch (e) {
  ff?.kill();
  throw e;
} finally {
  await browser.close();
  await server?.close();
}
