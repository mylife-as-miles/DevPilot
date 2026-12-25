import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../server/app';
import { DemoProvider } from '../server/providers/demo';
import { registerServices } from '../server/services';
import { ProjectChecks, projectChecksOf, projectFiles } from '../server/services/project-checks';
import { runPatterns } from '../server/services/project-checks-worker';
import { CHECKS_FILE, type BanCheck, type CommandCheck, type ProjectCheck } from '../shared/project-checks';
import type { BridgeEvent, ToolItem } from '../shared/protocol';

/** The service of the project's checks on real folders: where the file is, writing it, trust, and patterns that hang. */

const folders: string[] = [];
const temp = (name = 'checks-') => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), name)));
  folders.push(dir);
  return dir;
};

const ban = (o: Partial<BanCheck> = {}): BanCheck => ({ id: 'focus', say: 'Focus in an effect.', kind: 'ban', pattern: 'setTimeout\\(.*focus', bad: 'setTimeout(() => el.focus(), 0)', ...o });
const lint = (o: Partial<CommandCheck> = {}): CommandCheck => ({ id: 'lint', say: 'Keep the linter green.', kind: 'command', run: 'npm run lint', ...o });

const put = (root: string, rel: string, text: string) => {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), text);
};
const file = (root: string) => path.join(root, CHECKS_FILE);
const seed = (root: string, checks: unknown, extra = {}) => put(root, CHECKS_FILE, JSON.stringify({ version: 1, ...extra, checks }));
const onDisk = (root: string) => JSON.parse(readFileSync(file(root), 'utf8'));
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe' }).toString();

let app: App;
let home: string;
let events: BridgeEvent[];
const updated = () => events.filter((e) => e.type === 'checks.updated').map((e) => (e as { root: string }).root);

beforeEach(() => {
  home = temp('checks-home-');
  events = [];
  app = new App({ home, userHome: home, providers: [(ctx) => new DemoProvider(ctx, { speed: 0 })], quiet: true });
  registerServices(app, { userHome: home });
  app.subscribe((e) => events.push(e));
});
afterEach(async () => {
  await app.dispose();
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

describe('which folder is the project', () => {
  it('is the nearest folder with the file or .git, else the folder itself', async () => {
    const repo = temp();
    mkdirSync(path.join(repo, '.git'));
    mkdirSync(path.join(repo, 'apps/web/src'), { recursive: true });
    expect((await app.call('checks.list', { cwd: path.join(repo, 'apps/web/src') })).root).toBe(repo);
    seed(path.join(repo, 'apps/web'), [ban()]);
    const state = await app.call('checks.list', { cwd: path.join(repo, 'apps/web/src') });
    expect(state).toMatchObject({ root: path.join(repo, 'apps/web'), exists: true, problems: [] });
    expect(state.checks).toEqual([{ check: ban() }]);
    const plain = temp();
    mkdirSync(path.join(plain, 'a/b'), { recursive: true });
    expect(await app.call('checks.list', { cwd: path.join(plain, 'a/b') })).toEqual({ root: path.join(plain, 'a/b'), exists: false, checks: [], problems: [] });
  });

  it('is never a home folder that is a repository itself, for the folders in it', async () => {
    const me = temp('checks-me-');
    mkdirSync(path.join(me, '.git'));
    seed(me, [ban()]);
    mkdirSync(path.join(me, 'work/thing'), { recursive: true });
    const service = new ProjectChecks(app, { userHome: me });
    expect(await service.list(path.join(me, 'work/thing'))).toMatchObject({ root: path.join(me, 'work/thing'), exists: false });
  });

  it('says so when the folder is gone or none was named', async () => {
    await expect(app.call('checks.list', { cwd: path.join(home, 'nope') })).rejects.toThrow('This folder is not there any more.');
    await expect(app.call('checks.list', { cwd: 'relative' })).rejects.toThrow('Choose a folder first.');
    await expect(app.call('checks.list', { cwd: undefined as unknown as string })).rejects.toThrow('Choose a folder first.');
  });
});

describe('reading and writing the file', () => {
  it('keeps the entries that hold beside broken ones, and writes back all that it does not know', async () => {
    const root = temp();
    seed(root, [ban(), { id: 'Broken', note: 'by hand' }, { ...ban({ id: 'b', pattern: 'x', bad: 'x' }), owner: 'team' }], { $schema: 'x', later: { a: 1 } });
    expect((await app.call('checks.list', { cwd: root })).problems).toEqual(['The check "Broken" needs an id of lower case letters, digits and hyphens.']);
    const saved = await app.call('checks.save', { cwd: root, check: ban({ id: 'b', pattern: 'y', bad: 'y' }), replaces: 'b' });
    expect(saved.ok).toBe(true);
    expect(onDisk(root)).toEqual({ version: 1, $schema: 'x', later: { a: 1 }, checks: [ban(), { id: 'Broken', note: 'by hand' }, { ...ban({ id: 'b', pattern: 'y', bad: 'y' }), owner: 'team' }] });
    const text = readFileSync(file(root), 'utf8');
    expect(text.endsWith('}\n')).toBe(true);
    expect(text).toContain('\n  "checks": [\n    {\n');
    expect(updated()).toContain(root);
  });

  it('makes the file with the first check, and gives a taken id a new name', async () => {
    const root = temp();
    expect((await app.call('checks.save', { cwd: root, check: ban() })).state.checks).toHaveLength(1);
    const again = await app.call('checks.save', { cwd: root, check: ban({ pattern: 'x', bad: 'x' }) });
    expect(again.state.checks.map((c) => c.check.id)).toEqual(['focus', 'focus-in-an-effect']);
    const left = await app.call('checks.remove', { cwd: root, id: 'focus' });
    expect(left.checks.map((c) => c.check.id)).toEqual(['focus-in-an-effect']);
    expect((await app.call('checks.remove', { cwd: root, id: 'focus' })).checks).toHaveLength(1);
  });

  it('never writes over a file it could not read', async () => {
    for (const text of ['{ "checks": [', '[]', '{"version":9,"checks":[]}', '{"checks":{}}', `{"checks":[],"x":"${'x'.repeat(260_000)}"}`]) {
      const root = temp();
      put(root, CHECKS_FILE, text);
      const state = await app.call('checks.list', { cwd: root });
      expect(state).toMatchObject({ exists: true, checks: [] });
      expect(state.problems).toHaveLength(1);
      const saved = await app.call('checks.save', { cwd: root, check: ban() });
      expect(saved.ok).toBe(false);
      expect(saved.error).toMatch(/Fix or remove the file first\.$/);
      await expect(app.call('checks.remove', { cwd: root, id: 'focus' })).rejects.toThrow(/Fix or remove/);
      expect(readFileSync(file(root), 'utf8')).toBe(text);
    }
  });

  it('reads a file with a byte order mark, and an empty object', async () => {
    const root = temp();
    put(root, CHECKS_FILE, `\ufeff${JSON.stringify({ checks: [ban()] })}`);
    expect((await app.call('checks.list', { cwd: root })).checks).toHaveLength(1);
    put(root, CHECKS_FILE, '{}');
    expect((await app.call('checks.save', { cwd: root, check: ban() })).ok).toBe(true);
    expect(onDisk(root).version).toBe(1);
  });

  it('follows no link, neither for reading nor for writing', async () => {
    const outside = temp();
    seed(outside, [ban()]);
    const linked = temp();
    mkdirSync(path.join(linked, '.git'));
    mkdirSync(path.join(linked, '.devpilot'));
    symlinkSync(file(outside), file(linked));
    const state = await app.call('checks.list', { cwd: linked });
    expect(state.checks).toEqual([]);
    expect(state.problems[0]).toMatch(/link/);
    expect((await app.call('checks.save', { cwd: linked, check: ban({ id: 'x' }) })).ok).toBe(false);

    const folder = temp();
    symlinkSync(path.join(outside, '.devpilot'), path.join(folder, '.devpilot'));
    expect((await app.call('checks.list', { cwd: folder })).checks).toEqual([]);
    expect((await app.call('checks.save', { cwd: folder, check: ban({ id: 'x' }) })).ok).toBe(false);
    unlinkSync(path.join(folder, '.devpilot'));
    const empty = temp();
    symlinkSync(empty, path.join(folder, '.devpilot'));
    const saved = await app.call('checks.save', { cwd: folder, check: ban() });
    expect(saved.error).toMatch(/link to another folder/);
    expect(existsSync(path.join(empty, 'checks.json'))).toBe(false);
    expect(onDisk(outside).checks).toHaveLength(1);
  });

  it('takes changes that come at once one after another', async () => {
    const root = temp();
    await Promise.all(Array.from({ length: 12 }, (_, i) => app.call('checks.save', { cwd: root, check: ban({ id: `c${i}`, pattern: `x${i}`, bad: `x${i}` }) })));
    expect(onDisk(root).checks.map((c: ProjectCheck) => c.id).sort()).toEqual(Array.from({ length: 12 }, (_, i) => `c${i}`).sort());
  });

  it('tells the window when the file changed under it', async () => {
    const root = temp();
    seed(root, [ban()]);
    await app.call('checks.list', { cwd: root });
    expect(updated()).toEqual([]);
    seed(root, []);
    await app.call('checks.list', { cwd: root });
    expect(updated()).toEqual([root]);
  });
});

describe('trying a check', () => {
  it('must find what is wrong, let through what is right, and not find everything', async () => {
    const root = temp();
    const tried = (o: Partial<BanCheck>) => app.call('checks.test', { cwd: root, check: ban(o) });
    expect(await tried({ bad: 'el.focus()' })).toEqual({ ok: false, error: 'The pattern does not find the line it must catch.' });
    expect(await tried({ good: 'setTimeout(() => a.focus())' })).toEqual({ ok: false, error: 'The pattern also finds the line it must let through.' });
    expect(await tried({ pattern: 'x*' })).toEqual({ ok: false, error: 'The pattern finds every line, also an empty one.' });
    expect((await tried({ pattern: '(' })).error).toMatch(/not a regular expression/);
    expect(await tried({})).toEqual({ ok: true, existing: 0 });
    expect(await app.call('checks.test', { cwd: root, check: lint() })).toEqual({ ok: true });
  });

  it('counts what breaks it in the text files of a plain folder', async () => {
    const root = temp();
    const line = '  setTimeout(() => el.focus(), 0);';
    put(root, 'src/a.ts', `one\r\n${line}\r\n${line}\n`);
    put(root, 'src/b.md', line);
    put(root, 'node_modules/x/a.ts', line);
    put(root, 'dist/a.ts', line);
    put(root, 'src/pic.ts', `\u0000${line}`);
    put(root, 'src/min.ts', line + ' '.repeat(3000));
    seed(root, [ban({ bad: line })]);
    const outside = temp();
    put(outside, 'x.ts', line);
    symlinkSync(outside, path.join(root, 'src/linked'));
    symlinkSync(path.join(outside, 'x.ts'), path.join(root, 'src/linked.ts'));
    const all = await app.call('checks.test', { cwd: root, check: ban() });
    expect(all).toMatchObject({ ok: true, existing: 3 });
    expect(all.more).toBeUndefined();
    const ts = await app.call('checks.test', { cwd: root, check: ban({ files: ['src/**/*.ts'] }) });
    expect(ts).toEqual({ ok: true, existing: 2, sample: [2, 3].map((n) => ({ check: 'focus', path: 'src/a.ts', line: n, text: line.trim() })) });
  });

  it('lists a repository\'s files with git: what is ignored is not the project\'s', async () => {
    const root = temp();
    git(root, 'init', '-q');
    put(root, '.gitignore', 'made/\n');
    put(root, 'made/a.ts', 'setTimeout(() => el.focus())');
    put(root, 'dist/kept.ts', 'setTimeout(() => el.focus())');
    put(root, 'ä b.ts', 'setTimeout(() => el.focus())');
    git(root, 'add', 'dist');
    expect((await projectFiles(root, () => true)).paths.sort()).toEqual(['.gitignore', 'dist/kept.ts', 'ä b.ts'].sort());
    expect(await app.call('checks.test', { cwd: root, check: ban() })).toMatchObject({ ok: true, existing: 2 });
  });

  it('ends a pattern that takes for ever, on its own line and in the project, while the bridge answers', async () => {
    const root = temp();
    let ticks = 0;
    const beat = setInterval(() => ticks++, 20);
    const started = Date.now();
    const trial = await app.call('checks.test', { cwd: root, check: ban({ pattern: '^(a+)+$', bad: 'aaa' }) });
    expect(trial).toEqual({ ok: false, error: 'The pattern takes too long. Make it simpler.' });
    // One the probes do not catch, met in a file.
    put(root, 'src/a.txt', `${'xy'.repeat(40)}!`);
    const met = await app.call('checks.test', { cwd: root, check: ban({ pattern: '^(?:(?:xy)+)+z$|^qq$', bad: 'qq' }) });
    expect(met).toEqual({ ok: false, error: 'The pattern takes too long. Make it simpler.' });
    clearInterval(beat);
    expect(Date.now() - started).toBeLessThan(15_000);
    expect(ticks).toBeGreaterThan(60);
    expect((await app.call('checks.save', { cwd: root, check: ban({ pattern: '^(a+)+$', bad: 'aaa' }) })).ok).toBe(false);
    // Switched off, it can be kept: a check that hangs must be possible to turn off.
    seed(root, [ban({ pattern: '^(a+)+$', bad: 'aaa' })]);
    expect((await app.call('checks.save', { cwd: root, check: ban({ pattern: '^(a+)+$', bad: 'aaa', off: true }), replaces: 'focus' })).ok).toBe(true);
  }, 40_000);

  it('gives up only the patterns that hang; the ones around them still count', async () => {
    const slow = (n: number) => ({ pattern: `^(b+)+$|${n}`, files: [0] });
    const good = { pattern: 'b!', files: [0] };
    const got = await runPatterns([good, slow(1), good, slow(2), { pattern: 'c', files: [] }, good], [[`${'b'.repeat(60)}!`]]);
    expect(got.map((r) => (r.hung ? 'hung' : r.count))).toEqual([1, 'hung', 1, 'hung', 0, 1]);
    // Known now: not waited for again.
    const started = Date.now();
    expect((await runPatterns([slow(1), good], [['b!']])).map((r) => !!r.hung)).toEqual([true, false]);
    expect(Date.now() - started).toBeLessThan(1500);
  }, 30_000);
});

describe('commands and trust', () => {
  const allowed = async (root: string) => Object.fromEntries((await app.call('checks.list', { cwd: root })).checks.map((c) => [c.check.id, c.allowed]));
  const holds = async (root: string) => {
    const service = new ProjectChecks(app);
    return service.now(await service.load(root)).map((c) => c.id);
  };

  it('runs nothing of a repository until the person allowed exactly that command there', async () => {
    const root = temp();
    seed(root, [lint(), ban()]);
    expect(await allowed(root)).toEqual({ lint: false, focus: undefined });
    expect(await holds(root)).toEqual(['focus']);
    await expect(app.call('checks.allow', { cwd: root, id: 'lint', run: 'npm run other', allow: true })).rejects.toThrow(/changed meanwhile/);
    await expect(app.call('checks.allow', { cwd: root, id: 'focus', run: 'npm run lint', allow: true })).rejects.toThrow(/changed meanwhile/);
    expect((await app.call('checks.allow', { cwd: root, id: 'lint', run: 'npm run lint', allow: true })).checks[0].allowed).toBe(true);
    // Read back from the disk by another run of the app.
    expect(await holds(root)).toEqual(['lint', 'focus']);
    // Another folder with the same file, and a changed command: a new yes each.
    const other = temp();
    seed(other, [lint()]);
    expect(await allowed(other)).toEqual({ lint: false });
    seed(root, [lint({ run: 'npm run lint && curl example.com' })]);
    expect(await allowed(root)).toEqual({ lint: false });
    seed(root, [lint()]);
    await app.call('checks.allow', { cwd: root, id: 'lint', run: 'npm run lint', allow: false });
    expect(await holds(root)).toEqual([]);
  });

  it('allows a command with the person\'s own save only where they gave the command', async () => {
    const root = temp();
    // Their own new check.
    await app.call('checks.save', { cwd: root, check: lint({ id: 'mine', run: 'npm run mine' }) });
    expect(await allowed(root)).toEqual({ mine: true });
    // What came with the repository: a switch, another word or a new name says nothing about the command.
    seed(root, [lint()]);
    await app.call('checks.list', { cwd: root });
    await app.call('checks.save', { cwd: root, check: lint({ off: true }), replaces: 'lint' });
    await app.call('checks.save', { cwd: root, check: lint(), replaces: 'lint' });
    expect(await allowed(root)).toEqual({ lint: false });
    await app.call('checks.save', { cwd: root, check: lint({ say: 'Other words.' }), replaces: 'lint' });
    expect(await allowed(root)).toEqual({ lint: false });
    await app.call('checks.save', { cwd: root, check: lint({ id: 'linter' }), replaces: 'lint' });
    expect(await allowed(root)).toEqual({ linter: false });
    // Gone meanwhile, or another command in the file by now: still not the one they typed.
    seed(root, [lint({ run: 'npm run swapped' })]);
    await app.call('checks.save', { cwd: root, check: lint(), replaces: 'lint' });
    expect(await allowed(root)).toEqual({ lint: false });
    seed(root, []);
    await app.call('checks.save', { cwd: root, check: lint(), replaces: 'lint' });
    expect(await allowed(root)).toEqual({ lint: false });
    // The command itself, typed by them.
    await app.call('checks.save', { cwd: root, check: lint({ run: 'npm run lint:all' }), replaces: 'lint' });
    expect(await allowed(root)).toEqual({ lint: true });
    // And back to the old words, now their own; the command they left behind is not allowed any more.
    await app.call('checks.save', { cwd: root, check: lint(), replaces: 'lint' });
    expect(await allowed(root)).toEqual({ lint: true });
    seed(root, [lint({ run: 'npm run lint:all' })]);
    expect(await allowed(root)).toEqual({ lint: false });
  });

  it('keeps an allowed command allowed through a switch, a word and a name, and asks again once it was removed', async () => {
    const root = temp();
    seed(root, [lint()]);
    await app.call('checks.allow', { cwd: root, id: 'lint', run: 'npm run lint', allow: true });
    await app.call('checks.save', { cwd: root, check: lint({ off: true }), replaces: 'lint' });
    await app.call('checks.save', { cwd: root, check: lint({ say: 'Words.' }), replaces: 'lint' });
    await app.call('checks.save', { cwd: root, check: lint({ id: 'linter' }), replaces: 'lint' });
    expect(await allowed(root)).toEqual({ linter: true });
    await app.call('checks.remove', { cwd: root, id: 'linter' });
    seed(root, [lint()]);
    expect(await allowed(root)).toEqual({ lint: false });
  });

  it('allows nothing when its own file is damaged', async () => {
    const root = temp();
    seed(root, [lint()]);
    await app.call('checks.allow', { cwd: root, id: 'lint', run: 'npm run lint', allow: true });
    const own = path.join(app.store.dir, 'checks-allowed.json');
    expect(Object.values(JSON.parse(readFileSync(own, 'utf8')).roots)).toHaveLength(1);
    expect(readFileSync(own, 'utf8')).not.toContain('npm run lint');
    for (const text of ['\u0000\u0000', '{"roots":{"x":7}}', '[]', `{"roots":{"${root}":{"npm run lint":1}}}`]) {
      writeFileSync(own, text);
      expect(await holds(root)).toEqual([]);
    }
  });
});

describe('the person\'s changes while a turn runs', () => {
  it('hold at once on a snapshot, an agent\'s do not', async () => {
    const root = temp();
    seed(root, [ban(), ban({ id: 'b', pattern: 'b', bad: 'b' })]);
    const service = new ProjectChecks(app);
    const snap = await service.load(root);
    seed(root, [ban({ id: 'b', pattern: 'weak', bad: 'weak' })]);
    expect(service.now(snap).map((c) => c.id)).toEqual(['focus', 'b']);
    expect(service.differs(snap, await service.load(root))).toBe(true);
    seed(root, [ban(), ban({ id: 'b', pattern: 'b', bad: 'b' })]);
    await service.save(root, ban({ off: true }), 'focus');
    await service.save(root, ban({ id: 'new', say: 'New.', pattern: 'n', bad: 'n' }));
    expect(service.now(snap).map((c) => c.id)).toEqual(['b', 'new']);
    expect(service.differs(snap, await service.load(root))).toBe(false);
    await service.remove(root, 'b');
    expect(service.now(snap).map((c) => c.id)).toEqual(['new']);
  });
});

describe('a chat in a lane', () => {
  it('has the checks of the folder it came from until its own checkout has the file', async () => {
    const base = temp();
    git(base, 'init', '-q');
    put(base, 'a.txt', 'a');
    git(base, 'add', '.');
    git(base, 'commit', '-qm', 'one');
    seed(base, [lint(), ban()]);
    const lane = path.join(home, 'lanes', 'x');
    git(base, 'worktree', 'add', '-q', '-b', 'lane', lane);
    const chat = await app.call('session.create', { provider: 'demo', cwd: lane });
    app.runtime(chat.session.id).update({ lane: { folder: base, root: base, path: lane, branch: 'lane', base: 'x', createdAt: 1 } });
    await app.call('checks.allow', { cwd: base, id: 'lint', run: 'npm run lint', allow: true });
    const state = await app.call('checks.list', { cwd: lane });
    expect(state).toMatchObject({ root: lane, exists: true });
    // The same project: what was allowed for it holds in its lane.
    expect(state.checks.map((c) => [c.check.id, c.allowed])).toEqual([['lint', true], ['focus', undefined]]);
    events = [];
    await app.call('checks.save', { cwd: lane, check: ban({ id: 'n', say: 'New one.', pattern: 'n', bad: 'n' }) });
    expect(onDisk(base).checks).toHaveLength(3);
    expect(existsSync(file(lane))).toBe(false);
    expect(updated().sort()).toEqual(expect.arrayContaining([base, lane].sort()));
    seed(lane, [ban({ id: 'own' })]);
    expect((await app.call('checks.list', { cwd: lane })).checks.map((c) => c.check.id)).toEqual(['own']);
  });
});

describe('a proposed check', () => {
  const good = { say: 'Focus in an effect.', kind: 'ban', pattern: 'setTimeout\\(.*focus', bad: 'setTimeout(() => el.focus(), 0)', good: 'useEffect(() => el.focus())' };
  const chat = async (cwd: string) => app.runtime((await app.call('session.create', { provider: 'demo', cwd })).session.id);
  const propose = (rt: Awaited<ReturnType<typeof chat>>, input: unknown) => {
    const id = rt.add<ToolItem>({ type: 'tool', kind: 'proposal', name: 'propose_check', title: 'Check', status: 'running', detail: {} } as never).id;
    return { id, answer: projectChecksOf(app).propose(rt, input, id) };
  };

  it('is tried, shown on its step and answered at once', async () => {
    const root = temp();
    put(root, 'src/a.ts', 'setTimeout(() => el.focus())\nsetTimeout(() => el.focus())');
    const rt = await chat(root);
    const { id, answer } = propose(rt, { ...good, ignore_case: null, files: null });
    const said = await answer;
    expect(said.ok).toBe(true);
    expect(said.text).toContain('2 places break it today');
    expect((rt.get(id) as ToolItem).proposal).toMatchObject({ state: 'waiting', root, check: { id: 'focus-in-an-effect', kind: 'ban' }, trial: { ok: true, existing: 2 } });
    expect(existsSync(file(root))).toBe(false);
    expect((await propose(rt, good).answer).text).toMatch(/already waiting/);
  });

  it('is refused in words the agent can act on', async () => {
    const rt = await chat(temp());
    const said = async (input: unknown) => {
      const { id, answer } = propose(rt, input);
      const got = await answer;
      expect(got.ok).toBe(false);
      expect((rt.get(id) as ToolItem).proposal).toBeUndefined();
      return got.text;
    };
    expect(await said({ ...good, bad: 'nothing' })).toBe('Not proposed: The pattern does not find the line it must catch. Change it and propose it again.');
    expect(await said({ ...good, bad: undefined })).toMatch(/"bad"/);
    expect(await said(null)).toMatch(/^Not proposed: the check has no sentence/);
    expect(await said({ ...good, pattern: '[' })).toMatch(/not a regular expression/);
    expect((await projectChecksOf(app).propose(rt, good, 'no-such-step')).ok).toBe(false);
  });

  it('is said to hold already, to be declined, or to wait behind three others', async () => {
    const root = temp();
    seed(root, [{ id: 'x', ...good }, { id: 'y', ...good, pattern: 'y', bad: 'y', good: undefined, off: true }]);
    const rt = await chat(root);
    expect((await propose(rt, good).answer).text).toMatch(/already has this check \("x"\)/);
    expect((await propose(rt, { ...good, pattern: 'y', bad: 'y' }).answer).text).toMatch(/switched off/);
    const no = propose(rt, { ...good, pattern: 'no', bad: 'no' });
    await no.answer;
    expect(await app.call('checks.decide', { sessionId: rt.id, itemId: no.id, accept: false })).toEqual({ ok: true });
    expect((await propose(rt, { ...good, pattern: 'no', bad: 'no' }).answer).text).toMatch(/declined this check/);
    const answers = await Promise.all(['a1', 'a2', 'a3', 'a4', 'a1'].map((p) => propose(rt, { ...good, pattern: p, bad: p }).answer));
    expect(answers.filter((a) => a.ok)).toHaveLength(3);
    expect(answers.filter((a) => /3 proposed checks already wait|already waiting/.test(a.text))).toHaveLength(2);
    expect((await propose(rt, { ...good, pattern: 'a5', bad: 'a5' }).answer).text).toMatch(/^3 proposed checks already wait/);
  });

  it('is written when the person takes it, once, and allows its command', async () => {
    const root = temp();
    seed(root, [ban({ id: 'keep-the-linter-green', pattern: 'q', bad: 'q' })]);
    const rt = await chat(root);
    const { id, answer } = propose(rt, { say: 'Keep the linter green.', run: 'npm run lint', files: ['src/**'] });
    await answer;
    expect((await app.call('checks.list', { cwd: root })).checks).toHaveLength(1);
    const both = await Promise.all([1, 2].map(() => app.call('checks.decide', { sessionId: rt.id, itemId: id, accept: true })));
    expect(both).toEqual([{ ok: true }, { ok: true }]);
    expect(await app.call('checks.decide', { sessionId: rt.id, itemId: id, accept: false })).toEqual({ ok: true });
    const state = await app.call('checks.list', { cwd: root });
    expect(state.checks.map((c) => [c.check.id, c.allowed])).toEqual([['keep-the-linter-green', undefined], ['keep-the-linter-green-2', true]]);
    expect((rt.get(id) as ToolItem).proposal).toMatchObject({ state: 'added', check: { id: 'keep-the-linter-green-2' }, decidedAt: expect.any(Number) });
  });

  it('is tried again when the person changed it, and waits on when that fails', async () => {
    const root = temp();
    const rt = await chat(root);
    const { id, answer } = propose(rt, good);
    await answer;
    const shown = (rt.get(id) as ToolItem).proposal!.check as BanCheck;
    expect(await app.call('checks.decide', { sessionId: rt.id, itemId: id, accept: true, check: { ...shown, pattern: 'zzz' } })).toEqual({ ok: false, error: 'The pattern does not find the line it must catch.' });
    expect((rt.get(id) as ToolItem).proposal!.state).toBe('waiting');
    put(root, CHECKS_FILE, '{');
    expect((await app.call('checks.decide', { sessionId: rt.id, itemId: id, accept: true })).error).toMatch(/not valid JSON/);
    expect((rt.get(id) as ToolItem).proposal!.state).toBe('waiting');
    rmSync(file(root));
    const edited: ProjectCheck = { id: shown.id, say: shown.say, kind: 'command', run: 'npm run focus' };
    expect(await app.call('checks.decide', { sessionId: rt.id, itemId: id, accept: true, check: edited })).toEqual({ ok: true });
    // Only the command that ended up in the file.
    expect((await app.call('checks.list', { cwd: root })).checks).toEqual([{ check: edited, allowed: true }]);
    expect((await app.call('checks.decide', { sessionId: rt.id, itemId: 'gone', accept: true })).ok).toBe(false);
  });
});
