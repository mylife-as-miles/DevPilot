#!/usr/bin/env node
/**
 * Rebuilds publish/captions.srt from src/copy.json, src/timeline.json and the scenes' sync files.
 *
 *   node apps/launch-film/publish/make-srt.mjs            write publish/captions.srt
 *   node apps/launch-film/publish/make-srt.mjs --check    also say which lines have less time than they need
 *   node apps/launch-film/publish/make-srt.mjs --chapters print YouTube chapters from the timeline
 *   node apps/launch-film/publish/make-srt.mjs --sync-dir <dir> --out <file>   read the sync files from another folder
 *     and write elsewhere (for trying the script without the scenes' own files)
 *
 * Sync files: design/sync-story.json and design/sync-relate.json, written by the scene agents. Each holds entries
 * `{ t, kind, about }` (an array, or arrays under any key of an object). An entry with kind `caption` says the copy
 * line named by `about` appears at `t` seconds. It may also carry its end as `t1`, `end` or `dur`; an entry of kind
 * `caption-out` (or `caption-end`) with the same `about` ends it too.
 *
 * A line with no entry is placed in its section (the part of its id before the dot): the section's lines keep the
 * order of copy.json, lines with entries stay where they are, and the others share the time between their
 * neighbours (or the section's edges) in proportion to the time each needs to be read, 0.25 s a word plus 0.6 s.
 * The title and the end are cards: their lines stand together, so there each line comes 0.5 s after the one before
 * and stays to the section's end (the cues overlap, as the words do on screen).
 * Every caption time is therefore approximate until the scenes have landed.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const read = (p) => JSON.parse(readFileSync(resolve(root, p), 'utf8'));

const copy = read('src/copy.json').lines;
const timeline = read('src/timeline.json');
const argv = process.argv.slice(2);
const args = new Set(argv);
const opt = (name) => {
  const k = argv.indexOf(name);
  return k >= 0 && argv[k + 1] ? resolve(process.cwd(), argv[k + 1]) : null;
};
const syncDir = opt('--sync-dir') ?? resolve(root, 'design');
const outFile = opt('--out') ?? resolve(here, 'captions.srt');

const LEAD = 0.3; // a section's first line comes this long after the section starts
const TAIL = 0.3; // and its last line ends this long before the section ends
const GAP = 0.08; // between two cues
/** sections that are cards: their lines stand together, each from a little after the last, to the section's end */
const CARD = new Set(['title', 'end']);
const STAGGER = 0.5;
const LINE = 42; // characters per subtitle line
const MAX_HOLD = 2.5; // a synced cue with no end stays at most its reading time plus this

const words = (text) => text.trim().split(/\s+/).filter(Boolean).length;
/** reading time of a line in seconds; an address reads like three words */
const need = (text) => 0.25 * (/[./]/.test(text) && !/\s/.test(text) ? 3 : words(text)) + 0.6;
const sectionOf = (id) => id.split('.')[0];

// ---- sync entries -------------------------------------------------------------------------------------------
function entries(json) {
  if (Array.isArray(json)) return json;
  if (json && typeof json === 'object') return Object.values(json).flatMap((v) => (Array.isArray(v) ? v : []));
  return [];
}
const starts = new Map();
const ends = new Map();
const used = [];
for (const file of ['sync-story.json', 'sync-relate.json']) {
  const p = resolve(syncDir, file);
  if (!existsSync(p)) continue;
  let json;
  try {
    json = JSON.parse(readFileSync(p, 'utf8'));
  } catch (e) {
    console.warn(`! ${file} could not be read (${e.message}); its captions fall back to section times`);
    continue;
  }
  used.push(file);
  for (const e of entries(json)) {
    if (!e || typeof e.t !== 'number' || typeof e.about !== 'string') continue;
    const id = e.about.trim();
    if (!copy[id]) continue;
    if (e.kind === 'caption') {
      if (!starts.has(id) || e.t < starts.get(id)) starts.set(id, e.t);
      const end = typeof e.t1 === 'number' ? e.t1 : typeof e.end === 'number' ? e.end : typeof e.dur === 'number' ? e.t + e.dur : null;
      if (end != null && end > e.t) ends.set(id, end);
    } else if (e.kind === 'caption-out' || e.kind === 'caption-end') {
      ends.set(id, e.t);
    }
  }
}

// ---- placing ------------------------------------------------------------------------------------------------
const cues = [];
const warnings = [];
for (const s of timeline.sections) {
  const ids = Object.keys(copy).filter((id) => sectionOf(id) === s.id);
  if (!ids.length) continue;
  const slot = ids.map((id) => ({ id, text: copy[id].text, need: need(copy[id].text), t0: starts.get(id), t1: ends.get(id) }));
  if (CARD.has(s.id)) {
    slot.forEach((x, k) => {
      if (x.t0 == null) {
        x.t0 = s.t0 + LEAD + k * STAGGER;
        x.placed = true;
      }
      if (x.t1 == null) x.t1 = s.t1 - TAIL;
    });
  }
  // unsynced runs share the time between their anchors
  let i = 0;
  while (i < slot.length) {
    if (slot[i].t0 != null) {
      i++;
      continue;
    }
    let j = i;
    while (j < slot.length && slot[j].t0 == null) j++;
    const from = i === 0 ? s.t0 + LEAD : Math.max(slot[i - 1].t1 ?? slot[i - 1].t0 + slot[i - 1].need, slot[i - 1].t0 + slot[i - 1].need) + GAP;
    const to = j === slot.length ? s.t1 - TAIL : slot[j].t0 - GAP;
    const run = slot.slice(i, j);
    const total = run.reduce((a, x) => a + x.need, 0);
    const room = Math.max(0, to - from);
    let t = from;
    for (const x of run) {
      const d = total > 0 ? (room * x.need) / total : room / run.length;
      x.t0 = t;
      x.t1 = t + Math.max(0.2, d - GAP);
      x.placed = true;
      t += d;
    }
    i = j;
  }
  // synced cues with no end run to the next cue, within a hold
  slot.forEach((x, k) => {
    if (x.t1 != null) return;
    const next = slot.slice(k + 1).find((y) => y.t0 > x.t0);
    const limit = next ? next.t0 - GAP : s.t1 - TAIL;
    x.t1 = Math.min(Math.max(limit, x.t0 + 0.2), x.t0 + x.need + MAX_HOLD);
  });
  for (const x of slot) {
    const have = x.t1 - x.t0;
    if (have + 0.01 < x.need) warnings.push(`${x.id.padEnd(20)} ${have.toFixed(2)} s on screen, needs ${x.need.toFixed(2)} s${x.placed ? ' (placed by section)' : ''}`);
    cues.push(x);
  }
}
cues.sort((a, b) => a.t0 - b.t0);

// ---- writing ------------------------------------------------------------------------------------------------
function wrap(text) {
  if (text.length <= LINE) return [text];
  const w = text.split(' ');
  let best = null;
  for (let k = 1; k < w.length; k++) {
    const a = w.slice(0, k).join(' ');
    const b = w.slice(k).join(' ');
    const score = Math.max(a.length, b.length);
    if (!best || score < best.score) best = { a, b, score };
  }
  return [best.a, best.b];
}
/** a text longer than two subtitle lines becomes one cue per sentence, sharing the time by length */
function pieces(x) {
  if (x.text.length <= LINE * 2) return [{ t0: x.t0, t1: x.t1, text: x.text }];
  const sentences = x.text.match(/[^.?]+[.?]+/g)?.map((p) => p.trim()) ?? [x.text];
  const total = sentences.reduce((a, p) => a + p.length, 0);
  let t = x.t0;
  return sentences.map((p) => {
    const d = ((x.t1 - x.t0) * p.length) / total;
    const piece = { t0: t, t1: t + d - GAP, text: p };
    t += d;
    return piece;
  });
}
const stamp = (sec) => {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  const p = (n, k = 2) => String(n).padStart(k, '0');
  return `${p(h)}:${p(m)}:${p(s)},${p(r, 3)}`;
};

const out = [];
let n = 0;
for (const x of cues) {
  for (const p of pieces(x)) {
    n++;
    out.push(`${n}\n${stamp(p.t0)} --> ${stamp(p.t1)}\n${wrap(p.text).join('\n')}\n`);
  }
}
writeFileSync(outFile, out.join('\n'));
const synced = cues.filter((x) => !x.placed).length;
console.log(`${basename(outFile)}: ${n} cues from ${cues.length} lines (${synced} timed by ${used.length ? used.join(', ') : 'no sync file'}, ${cues.length - synced} by section)`);

if (args.has('--check')) {
  if (warnings.length) {
    console.log(`\n${warnings.length} lines have less time on screen than they need to be read:`);
    for (const w of warnings) console.log(`  ${w}`);
  } else console.log('Every line has the time it needs.');
}

// ---- chapters -----------------------------------------------------------------------------------------------
if (args.has('--chapters')) {
  // YouTube: the first at 0:00, at least three, each at least 10 s; short sections join the one before or after.
  const groups = [
    { from: 'open', title: 'Where context gets lost' },
    { from: 'app', title: 'Claude Code and Codex in one place' },
    { from: 'relate', title: 'Project memory on Relate' },
    { from: 'codebase', title: 'Codebase graph' },
    { from: 'handover', title: 'Intelligent handover' },
    { from: 'failures', title: 'Learning from failures, one graph' },
    { from: 'montage', title: 'Everything else' },
  ];
  const at = (id) => timeline.sections.find((s) => s.id === id)?.t0;
  const clock = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
  console.log('');
  groups.forEach((g, k) => {
    const t = at(g.from);
    const t1 = k + 1 < groups.length ? at(groups[k + 1].from) : timeline.dur;
    if (t1 - t < 10) console.warn(`! "${g.title}" is ${t1 - t} s: YouTube needs 10 s`);
    console.log(`${clock(t)} ${g.title}`);
  });
}
