#!/usr/bin/env node
/**
 * Renders the hero's intro film to a video, frame by frame.
 *
 * The page runs in film mode (`?film`): nothing plays by itself and `window.FILM.renderAt(t)`
 * draws the frame at time t, so every frame is the same on every run. This script starts the
 * site with Vite, steps through the film at a fixed rate, takes each frame and pipes it to ffmpeg.
 *
 *   node scripts/film.mjs [--size 1920x1080] [--fps 30] [--scale 1] [--from 0] [--to <end>]
 *                         [--out out/intro.mp4] [--frames out/frames] [--url http://…/?film] [--sound on|off]
 *
 * Sound: when public/sound/sounds.json exists (audio/tools/sound.py finish) the video gets the intro's
 * soundtrack, mixed from the same cues the live page plays (`intro` in that file: the bed from its loop
 * point with its fades, each cue at its time and gain), then brought to -16 LUFS with a true peak of
 * -1.5 dBTP in two loudnorm passes. --sound off leaves the video silent.
 *
 * Needs ffmpeg on PATH (or FFMPEG=<path>) and a Chromium: CHROME=<path>, else Playwright's own,
 * else an installed Chrome or Edge. Output goes to out/, which git ignores.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

// ── options ──
const opts = { size: '1920x1080', fps: '30', scale: '1', from: '0', to: '', out: 'out/intro.mp4', frames: '', url: '', sound: 'on' };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const key = argv[i].replace(/^--/, '');
  if (!(key in opts)) {
    console.error(`Unknown option --${key}. Options: ${Object.keys(opts).map((k) => `--${k}`).join(' ')}`);
    process.exit(2);
  }
  opts[key] = argv[++i] ?? '';
}
const [width, height] = opts.size.split('x').map(Number);
const fps = Number(opts.fps);
const scale = Number(opts.scale);
if (!width || !height || !fps || !scale) {
  console.error('--size takes WxH, --fps and --scale take numbers.');
  process.exit(2);
}
const outFile = path.resolve(root, opts.out);
const framesDir = opts.frames ? path.resolve(root, opts.frames) : '';
const ffmpeg = process.env.FFMPEG || 'ffmpeg';
const soundIndex = path.join(root, 'public/sound/sounds.json');
const withSound = opts.sound !== 'off' && existsSync(soundIndex);
// the picture goes to a file of its own first when a soundtrack follows
const videoFile = withSound ? outFile.replace(/(\.\w+)?$/, '.picture$1') : outFile;

// ── the soundtrack: the intro's cues from sounds.json, mixed on the film's clock ──
function soundtrack(t0, t1, count, video) {
  const index = JSON.parse(readFileSync(soundIndex, 'utf8'));
  const file = (id) => path.join(root, 'public', index.sounds[id].url);
  const len = count / fps; // exactly as long as the picture, frame for frame
  const inputs = [];
  const chains = [];
  const bed = index.intro.bed;
  if (bed && index.sounds.bed?.loop) {
    const [a] = index.sounds.bed.loop;
    inputs.push('-ss', String(a + t0), '-i', file('bed'));
    const [fi0, fi1] = bed.fade_in ?? [0, 0];
    const [fo0, fo1] = bed.fade_out ?? [len, len];
    chains.push(`[${inputs.length / 4 - 1}:a]atrim=0:${len.toFixed(3)},asetpts=PTS-STARTPTS,volume=${bed.gain ?? 0}dB`
      + `,afade=t=in:st=${Math.max(0, fi0 - t0)}:d=${fi1 - fi0},afade=t=out:st=${Math.max(0, fo0 - t0)}:d=${fo1 - fo0}`);
  }
  for (const cue of index.intro.cues ?? []) {
    if (cue.t < t0 || cue.t > t1 || !index.sounds[cue.sound]) continue;
    inputs.push('-ss', '0', '-i', file(cue.sound));
    const ms = Math.round((cue.t - t0) * 1000);
    chains.push(`[${inputs.length / 4 - 1}:a]volume=${cue.gain ?? 0}dB,adelay=${ms}|${ms}`);
  }
  if (!chains.length) return false;
  const mix = chains.map((c, i) => `${c},aformat=sample_rates=48000:channel_layouts=stereo[s${i}]`).join(';')
    + `;${chains.map((_, i) => `[s${i}]`).join('')}amix=inputs=${chains.length}:normalize=0:duration=longest`
    + `,apad,atrim=0:${len.toFixed(3)}`;
  const target = 'I=-16:TP=-1.5:LRA=11';
  // pass one: measure the mix
  const probe = spawnSync(ffmpeg, ['-hide_banner', '-nostats', ...inputs, '-filter_complex',
    `${mix},loudnorm=${target}:print_format=json`, '-f', 'null', '-'], { encoding: 'utf8' });
  const m = JSON.parse(probe.stderr.slice(probe.stderr.lastIndexOf('{')));
  // pass two: the same mix, brought to the target in one linear gain, muxed with the picture
  const measured = `measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}`
    + `:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
  const run = spawnSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', video, ...inputs, '-filter_complex',
    mix.replace(/\[(\d+):a\]/g, (_, n) => `[${Number(n) + 1}:a]`) + `,loudnorm=${target}:${measured},aresample=48000[mix]`,
    '-map', '0:v', '-map', '[mix]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
    '-movflags', '+faststart', outFile], { stdio: 'inherit' });
  if (run.status !== 0) throw new Error(`ffmpeg could not mix the soundtrack (exit ${run.status})`);
  console.log(`Soundtrack: ${chains.length} layers, ${Number(m.input_i).toFixed(1)} LUFS measured, -16 LUFS out.`);
  return true;
}

// ── a browser ──
function browserPath() {
  if (process.env.CHROME) return process.env.CHROME;
  return [
    '/opt/pw-browsers/chromium',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((p) => existsSync(p));
}

// ── the site: the page's own URL, or a Vite server started for this run ──
let server;
let url = opts.url;
if (!url) {
  const { createServer } = await import('vite');
  server = await createServer({ root, logLevel: 'error', server: { port: 0, strictPort: false } });
  await server.listen();
  const addr = server.httpServer.address();
  url = `http://127.0.0.1:${addr.port}/?film`;
}
if (!/[?&]film\b/.test(url)) url += (url.includes('?') ? '&' : '?') + 'film';

const exe = browserPath();
const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) }).catch(async (e) => {
  // no path found and no bundled browser: try an installed Chrome
  if (exe) throw e;
  return chromium.launch({ headless: true, channel: 'chrome' });
});

let ff;
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.FILM && window.FILM.ready, null, { timeout: 30_000 });
  const dur = await page.evaluate(() => window.FILM.dur);
  const t0 = Number(opts.from) || 0;
  const t1 = opts.to ? Math.min(Number(opts.to), dur) : dur;
  const count = Math.max(1, Math.round((t1 - t0) * fps) + 1);
  console.log(`Film ${dur.toFixed(2)} s · rendering ${t0}–${t1.toFixed(2)} s · ${count} frames at ${fps} fps · ${width}x${height} @${scale}x`);

  mkdirSync(path.dirname(outFile), { recursive: true });
  if (framesDir) mkdirSync(framesDir, { recursive: true });
  ff = spawn(
    ffmpeg,
    ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-i', '-',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '17', '-preset', 'medium', '-movflags', '+faststart', videoFile],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  const ffDone = new Promise((res, rej) => {
    ff.on('error', rej);
    ff.on('close', (code) => (code === 0 ? res() : rej(new Error(`ffmpeg exited with ${code}`))));
  });

  const started = Date.now();
  for (let i = 0; i < count; i++) {
    const t = t0 + i / fps;
    // draw the frame, then wait for two animation frames so canvases and layout are on screen
    await page.evaluate(async (t) => {
      window.FILM.renderAt(t);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }, Math.min(t, t1));
    const png = await page.screenshot({ type: 'png' });
    if (framesDir) writeFileSync(path.join(framesDir, `f${String(i).padStart(5, '0')}.png`), png);
    if (!ff.stdin.write(png)) await new Promise((r) => ff.stdin.once('drain', r));
    if (i % fps === 0) process.stdout.write(`\r  ${i + 1}/${count}`);
  }
  ff.stdin.end();
  await ffDone;
  process.stdout.write(`\r  ${count}/${count}\n`);
  if (withSound) {
    if (soundtrack(t0, t1, count, videoFile)) rmSync(videoFile);
    else renameSync(videoFile, outFile);
  }
  console.log(`Wrote ${path.relative(process.cwd(), outFile)} in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
  if (errors.length) console.warn(`The page reported:\n  ${errors.join('\n  ')}`);
} catch (e) {
  ff?.kill();
  throw e;
} finally {
  await browser.close();
  await server?.close();
}
