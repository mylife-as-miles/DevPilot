import type { UntilCheck } from './protocol';

/**
 * Project checks: what an agent got wrong once, kept as something that can say no.
 *
 * A line in AGENTS.md is a wish: an agent may read it and still do the thing, and explain why. A
 * check is run by Devpilot over what the agent wrote, after every turn that changed files, and what
 * it finds goes back to the agent until it is fixed (a bounded number of rounds). The checks live
 * in the project (`.devpilot/checks.json`), so they travel with the repository and hold for every
 * agent, account and person that works in it.
 *
 * Two kinds:
 *   - `ban`: a pattern no new line may contain, in the files it names. Only lines the agent added in
 *     the turn count: what was there before is the project's own debt, counted but never sent.
 *     Costs nothing to run: no model, no program.
 *   - `command`: a command that must pass (a linter, the type checker, a test). A file in a
 *     repository must not run a program by itself, so a command runs only once the person allowed
 *     that exact command for that folder on this computer.
 *
 * This file is the contract and the pure part: no file access, no clock, the same in the bridge,
 * the window and the tests.
 */

/** The file, from the project's root. */
export const CHECKS_FILE = '.devpilot/checks.json';
export const CHECKS_VERSION = 1;

export const CHECK_BOUNDS = {
  /** Checks in one file. */
  checks: 100,
  say: 240,
  pattern: 400,
  /** Globs in `files` and in `except`. */
  globs: 20,
  glob: 200,
  example: 400,
  run: 400,
  /** Longer lines are generated or minified: never matched. */
  line: 2_000,
  /** Places kept in a report, over all checks. */
  hits: 30,
} as const;

/** Rounds one message of the person's may cost: the agent is sent back at most this often. */
export const CHECK_ROUNDS = 2;

interface CheckBase {
  /** Unique in the file: lower case letters, digits and hyphens. */
  id: string;
  /** What the agent is told when it breaks the check, and the check's name for people: what to do instead, in a sentence. */
  say: string;
  /** Kept in the file and not run. */
  off?: boolean;
}

export interface BanCheck extends CheckBase {
  kind: 'ban';
  /** A JavaScript regular expression, tried on one line at a time. */
  pattern: string;
  ignoreCase?: boolean;
  /** Globs from the project's root ("src/**\/*.tsx"). Absent: every text file. */
  files?: string[];
  /** Globs left out ("**\/*.test.ts"). */
  except?: string[];
  /** A line the pattern must find, and one it must let through: the check's own test. */
  bad: string;
  good?: string;
}

export interface CommandCheck extends CheckBase {
  kind: 'command';
  run: string;
  /** Run only when a changed file matches one of these. Absent: after any change. */
  files?: string[];
}

export type ProjectCheck = BanCheck | CommandCheck;

export interface ChecksFile {
  version: typeof CHECKS_VERSION;
  checks: ProjectCheck[];
}

/** One place that breaks a check. */
export interface CheckHit {
  check: string;
  /** From the project's root, with forward slashes. */
  path: string;
  line: number;
  /** The line as it stands, trimmed and cut to 200 characters. */
  text: string;
}

/** What trying a check on the project as it is now found. */
export interface CheckTrial {
  ok: boolean;
  /** Why it cannot be a check: the pattern does not compile, misses `bad`, catches `good`, or takes too long. One sentence. */
  error?: string;
  /** Lines in the project that break it today (nothing is sent for them). */
  existing?: number;
  /** The count stopped at its bound: at least this many. */
  more?: boolean;
  sample?: CheckHit[];
}

/** A check as Settings shows it. */
export interface CheckView {
  check: ProjectCheck;
  /** `command`: the person allowed this exact command for this folder on this computer. */
  allowed?: boolean;
}

export interface ChecksState {
  /** The project's root on this computer, and whether it has the file. */
  root: string;
  exists: boolean;
  checks: CheckView[];
  /** What could not be read, one sentence each: the whole file, or single entries of it (the rest still holds). */
  problems: string[];
}

/** What the checks found in a turn (`UntilMark.project`): on the message Devpilot sent, and on the line that ends it. */
export interface ChecksReport {
  round: number;
  rounds: number;
  hits: CheckHit[];
  /** Places beyond `CHECK_BOUNDS.hits`. */
  more?: number;
  /** What each broken check says, by its id (the file may change later). */
  says: Record<string, string>;
  /** Commands that failed, each as an `/until` check's result. */
  commands?: (UntilCheck & { id: string })[];
  /** The turn changed files and showed no proof of its work (`AppSettings.proofAlways`). */
  noProof?: boolean;
  /** The rounds before this one asked for proof alone, and it came. */
  proof?: boolean;
  /** The agent changed the checks file itself in this turn: what it was judged by is the file as it stood before. */
  edited?: boolean;
  /**
   * Checks that could not be judged (a pattern that takes too long, a command that does not exist),
   * one sentence each. For the person, once per chat; never sent to the agent.
   */
  problems?: string[];
}

/**
 * A check an agent proposed (`propose_check`), on its own step: the person decides. Nothing is
 * written before they do.
 */
export interface CheckProposal {
  state: 'waiting' | 'added' | 'declined';
  check: ProjectCheck;
  trial: CheckTrial;
  root: string;
  decidedAt?: number;
}

// ───────────────────────────── reading a check ─────────────────────────────

/** The command an `/until` result of the project's checks carries: what every reader of a round shows for it. */
export const PROJECT_CHECKS = 'Project checks';

/** Characters that show as nothing or turn the text round: what a person reads is what must hold (or run). `\udb40`-`\udb43` begin U+E0000 to U+E0FFF, whose tags spell whole sentences nobody sees. */
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u0008\u000a-\u001f\u007f-\u009f\u2028-\u202e\u2060-\u2069\ufeff\udb40-\udb43]/;
/** In a command also the joiners a language may need in a sentence, and the tab. */
// eslint-disable-next-line no-control-regex
const HIDDEN_RUN = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff\udb40-\udb43]/;
const ID = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** One value of a check as text within its bound, or the sentence that says why not. */
function text(v: unknown, what: string, max: number, hidden = HIDDEN): { value: string } | { problem: string } {
  if (typeof v !== 'string' || !v.trim()) return { problem: `has no ${what}` };
  if (v.length > max) return { problem: `has a ${what} over ${max} characters` };
  if (/[\r\n]/.test(v)) return { problem: `has a ${what} of more than one line` };
  if (hidden.test(v)) return { problem: `has hidden characters in its ${what}` };
  return { value: v };
}

function globList(v: unknown, what: 'files' | 'except'): { value?: string[] } | { problem: string } {
  if (v === undefined || v === null) return {};
  if (!Array.isArray(v) || v.some((g) => typeof g !== 'string')) return { problem: `has a "${what}" that is not a list of file patterns` };
  const globs = [...new Set((v as string[]).map((g) => g.trim()).filter(Boolean))];
  if (globs.length > CHECK_BOUNDS.globs) return { problem: `has more than ${CHECK_BOUNDS.globs} entries in "${what}"` };
  let all = 0;
  for (const g of globs) {
    const why = globProblem(g);
    if (why) return { problem: `has a file pattern that cannot match: ${why}` };
    all += alternatives(g)!.length;
  }
  if (all > ALTERNATIVES) return { problem: `has too many choices in the braces of "${what}"` };
  return globs.length ? { value: globs } : {};
}

/**
 * A check from anything (a file in a repository, an agent, the window), with only the fields a check
 * has, or what is wrong with it in the words that follow "The check". Pure: whether the pattern
 * really works is tried apart, where it can be stopped (`server/services/project-checks.ts`).
 */
export function readCheck(raw: unknown): { check: ProjectCheck } | { problem: string } {
  if (!isObject(raw)) return { problem: 'is not a check' };
  const id = raw.id;
  if (typeof id !== 'string' || !ID.test(id)) return { problem: 'needs an id of lower case letters, digits and hyphens' };
  const say = text(typeof raw.say === 'string' ? raw.say.replace(/\s+/g, ' ').trim() : raw.say, 'sentence that says what to do instead ("say")', CHECK_BOUNDS.say);
  if ('problem' in say) return say;
  if (raw.off !== undefined && typeof raw.off !== 'boolean') return { problem: 'has an "off" that is neither true nor false' };
  const files = globList(raw.files, 'files');
  if ('problem' in files) return files;
  const base = { id, say: say.value, ...(raw.off ? { off: true } : {}), ...(files.value ? { files: files.value } : {}) };
  if (raw.kind === 'command') {
    const run = text(typeof raw.run === 'string' ? raw.run.trim() : raw.run, 'command ("run")', CHECK_BOUNDS.run, HIDDEN_RUN);
    if ('problem' in run) return run;
    return { check: { ...base, kind: 'command', run: run.value } };
  }
  if (raw.kind !== 'ban') return { problem: 'has a "kind" that is neither "ban" nor "command"' };
  const pattern = text(raw.pattern, 'pattern', CHECK_BOUNDS.pattern);
  if ('problem' in pattern) return pattern;
  if (raw.ignoreCase !== undefined && typeof raw.ignoreCase !== 'boolean') return { problem: 'has an "ignoreCase" that is neither true nor false' };
  const except = globList(raw.except, 'except');
  if ('problem' in except) return except;
  const bad = text(raw.bad, 'line the pattern must find ("bad")', CHECK_BOUNDS.example);
  if ('problem' in bad) return bad;
  const good = raw.good === undefined || raw.good === null || raw.good === '' ? undefined : text(raw.good, 'line it must let through ("good")', CHECK_BOUNDS.example);
  if (good && 'problem' in good) return good;
  const check: BanCheck = {
    ...base,
    kind: 'ban',
    pattern: pattern.value,
    ...(raw.ignoreCase ? { ignoreCase: true } : {}),
    ...(except.value ? { except: except.value } : {}),
    bad: bad.value,
    ...(good ? { good: good.value } : {}),
  };
  const why = compileProblem(check);
  return why ? { problem: why } : { check };
}

/** Compiling is safe anywhere; only trying a pattern on a line can take for ever. */
function compileProblem(check: Pick<BanCheck, 'pattern' | 'ignoreCase'>): string | undefined {
  try {
    new RegExp(check.pattern, check.ignoreCase ? 'i' : '');
    return undefined;
  } catch (err) {
    // "Invalid regular expression: /(/: Unterminated group": only the reason.
    const why = /: ([^:]+)$/.exec((err as Error).message)?.[1] ?? 'it cannot be read';
    return `has a pattern that is not a regular expression: ${why[0].toLowerCase()}${why.slice(1)}`;
  }
}

/** A check's name in a sentence about the file: its id where it has one, else its place. */
const nameOf = (raw: unknown, at: number) => {
  const id = isObject(raw) && typeof raw.id === 'string' ? raw.id.replace(/\s+/g, ' ').trim().slice(0, 64) : '';
  return id && !HIDDEN.test(id) ? `The check "${id}"` : `Check ${at + 1}`;
};

/** The whole file as read: the checks that hold, and one sentence for each entry that does not (the rest still holds). */
export function readChecks(raw: unknown): { checks: ProjectCheck[]; problems: string[] } {
  if (!isObject(raw)) return { checks: [], problems: [`${CHECKS_FILE} does not hold a list of checks.`] };
  if (raw.version !== undefined && raw.version !== CHECKS_VERSION) {
    return { checks: [], problems: [typeof raw.version === 'number' && raw.version > CHECKS_VERSION ? `${CHECKS_FILE} was written by a newer version of Devpilot.` : `${CHECKS_FILE} has a version Devpilot does not know.`] };
  }
  if (raw.checks === undefined) return { checks: [], problems: [] };
  if (!Array.isArray(raw.checks)) return { checks: [], problems: [`${CHECKS_FILE} does not hold a list of checks.`] };
  const checks: ProjectCheck[] = [];
  const problems: string[] = [];
  const ids = new Set<string>();
  for (let i = 0; i < raw.checks.length; i++) {
    if (i >= CHECK_BOUNDS.checks) {
      problems.push(`Only the first ${CHECK_BOUNDS.checks} checks hold.`);
      break;
    }
    const entry: unknown = raw.checks[i];
    const got = readCheck(entry);
    if ('problem' in got) problems.push(`${nameOf(entry, i)} ${got.problem}.`);
    else if (ids.has(got.check.id)) problems.push(`Two checks have the id "${got.check.id}"; the first one holds.`);
    else {
      ids.add(got.check.id);
      checks.push(got.check);
    }
  }
  return { checks, problems };
}

/** An id for a new check from what it says: lower case letters, digits and hyphens, not one of `taken`. */
export function checkId(say: string, taken: Iterable<string> = []): string {
  const base =
    say
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .split('-')
      .slice(0, 6)
      .join('-')
      .slice(0, 48)
      .replace(/-+$/, '') || 'check';
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** What a check does, without its name, its words and whether it is on: two that agree here are the same check. */
const doing = (c: ProjectCheck) =>
  JSON.stringify(c.kind === 'command' ? ['command', c.run, [...(c.files ?? [])].sort()] : ['ban', c.pattern, !!c.ignoreCase, [...(c.files ?? [])].sort(), [...(c.except ?? [])].sort()]);
export const sameCheck = (a: ProjectCheck, b: ProjectCheck) => doing(a) === doing(b);

// ───────────────────────────── files ─────────────────────────────

/*
 * Globs, read from the project's root with forward slashes, case sensitive: `**` any folders (none
 * too), `*` and `?` within a name (names that start with a dot too), `{a,b}` either. A pattern with
 * no slash is a name at any depth ("*.tsx"), as in .gitignore and ripgrep; "/name" is the root's
 * own; "src/" is everything below src. Matched by hand in time that grows with the text only: a
 * pattern comes from a repository, and as a regular expression it could take for ever.
 */

/** What `{a,b}` may multiply to in one pattern, and in one list of them. */
const ALTERNATIVES = 64;

/** Why a pattern can never match a path of the project, or undefined. */
function globProblem(glob: string): string | undefined {
  if (glob.length > CHECK_BOUNDS.glob) return `one is over ${CHECK_BOUNDS.glob} characters`;
  if (HIDDEN.test(glob) || /[\t]/.test(glob)) return 'one has hidden characters';
  if (glob.includes('\\')) return `"${glob}" needs forward slashes`;
  if (glob.startsWith('!')) return `"${glob}" starts with "!"; leave files out with "except"`;
  if (/^[a-zA-Z]:/.test(glob) || glob.split('/').includes('..')) return `"${glob}" is not read from the project's root`;
  const all = alternatives(glob);
  if (!all) return `"${glob}" has a brace that does not close, or too many choices`;
  return undefined;
}

/** `a{b,c}` as `ab` and `ac`; null when a brace does not close or there are too many. */
function alternatives(glob: string): string[] | null {
  let out = [''];
  let rest = glob;
  while (rest) {
    const at = rest.search(/[{}]/);
    if (at < 0) return out.map((o) => o + rest);
    if (rest[at] === '}') return null;
    let depth = 0;
    let end = -1;
    const cuts = [at];
    for (let i = at; i < rest.length; i++) {
      if (rest[i] === '{') depth++;
      else if (rest[i] === '}' && --depth === 0) {
        end = i;
        break;
      } else if (rest[i] === ',' && depth === 1) cuts.push(i);
    }
    if (end < 0) return null;
    cuts.push(end);
    const inner: string[] = [];
    for (let i = 0; i + 1 < cuts.length; i++) {
      const part = alternatives(rest.slice(cuts[i] + 1, cuts[i + 1]));
      if (!part) return null;
      inner.push(...part);
    }
    if (out.length * inner.length > ALTERNATIVES) return null;
    const head = rest.slice(0, at);
    out = out.flatMap((o) => inner.map((p) => o + head + p));
    rest = rest.slice(end + 1);
  }
  return out;
}

/** Tokens against items, `any` standing for any number of items: linear steps back only to the last `any`. */
function run<T, I>(tokens: readonly T[], items: ArrayLike<I>, any: (t: T) => boolean, one: (t: T, i: I) => boolean): boolean {
  let t = 0;
  let i = 0;
  let star = -1;
  let from = 0;
  while (i < items.length) {
    if (t < tokens.length && any(tokens[t])) {
      star = t++;
      from = i;
    } else if (t < tokens.length && one(tokens[t], items[i])) {
      t++;
      i++;
    } else if (star >= 0) {
      t = star + 1;
      i = ++from;
    } else return false;
  }
  while (t < tokens.length && any(tokens[t])) t++;
  return t === tokens.length;
}

const nameMatches = (pattern: string, name: string) => run([...pattern], [...name], (c) => c === '*', (c, n) => c === '?' || c === n);

/** A list of patterns as one question: does this path (from the root, forward slashes) match any of them? */
export function globs(list: readonly string[]): (path: string) => boolean {
  const all: string[][] = [];
  for (const glob of list) {
    for (const one of alternatives(glob) ?? []) {
      let g = one.replace(/^(?:\.\/)+/, '');
      if (g.endsWith('/')) g += '**';
      const parts = g.split('/').filter((p, i) => p || (i === 0 && g.startsWith('/')));
      if (!parts.length) continue;
      if (parts[0] === '') parts.shift();
      else if (parts.length === 1 && parts[0] !== '**') parts.unshift('**');
      all.push(parts);
    }
  }
  return (path) => {
    const names = path.split('/');
    return all.some((parts) => run(parts, names, (p) => p === '**', nameMatches));
  };
}

export const globMatches = (glob: string, path: string) => globs([glob])(path);

/** Which files a check looks at; the checks' own file is never one (it holds every line they ban). */
export function filesOf(check: ProjectCheck): (path: string) => boolean {
  const yes = check.files?.length ? globs(check.files) : () => true;
  const no = check.kind === 'ban' && check.except?.length ? globs(check.except) : () => false;
  return (path) => path !== CHECKS_FILE && !path.endsWith(`/${CHECKS_FILE}`) && yes(path) && !no(path);
}

// ───────────────────────────── one line ─────────────────────────────

/**
 * Whether a ban finds this line. For lines and patterns that are known to be harmless (tests, a
 * person's own): a pattern from a repository is tried in a thread that can be ended.
 */
export function banFinds(check: Pick<BanCheck, 'pattern' | 'ignoreCase'>, line: string): boolean {
  if (line.length > CHECK_BOUNDS.line) return false;
  return new RegExp(check.pattern, check.ignoreCase ? 'i' : '').test(line);
}

/** A line as a report keeps it: one plain line, trimmed and cut. */
export function hitText(line: string, max = 200): string {
  // eslint-disable-next-line no-control-regex
  const flat = line.replace(/[\udb40-\udb43][\udc00-\udfff]/g, '').replace(/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2060-\u2069\ufeff]+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  // Never half of a character that takes two units.
  return `${/[\ud800-\udbff]$/.test(cut) ? cut.slice(0, -1) : cut}…`;
}

/**
 * At most `max` places of all that were found, so that every broken check still shows one: the
 * places are dealt out check by check, then stand in their order again.
 */
export function boundHits(all: readonly CheckHit[], max = CHECK_BOUNDS.hits): { hits: CheckHit[]; more?: number } {
  if (all.length <= max) return { hits: [...all] };
  const groups = new Map<string, number[]>();
  all.forEach((h, i) => (groups.get(h.check) ?? groups.set(h.check, []).get(h.check)!).push(i));
  const kept: number[] = [];
  for (let row = 0; kept.length < max; row++) {
    for (const g of groups.values()) if (row < g.length && kept.length < max) kept.push(g[row]);
  }
  return { hits: kept.sort((a, b) => a - b).map((i) => all[i]), more: all.length - max };
}

// ───────────────────────────── what the agent is told ─────────────────────────────

const LAST_WORDS = `Fix the real problem in the code. Do not explain or justify the workaround in a comment, and do not change ${CHECKS_FILE}.`;
const NO_PROOF = `This turn changed files and showed no proof that the change works.
Run the change, look at what it does and show that with show_proof. If it cannot be run here, say in one sentence why.`;
/** The whole listing, and what one command's output may take of it. */
const LISTING_CHARS = 9_000;
const OUTPUT_CHARS = 3_000;

/** The end of a text is where a run says what failed: cut from the start of the overlong middle, on a line. */
function cutMiddle(s: string, max: number): string {
  if (s.length <= max) return s;
  const head = s.slice(0, Math.floor(max * 0.6));
  const tail = s.slice(s.length - Math.floor(max * 0.35));
  return `${head.slice(0, Math.max(head.lastIndexOf('\n'), 0)) || head}\n… cut\n${tail.slice(tail.indexOf('\n') + 1)}`;
}

/** A command's failure in a few words: "exit code 2, 3 failing". */
export function commandWhy(c: UntilCheck, limitMinutes: number): string {
  if (c.timedOut) return `did not finish within ${limitMinutes} minutes`;
  const why = [c.exitCode != null ? `exit code ${c.exitCode}` : '', c.failing ? `${c.failing} failing` : ''].filter(Boolean).join(', ');
  return why ? `failed (${why})` : 'failed';
}

/** The places and outputs a round sends, by check: what it says first, then where. Plain text, no fence of its own. */
export function listing(r: ChecksReport, limitMinutes = 3): string {
  if (r.noProof && !r.hits.length && !r.commands?.length) return NO_PROOF;
  const says = (id: string) => (Object.hasOwn(r.says, id) ? r.says[id] : id);
  const parts: string[] = [];
  let room = LISTING_CHARS;
  let left = r.more ?? 0;
  const groups = new Map<string, CheckHit[]>();
  for (const h of r.hits) (groups.get(h.check) ?? groups.set(h.check, []).get(h.check)!).push(h);
  for (const [id, hits] of groups) {
    const lines = [says(id)];
    for (const h of hits) {
      const line = `  ${h.path}:${h.line}  ${hitText(h.text)}`;
      // Every check keeps its words and its first place, whatever the others took.
      if (lines.length > 1 && line.length > room) left++;
      else {
        lines.push(line);
        room -= line.length + 1;
      }
    }
    parts.push(lines.join('\n'));
  }
  if (left) parts.push(`${left} more ${left === 1 ? 'place' : 'places'} like these in what you wrote.`);
  const commands = r.commands ?? [];
  const share = Math.min(OUTPUT_CHARS, Math.floor(LISTING_CHARS / Math.max(1, commands.length)));
  for (const c of commands) {
    const out = c.output?.trim() ? cutMiddle(c.output.replace(/\r\n?/g, '\n').trim(), share) : 'It printed nothing.';
    parts.push(`${says(c.id)}\n  \`${c.command}\` ${commandWhy(c, limitMinutes)}:\n${out}`);
  }
  if (r.edited) parts.push(`You changed ${CHECKS_FILE} in this turn. These are the checks as they stood before it.`);
  parts.push(LAST_WORDS);
  return parts.join('\n\n');
}

/**
 * A report in an `/until` check's terms, so every reader of a round knows it: `round` counts the
 * looks (the one that found this), `rounds` the looks there will be at most.
 */
export function asUntilCheck(r: ChecksReport, durationMs: number): UntilCheck {
  const places = r.hits.length + (r.more ?? 0);
  const passed = !places && !r.commands?.length && !r.noProof;
  return {
    command: PROJECT_CHECKS,
    round: r.round,
    rounds: r.rounds + 1,
    passed,
    ...(places ? { failing: places } : {}),
    durationMs: Math.max(0, Math.round(durationMs)),
    ...(passed ? {} : { output: listing(r) }),
  };
}

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** The line that ends the rounds, or stands alone, in plain words: the phone, search and export read it. */
export function reportText(r: ChecksReport, end?: 'passed' | 'rounds' | 'cap' | 'stopped', reason?: string): string {
  const places = r.hits.length + (r.more ?? 0);
  const broken = [places ? count(places, 'place') : '', r.commands?.length ? count(r.commands.length, 'failed command') : ''].filter(Boolean).join(' and ');
  const what = broken || (r.noProof ? 'no proof of the change' : 'nothing');
  switch (end) {
    case 'passed':
      return `${r.proof ? 'Proof was shown' : "The project's checks pass"}${r.round ? ` after ${count(r.round, 'round')}` : ''}`;
    case 'rounds':
      if (r.noProof) return 'The agent was asked for proof of the change and showed none';
      return r.round ? `The project's checks still fail after ${count(r.round, 'round')}: ${what}` : `The project's checks fail: ${what}`;
    case 'cap':
      return `The project's checks found ${what}. Not sent: ${reason ?? 'the account reached its cap'}`;
    case 'stopped':
      return `The project's checks found ${what}. It could not be sent to the agent`;
    default:
      if (r.edited) return "The agent changed the project's checks. It was judged by the checks as they stood before";
      return r.problems?.length === 1 ? r.problems[0] : `${count(r.problems?.length ?? 0, 'check')} could not run`;
  }
}
