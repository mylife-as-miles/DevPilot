import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { UserItem } from '../shared/protocol';
import { readCheck, type ChecksReport, type ProjectCheck } from '../shared/project-checks';
import { cannotCheck, correctionIn, correctionMessage } from '../src/features/checks/make-check';
import { checkOf, draftOf, existingWords, groupReport, lacks, lacksForTrial, reportLine, splitGlobs, whereWords } from '../src/features/checks/words';

const hit = (check: string, line: number) => ({ check, path: 'src/a.ts', line, text: 'x' });
const report = (over: Partial<ChecksReport> = {}): ChecksReport => ({ round: 1, rounds: 2, hits: [], says: {}, ...over });

describe('what a report says', () => {
  it('counts checks in the title and places at the end', () => {
    const r = report({ hits: [hit('a', 1), hit('a', 2), hit('b', 3)], more: 4, says: { a: 'Not a', b: 'Not b' } });
    expect(reportLine(r, { sent: true })).toEqual({ state: 'failed', title: '2 checks failed', sub: 'sent to the agent', places: 7, opens: true, round: 'round 1 of 2' });
    expect(reportLine(report({ hits: [hit('a', 1)], says: { a: 'Not a' } }), { sent: true }).title).toBe('1 check failed');
  });

  it('ends in words of its own', () => {
    const r = report({ hits: [hit('a', 1)], says: { a: 'Not a' }, round: 2 });
    expect(reportLine(r, { end: 'rounds' }).title).toBe('Still failing after 2 rounds');
    expect(reportLine(r, { end: 'cap' })).toMatchObject({ state: 'failed', title: '1 check failed', sub: 'not sent, the account is at its cap', places: 1, opens: true });
    expect(reportLine(r, { end: 'stopped' })).toMatchObject({ state: 'failed', sub: 'not sent', opens: true });
    expect(reportLine(report(), { end: 'passed' })).toEqual({ state: 'passed', title: 'Checks passed', places: 0, opens: false });
  });

  it('says that no proof was shown when nothing else failed', () => {
    expect(reportLine(report({ noProof: true }), { sent: true }).title).toBe('No proof was shown');
    // A round that asked for proof alone is no failed or passed check.
    expect(reportLine(report({ noProof: true, round: 1, rounds: 1 }), { end: 'rounds' })).toMatchObject({ title: 'No proof was shown', sub: 'the agent was asked once', opens: false });
    expect(reportLine(report({ proof: true }), { end: 'passed' })).toMatchObject({ state: 'passed', title: 'Proof was shown' });
    expect(reportLine(report({ noProof: true, hits: [hit('a', 1)], says: { a: 'Not a' } })).title).toBe('1 check failed');
  });

  it('names what stands alone: a changed file, or checks that could not run', () => {
    expect(reportLine(report({ edited: true }))).toEqual({ state: 'quiet', title: "The agent changed this project's checks", places: 0, opens: false });
    expect(reportLine(report({ problems: ['One.'] }))).toMatchObject({ state: 'quiet', title: 'A check could not run', opens: true });
    expect(reportLine(report({ problems: ['One.', 'Two.'] })).title).toBe('2 checks could not run');
    expect(reportLine(report({ edited: true, problems: ['One.'] }))).toMatchObject({ title: "The agent changed this project's checks", opens: true });
    expect(reportLine(report({ problems: ['One.'] }), { end: 'passed' })).toMatchObject({ state: 'passed', opens: true });
  });

  it('groups places by check, commands too, and reads ids as plain names', () => {
    const command = { id: 'lint', command: 'pnpm lint', round: 1, rounds: 3, passed: false, durationMs: 5, output: 'no' };
    const r = report({ hits: [hit('b', 1), hit('constructor', 2), hit('b', 3)], says: { b: 'Not b', gone: 'Cut away', lint: 'Lint passes' }, commands: [command] });
    expect(groupReport(r).map((g) => [g.id, g.say, g.hits.length, !!g.command])).toEqual([
      ['b', 'Not b', 2, false],
      ['constructor', 'constructor', 1, false],
      ['lint', 'Lint passes', 0, true],
      ['gone', 'Cut away', 0, false],
    ]);
  });
});

describe('the words of a check', () => {
  it('says how much breaks it today', () => {
    expect(existingWords({})).toBe('Nothing breaks it today');
    expect(existingWords({ existing: 1 })).toBe('1 place breaks it today');
    expect(existingWords({ existing: 3 })).toBe('3 places break it today');
    expect(existingWords({ existing: 200, more: true })).toBe('200+ places break it today');
  });

  it('says where it applies', () => {
    const ban: ProjectCheck = { id: 'a', kind: 'ban', say: 'No', pattern: 'x', bad: 'x' };
    expect(whereWords(ban)).toBe('Every text file');
    expect(whereWords({ ...ban, files: ['*.ts', '*.tsx'], except: ['*.test.ts'] })).toBe('*.ts, *.tsx, not *.test.ts');
    expect(whereWords({ id: 'l', kind: 'command', say: 'Lint', run: 'pnpm lint' })).toBe('After any change');
    expect(whereWords({ id: 'l', kind: 'command', say: 'Lint', run: 'pnpm lint', files: ['src/'] })).toBe('After changes to src/');
  });
});

describe('the form', () => {
  it('gives back the check it was opened with', () => {
    const ban: ProjectCheck = { id: 'a', kind: 'ban', say: 'No', off: true, pattern: ' x{1,2}', ignoreCase: true, files: ['*.{ts,tsx}', 'src/'], except: ['*.test.ts'], bad: '  x', good: 'y ' };
    const run: ProjectCheck = { id: 'l', kind: 'command', say: 'Lint', run: 'pnpm lint', files: ['*.ts'] };
    expect(checkOf(draftOf(ban), 'a', true)).toEqual(ban);
    expect(checkOf(draftOf(run), 'l')).toEqual(run);
  });

  it('writes nothing for an empty field, so the file reads clean', () => {
    const check = checkOf({ ...draftOf(), say: ' No\n x ', pattern: 'x', bad: 'x', good: '  ' }, 'a');
    expect(check).toEqual({ id: 'a', kind: 'ban', say: 'No x', pattern: 'x', bad: 'x' });
    expect(readCheck(check)).toEqual({ check });
  });

  it('reads file patterns by commas and lines, not inside braces', () => {
    expect(splitGlobs('src/**, *.{ts,tsx}\n lib/ ,, src/**')).toEqual(['src/**', '*.{ts,tsx}', 'lib/']);
    expect(splitGlobs('')).toEqual([]);
  });

  it('says the first thing that is missing', () => {
    const d = draftOf();
    expect(lacks(d)).toBe('Say what to do instead.');
    expect(lacks({ ...d, say: 'No' })).toBe('Add a pattern.');
    expect(lacks({ ...d, say: 'No', pattern: 'x' })).toBe('Add a line it must catch.');
    expect(lacks({ ...d, say: 'No', pattern: 'x', bad: 'x' })).toBeNull();
    expect(lacks({ ...d, say: 'No', kind: 'command' })).toBe('Add the command to run.');
    // A pattern is tried before its sentence is written.
    expect(lacksForTrial({ ...d, pattern: 'x', bad: 'x' })).toBeNull();
  });
});

describe('a correction becomes a check', () => {
  const item = (over: Partial<UserItem>) => ({ type: 'user', id: 'u', ts: 1, text: 'Do not focus from a timer', ...over }) as UserItem;

  it('sends the words in the name of the person, bounded', () => {
    expect(correctionMessage('  Do not focus from a timer ')).toBe('Turn this correction into a check: Do not focus from a timer');
    expect(correctionMessage('a'.repeat(9000)).length).toBeLessThan(2100);
  });

  it('is offered on words of the person alone', () => {
    expect(correctionIn(item({}))).toBe('Do not focus from a timer');
    expect(correctionIn(item({ text: '/compact' }))).toBeNull();
    expect(correctionIn(item({ text: correctionMessage('No') }))).toBeNull();
    expect(correctionIn(item({ state: 'queued' }))).toBeNull();
    expect(correctionIn(item({ until: { project: report({ hits: [hit('a', 1)], says: { a: 'Not a' } }) } as UserItem['until'] }))).toBeNull();
  });

  it('is refused in words where no agent can propose one', () => {
    expect(cannotCheck({ provider: 'claude' }, {})).toBeNull();
    expect(cannotCheck({ provider: 'codex' }, {})).toBeNull();
    // A Codex thread keeps the tools it began with: one from before has no way to propose.
    expect(cannotCheck({ provider: 'codex', providerSessionId: 'th1' }, {})).toContain('new chat');
    expect(cannotCheck({ provider: 'codex', providerSessionId: 'th1', ownTools: { thread: 'th1', names: ['propose_check'] } }, {})).toBeNull();
    expect(cannotCheck({ provider: 'opencode' }, {})).toContain('cannot propose');
    expect(cannotCheck({ provider: 'claude', custom: true }, {})).toContain('no checks');
    expect(cannotCheck({ provider: 'claude' }, { projectChecks: false })).toBe('Checks are off in Settings.');
  });
});

describe('the look', () => {
  const css = readFileSync('src/features/checks/checks.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  it('uses tokens and no colour, uppercase or spaced label of its own', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i);
    expect(css).not.toMatch(/uppercase|:has\(/);
    expect([...css.matchAll(/letter-spacing:\s*([^;]+)/g)].map((m) => m[1])).toEqual(['-0.01em']);
  });
});
