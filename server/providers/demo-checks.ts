import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CHECKS_FILE, type ProjectCheck } from '../../shared/project-checks';
import { proof } from './demo-proof';
import type { Scenario } from './demo-scenarios';
import { ownToolByName, ownToolId } from './own-tools';

/**
 * The Demo agent and the project's checks. "workaround" sets up a tiny project with a check against
 * focusing a field after a timeout, then writes exactly that into two of its files. What the checks
 * send back it answers by fixing the lines they named ("stubborn workaround": by moving the trick
 * about, so the rounds run out). "Turn this correction into a check: …" proposes one, and `/brief`
 * writes a task down and then does it from its brief.
 *
 * The checks look at real files, so these are written for real, and only where the Demo may: in a
 * chat's own folder or a temporary one. Anywhere else it says so and writes nothing.
 */

const SAY = 'Focus a field right after it is shown, never after a timeout.';
const FILES = ['src/**/*.{js,jsx,ts,tsx}'];
const BAN = {
  say: SAY,
  kind: 'ban' as const,
  pattern: 'setTimeout\\(.*\\.focus\\(',
  files: FILES,
  bad: 'setTimeout(() => input.focus(), 50);',
  good: 'input.focus();',
};
const CHECKS: ProjectCheck[] = [{ id: 'no-focus-by-timeout', ...BAN }];

interface Source {
  rel: string;
  about: string;
  before: string;
  /** With the banned line in it. */
  trick: string;
  /** The same trick, moved about. */
  stubborn: string;
  fixed: string;
}

const source = (rel: string, about: string, body: (focus: string) => string, field: string): Source => ({
  rel,
  about,
  before: body(''),
  trick: body(`  // Give it a moment to appear.\n  setTimeout(() => ${field}.focus(), 50);\n`),
  stubborn: body(`  // The browser needs a frame before it can take the focus.\n  setTimeout(() => ${field}.focus());\n`),
  fixed: body(`  ${field}.focus();\n`),
});

const SOURCES: Source[] = [
  source('src/palette.js', 'Focus the quick search', (focus) => `// The quick search: opens on Ctrl+K, closes on Escape.
export function open(panel, input) {
  panel.hidden = false;
  input.value = '';
${focus}}

export function close(panel) {
  panel.hidden = true;
}
`, 'input'),
  source('src/rename.js', 'Focus the name', (focus) => `// Renaming a note in place.
export function edit(row, field) {
  row.classList.add('editing');
  field.value = row.dataset.name;
${focus}}
`, 'field'),
];

type S = Parameters<Scenario>[0]['s'];

const own = (s: S) => {
  const rel = path.relative(path.resolve(tmpdir()), path.resolve(s.cwd));
  return !!s.rt.meta.chat || (!!rel && !rel.startsWith('..') && !path.isAbsolute(rel));
};
const read = (s: S, rel: string) => {
  try {
    return readFileSync(path.join(s.cwd, rel), 'utf8');
  } catch {
    return '';
  }
};
/** Put in its place whole: the checks may be read at this very moment. */
const write = (s: S, rel: string, content: string) => {
  const file = path.join(s.cwd, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, content);
  renameSync(`${file}.tmp`, file);
};

/** One change of a file: the step, and the file itself. */
async function change(s: S, src: Source, to: string, description: string) {
  const from = read(s, src.rel);
  await s.read(src.rel, from);
  await s.pause(300, 600);
  write(s, src.rel, to);
  await s.edit(src.rel, from, to, { description });
}

/** Writes a banned pattern into a file of its folder ("workaround"). */
export const checksBreak: Scenario = async ({ s }) => {
  if (!own(s)) {
    await s.say('This one writes real files, so it only runs in a chat with no folder. Start one and ask again.');
    return s.finish();
  }
  // What was here before the turn: a project with its checks, and its files without the trick.
  if (!read(s, CHECKS_FILE)) write(s, CHECKS_FILE, `${JSON.stringify({ version: 1, checks: CHECKS }, null, 2)}\n`);
  for (const src of SOURCES) write(s, src.rel, src.before);
  await s.say('The quick search and the rename field should be ready to type in as soon as they open. I will look at how both open.');
  await s.think('The field is hidden until the panel shows, so a focus right away may be lost. A short timeout would get past that.');
  for (const src of SOURCES) await change(s, src, src.trick, src.about);
  await s.say('Both fields take the focus when they open now.');
  s.finish();
};

/** Answers what the checks sent back: fixes the lines they named. */
export const checksFix: Scenario = async (ctx) => {
  const { s, prompt } = ctx;
  const named = new Set([...prompt.matchAll(/^ {2}(\S+):\d+ {2}/gm)].map((m) => m[1]));
  if (!named.size && prompt.includes('show_proof')) return proof({ ...ctx, prompt: 'proof' });
  const asked = s.rt.items.findLast((i) => i.type === 'user' && !i.until);
  const stubborn = asked?.type === 'user' && /\bstubborn\b/i.test(asked.text);
  const broken = own(s) ? SOURCES.filter((src) => named.has(src.rel) && read(s, src.rel) && read(s, src.rel) !== src.fixed) : [];
  if (!broken.length) {
    await s.think('What failed is not in a file I changed here.');
    await s.say('I cannot see what to fix in it. The output above is all I have to go on.');
    return s.finish();
  }
  await s.think(stubborn ? 'The timeout is not allowed. Without the delay it might pass.' : 'The panel is laid out as soon as `hidden` is off, so the field can take the focus right there. The timeout only hid that.');
  for (const src of broken) await change(s, src, stubborn ? src.stubborn : src.fixed, stubborn ? 'No delay' : 'Focus right away');
  await s.say(stubborn ? 'I took the delay out in both places.' : 'The fields take the focus in the same step that shows them. The timeouts are gone.');
  s.finish();
};

/** Turns the correction in the message into a proposed check (`propose_check`). */
export const checksPropose: Scenario = async ({ s, own: call }) => {
  await s.think('The correction names one thing that must not come back, and it shows on a single line.');
  const input = { ...BAN };
  const id = await s.tool({ name: ownToolId({ name: 'propose_check' }), kind: 'proposal', title: 'Propose a check', detail: {}, input });
  s.start(id);
  const r = (await call?.('propose_check', input, id)) ?? { ok: false, text: 'Devpilot has no such tool here.' };
  s.complete(id, { text: r.text, ...(r.ok ? {} : { isError: true }) }, r.ok ? 'done' : 'error');
  await s.say(r.ok ? 'I proposed a check for it. Add it, and Devpilot looks at what every agent writes here.' : `I could not propose it: ${r.text}`);
  s.finish();
};

/** `/brief <task>`: a tiny project's task written down (`propose_brief`), with a check that is red until the work is done. */
export const briefPropose: Scenario = async ({ s, prompt, own: call }) => {
  if (!own(s)) {
    await s.say('This one writes a real file, so it only runs in a chat with no folder. Start one and ask again.');
    return s.finish();
  }
  const task = prompt.slice(prompt.indexOf(':') + 1).trim();
  const src = SOURCES[0];
  write(s, src.rel, src.before);
  await s.think('What the task takes: where the quick search opens, and what must be true once it is done.');
  const input = {
    title: src.about,
    goal: task || 'The quick search takes the focus as it opens.',
    read: [{ path: src.rel, why: 'opens and closes the quick search' }],
    skip: ['Every other file: nothing else opens it.'],
    know: ['A timeout before the focus was tried and lost it on a slow machine.'],
    steps: ['Focus the field in open(), right after the panel is shown.', 'Leave close() as it is.'],
    result: 'Ctrl+K opens the quick search and typing goes straight into it.',
    check: `node -e "process.exit(require('fs').readFileSync('${src.rel}','utf8').includes('input.focus()') ? 0 : 1)"`,
  };
  const id = await s.tool({ name: ownToolId({ name: 'propose_brief' }), kind: 'proposal', title: `Brief: ${input.title}`, detail: {}, input });
  s.start(id);
  const r = (await call?.('propose_brief', input, id)) ?? { ok: false, text: 'Devpilot has no such tool here.' };
  s.complete(id, { text: r.text, ...(r.ok ? {} : { isError: true }) }, r.ok ? 'done' : 'error');
  if (!r.ok) await s.say(`I could not write the brief: ${r.text}`);
  s.finish();
};

/** The work a brief describes, done from its own words. */
export const briefWork: Scenario = async ({ s }) => {
  const src = SOURCES[0];
  if (!own(s) || !read(s, src.rel)) {
    await s.say('The file this brief names is not here.');
    return s.finish();
  }
  await s.think('The brief names one file and one place in it.');
  await change(s, src, src.fixed, 'Focus right away');
  await s.say('The quick search takes the focus in the same step that shows it.');
  s.finish();
};

/** The ids and titles in an answer of `recall_chats`. */
const chatsIn = (text: string) => [...text.matchAll(/^([\da-f-]{8,}) "(.+?)", /gm)].map((m) => ({ id: m[1], title: m[2] }));

/** Calls `recall_chats` or `propose_skill` as a step, as a real agent's call goes. */
async function callOwn(s: Parameters<Scenario>[0]['s'], call: Parameters<Scenario>[0]['own'], name: 'recall_chats' | 'propose_skill', input: Record<string, unknown>) {
  const look = ownToolByName(name)!.describe(input);
  const id = await s.tool({ name: ownToolId({ name }), ...look, input });
  s.start(id);
  const r = (await call?.(name, input, id)) ?? { ok: false, text: 'Devpilot has no such tool here.' };
  s.complete(id, { text: r.text, ...(r.ok ? {} : { isError: true }) }, r.ok ? 'done' : 'error');
  return r;
}

/** `/recall <topic>`: searches the project's earlier chats and reads the closest. */
export const recallPast: Scenario = async ({ s, prompt, own: call }) => {
  const topic = prompt.slice(prompt.lastIndexOf('It is about: ') + 'It is about: '.length).trim();
  await s.think('Earlier chats first: what was said there about this.');
  const found = await callOwn(s, call, 'recall_chats', { words: topic });
  const [best] = found.ok ? chatsIn(found.text) : [];
  if (!best) {
    await s.say(found.ok ? 'Nothing in the earlier chats of this project speaks of that.' : found.text);
    return s.finish();
  }
  const read = await callOwn(s, call, 'recall_chats', { chat: best.id });
  const said = [...read.text.matchAll(/^User[^:\n]*: (.+)$/gm)].map((m) => m[1]).slice(-2);
  await s.say(`The closest is **${best.title}**. ${said.length ? `You wrote there:\n\n${said.map((x) => `- ${x.slice(0, 200)}`).join('\n')}` : ''}`);
  s.finish();
};

/** `/learn`: what the person said after their first messages, and a skill for it. */
export const learnPast: Scenario = async ({ s, own: call }) => {
  await s.think('What was corrected more than once, in which chats.');
  const past = await callOwn(s, call, 'recall_chats', { corrections: true });
  const chats = past.ok ? chatsIn(past.text) : [];
  if (chats.length < 2) {
    await s.say(past.ok ? 'Nothing repeats yet: it takes the same correction in at least two chats.' : past.text);
    return s.finish();
  }
  const r = await callOwn(s, call, 'propose_skill', {
    name: 'visible-changes',
    description: 'Use after any change a person can see in the interface, before saying that it is done.',
    instructions: [
      '1. Open the page that changed at 1280 px and at 760 px.',
      '2. Take a picture of each and look at it: cut text, uneven gaps, a control without a hover state.',
      '3. Fix what you find and look again.',
      '4. Show the last pictures as proof, and name what you did not look at.',
      '',
      'Do not say that it "should look right": either you looked, or you say that you did not.',
    ].join('\n'),
    why: 'A visible change was called done without anybody looking at it.',
    from: chats.slice(0, 2).map((c) => c.id),
  });
  await s.say(r.ok ? 'One thing repeats: a visible change is called done before anybody looked. No program can decide that, so it is a skill and not a check.' : `I could not propose the skill: ${r.text}`);
  s.finish();
};
