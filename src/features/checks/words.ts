import type { UntilCheck, UntilEnd } from '@shared/protocol';
import { CHECK_BOUNDS, type CheckHit, type ChecksReport, type CheckTrial, type ProjectCheck } from '@shared/project-checks';

/**
 * What the window says about a project's checks, and what its form holds. Pure: no store, no DOM and
 * no bridge, so all of it is tested directly. A pattern is never run here: a bad one could hang the
 * window, so trying one is the bridge's (`checks.test`).
 */

// ───────────────────────────── words ─────────────────────────────

export const places = (n: number, more = false) => `${n}${more ? '+' : ''} ${n === 1 && !more ? 'place' : 'places'}`;

/** What a bounded list left out. */
export const morePlaces = (n: number) => `${n} more ${n === 1 ? 'place' : 'places'}`;

/** How many lines break a check as the project is now. */
export function existingWords(t: Pick<CheckTrial, 'existing' | 'more'>): string {
  const n = t.existing ?? 0;
  if (!n) return 'Nothing breaks it today';
  return `${places(n, t.more)} ${n === 1 && !t.more ? 'breaks' : 'break'} it today`;
}

/** Where a check applies, for people: its globs, or that it has none. */
export function whereWords(check: ProjectCheck): string {
  const files = (check.files ?? []).join(', ');
  if (check.kind === 'command') return files ? `After changes to ${files}` : 'After any change';
  const except = (check.except ?? []).join(', ');
  return `${files || 'Every text file'}${except ? `, not ${except}` : ''}`;
}

/** The one line of code a check is: its pattern, or the command it runs. */
export const checkCode = (check: ProjectCheck) => (check.kind === 'ban' ? check.pattern : check.run);

// ───────────────────────────── the form ─────────────────────────────

/** A check as its form holds it: every field as text, whichever kind is chosen (switching kinds loses nothing). */
export interface CheckDraft {
  kind: ProjectCheck['kind'];
  say: string;
  pattern: string;
  ignoreCase: boolean;
  bad: string;
  good: string;
  run: string;
  files: string;
  except: string;
}

export function draftOf(check?: ProjectCheck): CheckDraft {
  return {
    kind: check?.kind ?? 'ban',
    say: check?.say ?? '',
    pattern: check?.kind === 'ban' ? check.pattern : '',
    ignoreCase: check?.kind === 'ban' ? !!check.ignoreCase : false,
    bad: check?.kind === 'ban' ? check.bad : '',
    good: check?.kind === 'ban' ? (check.good ?? '') : '',
    run: check?.kind === 'command' ? check.run : '',
    files: (check?.files ?? []).join(', '),
    except: check?.kind === 'ban' ? (check.except ?? []).join(', ') : '',
  };
}

/** Globs as typed, one after a comma or on a line of its own; a comma inside braces belongs to its glob ("*.{ts,tsx}"). */
export function splitGlobs(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  const take = () => {
    const g = cur.trim();
    if (g && !out.includes(g)) out.push(g);
    cur = '';
  };
  for (const ch of text) {
    if (ch === '{') depth++;
    else if (ch === '}') depth = Math.max(0, depth - 1);
    if (ch === '\n' || (ch === ',' && !depth)) take();
    else cur += ch;
  }
  take();
  return out;
}

/** The check a draft describes. Its examples keep their spaces: a pattern may look at them. */
export function checkOf(d: CheckDraft, id: string, off?: boolean): ProjectCheck {
  const files = splitGlobs(d.files);
  const base = { id, say: d.say.replace(/\s+/g, ' ').trim(), ...(off && { off: true }), ...(files.length && { files }) };
  if (d.kind === 'command') return { ...base, kind: 'command', run: d.run.trim() };
  const except = splitGlobs(d.except);
  return { ...base, kind: 'ban', pattern: d.pattern, ...(d.ignoreCase && { ignoreCase: true }), ...(except.length && { except }), bad: d.bad, ...(d.good.trim() && { good: d.good }) };
}

/** What a draft still lacks before it can be tried (the pattern and the line it must catch), or null. */
export function lacksForTrial(d: CheckDraft): string | null {
  if (d.kind === 'command') return d.run.trim() ? null : 'Add the command to run.';
  if (!d.pattern.trim()) return 'Add a pattern.';
  if (!d.bad.trim()) return 'Add a line it must catch.';
  return null;
}

/** Why a draft cannot be saved yet, in the order its fields stand; null when only the bridge can still refuse it. */
export function lacks(d: CheckDraft): string | null {
  if (!d.say.trim()) return 'Say what to do instead.';
  if (d.say.trim().length > CHECK_BOUNDS.say) return `What it says is over ${CHECK_BOUNDS.say} characters.`;
  const missing = lacksForTrial(d);
  if (missing) return missing;
  const files = splitGlobs(d.files);
  const except = d.kind === 'ban' ? splitGlobs(d.except) : [];
  if (files.length > CHECK_BOUNDS.globs || except.length > CHECK_BOUNDS.globs) return `At most ${CHECK_BOUNDS.globs} file patterns.`;
  return null;
}

// ───────────────────────────── a report ─────────────────────────────

export interface ReportGroup {
  id: string;
  /** What the check says, or its id when the report does not say. */
  say: string;
  hits: CheckHit[];
  command?: UntilCheck;
}

/** A report's findings by check: the broken patterns in the order they were found, then the commands. */
export function groupReport(r: ChecksReport): ReportGroup[] {
  const groups = new Map<string, ReportGroup>();
  // The ids come from a file in the repository: only the report's own keys count ("constructor" is no text).
  const says = (id: string) => (Object.hasOwn(r.says, id) && typeof r.says[id] === 'string' ? r.says[id] : id);
  const at = (id: string) => {
    let g = groups.get(id);
    if (!g) groups.set(id, (g = { id, say: says(id), hits: [] }));
    return g;
  };
  for (const h of r.hits) at(h.check).hits.push(h);
  for (const c of r.commands ?? []) at(c.id).command = c;
  // A check whose places were all beyond the bound still says that it failed.
  for (const id of Object.keys(r.says)) at(id);
  return [...groups.values()];
}

export interface ReportLine {
  /** `quiet`: nothing failed. */
  state: 'failed' | 'passed' | 'quiet';
  title: string;
  sub?: string;
  /** Lines that broke a check, with the ones beyond the bound. */
  places: number;
  /** Something to open. */
  opens: boolean;
  round?: string;
}

/** Why the findings of an ended look were not sent on. */
const UNSENT: Partial<Record<UntilEnd, string>> = {
  cap: 'not sent, the account is at its cap',
  usage: 'not sent, the account is at its cap',
};

/** The one line a report is: on the message sent for it, or (`end`) where the rounds ended. */
export function reportLine(r: ChecksReport, how: { sent?: boolean; end?: UntilEnd } = {}): ReportLine {
  const groups = groupReport(r);
  const n = r.hits.length + (r.more ?? 0);
  const failed = groups.length > 0 || !!r.noProof;
  const unjudged = r.problems?.length ?? 0;
  if (how.end === 'passed') return { state: 'passed', title: r.proof ? 'Proof was shown' : 'Checks passed', places: 0, opens: !!r.edited || unjudged > 0 };
  if (!failed) {
    const title = r.edited || !unjudged ? "The agent changed this project's checks" : unjudged === 1 ? 'A check could not run' : `${unjudged} checks could not run`;
    return { state: 'quiet', title, places: 0, opens: unjudged > 0 };
  }
  const what = groups.length ? `${groups.length} ${groups.length === 1 ? 'check' : 'checks'} failed` : 'No proof was shown';
  if (how.end === 'rounds' && !groups.length) return { state: 'failed', title: what, sub: 'the agent was asked once', places: 0, opens: !!r.edited || unjudged > 0 };
  if (how.end === 'rounds') return { state: 'failed', title: `Still failing after ${r.rounds} ${r.rounds === 1 ? 'round' : 'rounds'}`, places: n, opens: true };
  if (how.end) return { state: 'failed', title: what, sub: UNSENT[how.end] ?? 'not sent', places: n, opens: true };
  return { state: 'failed', title: what, ...(how.sent && { sub: 'sent to the agent' }), places: n, opens: true, round: `round ${r.round} of ${r.rounds}` };
}
