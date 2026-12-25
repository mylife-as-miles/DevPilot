import { hitText, readCheck } from './project-checks';

/**
 * Task briefs: `/brief <task>` has the chat's agent look through the project and write down what the
 * task takes, as a card the person starts it from (`propose_brief`, `server/services/briefs.ts`).
 * The work then begins in a fresh chat that reads a few named files instead of carrying the search
 * for them. The idea, one short file per piece of work with what goes in, what is done and what must
 * come out, is that of ICM Architect (github.com/RinDig/icm-architect); its folder layout is not used.
 *
 * What the agent says is a plan. What Devpilot adds is looked up by itself: that the files exist and
 * how big they are, and what the project's memory holds about the task.
 */

export const BRIEFS_DIR = '.devpilot/briefs';

export const BRIEF_BOUNDS = {
  title: 80, goal: 600, read: 12, path: 240, why: 160, skip: 8, know: 8, note: 400, steps: 10, step: 400, result: 400, known: 5, knownText: 220,
} as const;

export interface BriefFile {
  /** From the project's root, with forward slashes; a folder ends in one. */
  path: string;
  why?: string;
  /** As Devpilot found it. Absent for a folder. */
  bytes?: number;
}

export interface TaskBrief {
  title: string;
  /** What is true once it is done. */
  goal: string;
  /** Where to start reading. */
  read: BriefFile[];
  /** What the task does not need: folders, areas, topics. */
  skip: string[];
  /** Decisions, limits and dead ends to know first, in the agent's words. */
  know: string[];
  steps: string[];
  /** What comes out: what the person looks at to say it is done. */
  result: string;
  /** One command that exits with 0 once it is done: `/until` runs it after each turn. */
  check?: string;
}

/** Something the project's memory holds about the task (Relate), found by Devpilot and not by the agent. */
export interface BriefMemory {
  id: string;
  kind: 'memory' | 'failure';
  text: string;
}

/** A brief on its own step (`ToolItem.brief`): the bridge owns it, the person starts it. */
export interface BriefCard {
  state: 'waiting' | 'started' | 'declined' | 'replaced';
  brief: TaskBrief;
  known?: BriefMemory[];
  /** Where it was started: the chat it runs in (this one, or a new one), and the file that keeps it. */
  chat?: string;
  file?: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** One plain line, whole, without what shows as nothing: the card must show all that is sent. (The joiners stay: some languages and emoji need them.) */
const line = (v: unknown) => (typeof v === 'string' ? hitText(v.replace(/[\u00ad\u061c\u180e\u200b\u200e\u200f]/g, '').replace(/\s+/g, ' '), Infinity) : '');

/** A path as an agent writes it, from the project's root; null when it leads out of it. */
export function briefPath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const p = raw.trim().replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
  if (!p || p.length > BRIEF_BOUNDS.path || p !== line(p)) return null;
  if (p.startsWith('/') || p.startsWith('~') || /^[a-z]:/i.test(p) || p.split('/').includes('..')) return null;
  return p;
}

/** Reads a brief as an agent sent it or a chat's file holds it. `problem` ends the sentence "The brief …". */
export function readTaskBrief(raw: unknown): { brief: TaskBrief } | { problem: string } {
  if (!isObject(raw)) return { problem: 'is empty' };
  const B = BRIEF_BOUNDS;
  // Nothing is cut without a word: the agent would think it was passed on.
  const problems: string[] = [];
  const one = (v: unknown, what: string, max: number) => {
    const t = line(v);
    if (t.length > max) problems.push(`has a ${what} of ${t.length} characters; ${max} at most`);
    return t;
  };
  const many = (v: unknown, what: string, count: number, max: number) => {
    const list = (Array.isArray(v) ? v : []).map((x) => one(x, `line under "${what}"`, max)).filter(Boolean);
    if (list.length > count) problems.push(`has ${list.length} lines under "${what}"; ${count} at most`);
    return list;
  };
  const title = one(raw.title, 'title', B.title);
  if (!title) return { problem: 'needs a title' };
  const goal = one(raw.goal, 'goal', B.goal);
  if (!goal) return { problem: 'needs a goal: what is true once it is done' };
  const steps = many(raw.steps, 'steps', B.steps, B.step);
  if (!steps.length) return { problem: 'needs steps' };
  const result = one(raw.result, 'result', B.result);
  if (!result) return { problem: 'needs a result: what the person looks at to say it is done' };
  const skip = many(raw.skip, 'skip', B.skip, B.note);
  const know = many(raw.know, 'know', B.know, B.note);
  if (Array.isArray(raw.read) && raw.read.length > B.read) problems.push(`names ${raw.read.length} files to read; ${B.read} at most, the ones to start with`);
  const read: BriefFile[] = [];
  for (const r of (Array.isArray(raw.read) ? raw.read : []).slice(0, B.read)) {
    const f: Record<string, unknown> = isObject(r) ? r : { path: r };
    const path = briefPath(f.path);
    if (!path) return { problem: `names a file that is not in the project: ${hitText(line(f.path), 120) || 'an empty path'}` };
    if (read.some((x) => x.path === path)) continue;
    const why = one(f.why, 'line under "read"', B.why);
    read.push({ path, ...(why ? { why } : {}), ...(typeof f.bytes === 'number' && f.bytes >= 0 ? { bytes: Math.round(f.bytes) } : {}) });
  }
  if (problems.length) return { problem: problems[0] };
  let check: string | undefined;
  if (raw.check !== undefined && raw.check !== null && raw.check !== '') {
    // The person allows it by starting the brief, so it obeys the rules of a project's command: short, in plain sight.
    const got = readCheck({ id: 'brief', say: 'brief', kind: 'command', run: raw.check });
    if ('problem' in got) return { problem: `has a check that cannot be used: it ${got.problem}` };
    if (got.check.kind === 'command') check = got.check.run;
  }
  return { brief: { title, goal, read, skip, know, steps, result, ...(check ? { check } : {}) } };
}

/** "3 files, 16 KB": what the brief asks to read, by what Devpilot found there. */
export function readingWords(read: readonly BriefFile[]): string {
  const files = read.filter((f) => f.bytes !== undefined);
  const folders = read.length - files.length;
  const kb = files.reduce((n, f) => n + (f.bytes ?? 0), 0) / 1000;
  const count = [files.length ? `${files.length} ${files.length === 1 ? 'file' : 'files'}` : '', folders ? `${folders} ${folders === 1 ? 'folder' : 'folders'}` : ''].filter(Boolean).join(' and ');
  return files.length ? `${count}, ${kb < 1 ? 'under 1' : Math.round(kb).toLocaleString('en-US')} KB` : count;
}

/** A fence or a tick inside a tick would end it. */
const code = (s: string) => (s.includes('`') ? `\`\` ${s} \`\`` : `\`${s}\``);

/** The brief as the agent that does the work reads it, and as its file keeps it. */
export function briefText(b: TaskBrief, known: readonly BriefMemory[] = []): string {
  const parts = [`# ${b.title}`, b.goal];
  const list = (title: string, rows: string[]) => rows.length && parts.push(`## ${title}\n\n${rows.join('\n')}`);
  list('Read first', b.read.map((f) => `- ${code(f.path)}${f.why ? `: ${f.why}` : ''}`));
  list('Not needed for this', b.skip.map((s) => `- ${s}`));
  list('Know before you start', b.know.map((s) => `- ${s}`));
  list("From the project's memory", known.map((k) => `- ${k.kind === 'failure' ? 'Failed before: ' : ''}${k.text}`));
  if (known.length) parts.push('Those are notes from earlier work: check one before you rely on it.');
  list('Steps', b.steps.map((s, i) => `${i + 1}. ${s}`));
  list('Done when', [b.result, ...(b.check ? ['', `Devpilot runs ${code(b.check)} after your turn, and sends you what fails.`] : [])]);
  parts.push('Start with what the brief names, and read further only where a step needs it. If something in it turns out to be wrong, say so and go by the code.');
  return `${parts.join('\n\n')}\n`;
}

const ASK = 'Write a brief for this task, and do not start on it yet: ';

/** What `/brief <task>` sends, in the person's own name. */
export const briefRequest = (task: string) => ASK + task.trim();
