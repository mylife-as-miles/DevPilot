import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../server/app';
import { CheckLoop, LOOK, type CheckLoopHost } from '../server/core/check-loop';
import { SessionRuntime } from '../server/core/runtime';
import type { CheckOutcome } from '../server/core/until';
import { registerServices } from '../server/services';
import { ProjectChecks } from '../server/services/project-checks';
import { DemoProvider } from '../server/providers/demo';
import { makeFileDiff } from '../shared/diff';
import type { ProofClaim } from '../shared/proof';
import { CHECKS_FILE, type BanCheck, type CommandCheck, type ProjectCheck } from '../shared/project-checks';
import type { FileDiff, NoticeItem, SessionMeta, ToolItem, UserItem } from '../shared/protocol';

/** The project's checks after each turn: with a fake chat whose "agent" is the test, and in the app with the Demo agent. */

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});
const temp = (name = 'loop-') => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), name)));
  cleanups.push(() => rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  return dir;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => unknown, what: string, ms = 8000) {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`Waited too long for ${what}`);
    await sleep(5);
  }
}

const focus: BanCheck = { id: 'focus', say: 'Focus in an effect.', kind: 'ban', pattern: 'setTimeout\\(.*focus', bad: 'setTimeout(() => el.focus())' };
const lint: CommandCheck = { id: 'lint', say: 'Keep the linter green.', kind: 'command', run: 'npm run lint', files: ['src/**'] };
const BAD = '  setTimeout(() => el.focus());';

interface Options {
  checks?: ProjectCheck[] | null;
  on?: boolean;
  proof?: boolean;
  run?: (command: string, signal: AbortSignal) => Promise<CheckOutcome>;
  busy?: () => boolean;
  capped?: () => string | undefined;
  settle?: () => Promise<void>;
  send?: (wanted: () => boolean) => Promise<void>;
  cwd?: string;
  /** Whether a round begins its turn by itself. */
  begins?: boolean;
}

/** A loop on a real runtime, the real service and a real folder. `turn(…)` is one turn of the agent's. */
function harness(o: Options = {}) {
  const root = temp();
  mkdirSync(path.join(root, '.git'));
  const home = temp('loop-home-');
  const put = (rel: string, text: string) => {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  };
  const file = (checks: unknown) => put(CHECKS_FILE, JSON.stringify({ version: 1, checks }));
  if (o.checks !== null) file(o.checks ?? [focus]);
  const sessions = new Map<string, SessionRuntime>();
  const service = new ProjectChecks({ store: { dir: home, state: { settings: {} } }, sessions, emit: () => {}, log: () => {} } as never, { userHome: home });
  const meta: SessionMeta = { id: 's1', provider: 'demo', cwd: o.cwd ?? root, title: 'x', titleSource: 'auto', model: 'demo-large', mode: 'default', status: 'idle', createdAt: 1, updatedAt: 1, usage: { inputTokens: 0, outputTokens: 0, turns: 0 } };
  const rt = new SessionRuntime(meta, () => {}, () => {});
  sessions.set(rt.id, rt);
  const sent: UserItem[] = [];
  const ran: string[] = [];
  const logs: string[] = [];
  let nexts = 0;
  let stops = 0;
  const host: CheckLoopHost = {
    enabled: () => true,
    checksOn: () => o.on !== false,
    proofAlways: () => !!o.proof,
    busy: (r) => r.turnActive || !!o.busy?.(),
    settle: async () => o.settle?.(),
    capped: async () => o.capped?.(),
    checks: () => service,
    whole: (_r, item) => item,
    run: (command, _cwd, signal) => {
      ran.push(command);
      return o.run?.(command, signal) ?? Promise.resolve({ code: 0, output: '', durationMs: 1 });
    },
    send: async (r, text, mark, wanted) => {
      await o.send?.(wanted);
      sent.push(r.add<UserItem>({ type: 'user', text, state: 'sent', until: mark }));
      if (o.begins !== false) r.beginTurn();
    },
    next: () => void nexts++,
    stopped: () => void stops++,
    log: (...a) => void logs.push(a.join(' ')),
  };
  const loop = new CheckLoop(host);
  cleanups.push(() => loop.dispose());
  rt.onTurnStart = (r) => loop.turnStarted(r);
  rt.owesCheck = () => loop.owes(rt);

  /** The agent writes a file: the step, and the file on the disk. */
  const write = (rel: string, to: string, more: Partial<ToolItem> = {}) => {
    let from: string | null = null;
    try {
      from = readFileSync(path.join(root, rel), 'utf8');
    } catch {}
    put(rel, to);
    const diff: FileDiff[] = [makeFileDiff(rel, from, to)];
    return rt.add<ToolItem>({ type: 'tool', kind: from === null ? 'write' : 'edit', name: 'Edit', title: rel, status: 'done', detail: { path: path.join(root, rel) }, result: { diff }, ...more } as never).id;
  };
  const say = (text: string) => void rt.add({ type: 'text', text, streaming: false } as never);
  const begin = (message?: string) => {
    if (message) rt.add<UserItem>({ type: 'user', text: message, state: 'sent' });
    rt.beginTurn();
  };
  /** The turn ends normally with nothing queued, as the app tells the loop. */
  const end = () => {
    rt.endTurn();
    const owed = !!rt.meta.checking;
    const looks = loop.turnEnded(rt);
    if (!looks && rt.meta.checking) rt.update({ checking: undefined });
    return { owed, looks };
  };
  // Wait for the real read started at the head of a turn. The short-turn test
  // deliberately holds the call before it reaches this service.
  const load = service.load.bind(service);
  let reading: ReturnType<typeof load> | undefined;
  service.load = cwd => {
    reading = load(cwd);
    return reading;
  };
  const settled = async () => { await reading; };
  const turn = async (message: string | undefined, work: () => void) => {
    begin(message);
    await settled();
    work();
    say('Done.');
    return end();
  };
  const rest = () => until(() => !loop.looking(rt), 'the look to end');
  const notices = () => rt.items.filter((i): i is NoticeItem => i.type === 'notice' && !!i.until?.project);
  return { root, put, file, service, rt, loop, sent, ran, logs, nexts: () => nexts, stops: () => stops, write, say, begin, end, turn, rest, settled, notices };
}

describe('a turn that breaks a check', () => {
  it('is sent back with the places, and ends in one line once it is fixed', async () => {
    const h = harness();
    h.put('src/a.ts', `one\n${BAD}\ntwo\n`);
    expect(await h.turn('Focus it', () => h.write('src/a.ts', `new\none\n${BAD}\ntwo\n${BAD} // again\n`))).toEqual({ owed: true, looks: true });
    await h.rest();
    expect(h.sent).toHaveLength(1);
    // The line that stood there before is not this agent's.
    expect(h.sent[0].until?.project).toMatchObject({ round: 1, rounds: 2, hits: [{ check: 'focus', path: 'src/a.ts', line: 5, text: `${BAD.trim()} // again` }], says: { focus: 'Focus in an effect.' } });
    expect(h.sent[0].until?.check).toMatchObject({ round: 1, rounds: 3, failing: 1, passed: false });
    expect(h.nexts()).toBe(0);
    expect(h.rt.turnActive).toBe(true);
    expect(h.rt.meta.checking).toBeFalsy();
    h.write('src/a.ts', `new\none\n${BAD}\ntwo\nel.focus()\n`);
    expect(h.end().looks).toBe(true);
    expect(h.rt.meta.checking).toBeGreaterThan(Date.now() - 60_000);
    await h.rest();
    expect(h.notices().map((n) => [n.text, n.variant, n.until?.end])).toEqual([["The project's checks pass after 1 round", 'info', 'passed']]);
    expect(h.rt.meta.checking).toBeFalsy();
    expect(h.nexts()).toBe(1);
    // Nothing is looked at twice.
    expect(await h.turn('Thanks', () => {})).toEqual({ owed: false, looks: false });
  });

  it('stops after two rounds, and counts anew with the person\'s next message', async () => {
    const h = harness();
    await h.turn('Focus it', () => h.write('src/a.ts', BAD));
    for (const n of [1, 2]) {
      await until(() => h.sent.length === n && !h.loop.looking(h.rt), `round ${n}`);
      h.write('src/a.ts', `${BAD} // ${n}`);
      h.end();
    }
    await h.rest();
    expect(h.sent.map((s) => s.until?.project?.round)).toEqual([1, 2]);
    expect(h.notices().map((n) => [n.text, n.until?.end])).toEqual([["The project's checks still fail after 2 rounds: 1 place", 'rounds']]);
    expect(h.notices()[0].until).toMatchObject({ project: { hits: [{ line: 1 }] }, check: { failing: 1 } });
    expect(h.nexts()).toBe(1);
    // What was given up is not sent again with the next turn; what that one writes is.
    await h.turn('Something else', () => h.write('src/b.ts', BAD));
    await h.rest();
    expect(h.sent[2].until?.project).toMatchObject({ round: 1, hits: [{ path: 'src/b.ts' }] });
  });

  it('counts anew after a clean look: an agent that works on without the person is checked to its end', async () => {
    const h = harness();
    await h.turn('Work through the list', () => h.write('src/a.ts', BAD));
    for (const n of [1, 2]) {
      await until(() => h.sent.length === n && !h.loop.looking(h.rt), `round ${n}`);
      h.write('src/a.ts', n === 1 ? `${BAD} // 1` : 'el.focus()');
      h.end();
    }
    await h.rest();
    // A report or a finished job wakes it: no message of the person's.
    await h.turn(undefined, () => h.write('src/b.ts', BAD));
    await h.rest();
    expect(h.sent.map((s) => s.until?.project?.round)).toEqual([1, 2, 1]);
  });

  it('keeps finding a line the agent did nothing about', async () => {
    const h = harness();
    await h.turn('Focus it', () => h.write('src/a.ts', BAD));
    await h.rest();
    h.say('It is fine as it is.');
    expect(h.end().looks).toBe(true);
    await h.rest();
    expect(h.sent).toHaveLength(2);
  });

  it('says nothing when nothing is wrong, and starts nothing when nothing was written', async () => {
    const h = harness();
    expect(await h.turn('Read it', () => h.rt.add({ type: 'tool', kind: 'read', name: 'Read', title: 'a', status: 'done', detail: {} } as never))).toEqual({ owed: false, looks: false });
    expect(await h.turn('Write it', () => h.write('src/a.ts', 'fine'))).toEqual({ owed: true, looks: true });
    await h.rest();
    expect([h.sent.length, h.notices().length, h.nexts()]).toEqual([0, 0, 1]);
    const none = harness({ checks: null });
    expect(await none.turn('Write it', () => none.write('src/a.ts', BAD))).toEqual({ owed: false, looks: false });
    const off = harness({ on: false });
    expect(await off.turn('Write it', () => off.write('src/a.ts', BAD))).toEqual({ owed: false, looks: false });
  });

  it('answers at once in a chat of a hundred thousand steps', async () => {
    const h = harness();
    for (let i = 0; i < 100_000; i++) h.rt.items.push({ id: `x${i}`, ts: 1, type: 'text', text: 'x', streaming: false } as never);
    await h.turn('Read it', () => h.say('ok'));
    h.begin('Write it');
    await h.settled();
    h.write('src/a.ts', BAD);
    const started = performance.now();
    for (let i = 0; i < 100; i++) h.loop.owes(h.rt);
    expect((performance.now() - started) / 100).toBeLessThan(1);
    h.end();
    await h.rest();
    expect(h.sent).toHaveLength(1);
  });
});

describe('what counts as written', () => {
  const found = async (work: (h: ReturnType<typeof harness>) => void, before: Record<string, string> = {}, o: Options = {}) => {
    const h = harness(o);
    for (const [rel, text] of Object.entries(before)) h.put(rel, text);
    await h.turn('Go', () => work(h));
    await h.rest();
    return h.sent[0]?.until?.project?.hits.map((x) => `${x.path}:${x.line}`) ?? [];
  };

  it('only what still stands', async () => {
    expect(await found((h) => (h.write('src/a.ts', BAD), h.write('src/a.ts', 'el.focus()')))).toEqual([]);
    expect(await found((h) => (h.write('src/a.ts', BAD), h.put('src/a.ts', 'by the person')))).toEqual([]);
    expect(await found((h) => (h.write('src/a.ts', BAD), rmSync(path.join(h.root, 'src/a.ts'))))).toEqual([]);
  });

  it('not a line that was moved or indented anew, but the second of two', async () => {
    const before = { 'src/a.ts': `a\n${BAD}\nb\nc\nd\ne\nf\ng\n` };
    expect(await found((h) => h.write('src/a.ts', `a\nb\nc\nd\ne\nf\ng\n${BAD}\n`), before)).toEqual([]);
    expect(await found((h) => h.write('src/a.ts', `a\nif (x) {\n    ${BAD}\n}\nb\nc\nd\ne\nf\ng\n`), before)).toEqual([]);
    expect(await found((h) => h.write('src/a.ts', `a\n${BAD}\nb\nc\nd\ne\nf\ng\n${BAD}\n`), before)).toEqual(['src/a.ts:9']);
  });

  it('not a line moved to another file, a new one too, but one more than was taken out', async () => {
    const before = { 'src/a.ts': `a\n${BAD}\nb\n`, 'src/b.ts': 'x\n' };
    const take = (h: ReturnType<typeof harness>) => h.write('src/a.ts', 'a\nb\n');
    expect(await found((h) => (take(h), h.write('src/new.ts', `n\n${BAD}\n`)), before)).toEqual([]);
    expect(await found((h) => (h.write('src/b.ts', `x\nif (y) {\n    ${BAD}\n}\n`), take(h)), before)).toEqual([]);
    // The file it stood in goes altogether.
    const gone = (h: ReturnType<typeof harness>) => (rmSync(path.join(h.root, 'src/a.ts')), h.rt.add<ToolItem>({ type: 'tool', kind: 'edit', name: 'Delete', title: 'x', status: 'done', detail: {}, result: { diff: [makeFileDiff('src/a.ts', before['src/a.ts'], null)] } } as never));
    expect(await found((h) => (gone(h), h.write('src/c.ts', before['src/a.ts'])), before)).toEqual([]);
    expect(await found((h) => (take(h), h.write('src/new.ts', `${BAD}\n1\n2\n${BAD}\n`)), before)).toEqual(['src/new.ts:1']);
    // Written here, then moved: it is theirs wherever it stands.
    expect(await found((h) => (h.write('src/b.ts', `x\n${BAD}\n`), h.write('src/b.ts', 'x\n'), h.write('src/new.ts', BAD)), before)).toEqual(['src/new.ts:1']);
    // Out of a place the check leaves out, into one it is for.
    expect(await found((h) => (h.write('tests/a.ts', 'a\n'), h.write('src/b.ts', `x\n${BAD}\n`)), { ...before, 'tests/a.ts': `a\n${BAD}\n` }, { checks: [{ ...focus, except: ['tests/**'] }] })).toEqual(['src/b.ts:2']);
  });

  it('in a file they made also a line a formatter wrote anew', async () => {
    expect(await found((h) => (h.write('src/a.ts', 'setTimeout(()=>el.focus())\n'), h.put('src/a.ts', `${BAD}\n`)))).toEqual(['src/a.ts:1']);
  });

  it('a line with other words in the place of a banned one is new', async () => {
    expect(await found((h) => h.write('src/a.ts', `setTimeout(() => box.focus())\n`), { 'src/a.ts': `${BAD}\n` })).toEqual(['src/a.ts:1']);
  });

  it('a sub-agent\'s steps, a line shifted by later edits, files with Windows line ends', async () => {
    expect(await found((h) => h.write('src/a.ts', BAD, { parentId: 'sub' } as never))).toEqual(['src/a.ts:1']);
    expect(await found((h) => (h.write('src/a.ts', `x\n${BAD}`), h.write('src/a.ts', `1\n2\n3\nx\n${BAD}`)))).toEqual(['src/a.ts:5']);
    expect(await found((h) => h.write('src/a.ts', `x\r\n${BAD}\r\n`))).toEqual(['src/a.ts:2']);
  });

  it('nothing outside the project, binary, refused or left out by the check', async () => {
    const outside = temp();
    expect(await found((h) => h.rt.add<ToolItem>({ type: 'tool', kind: 'write', name: 'Write', title: 'x', status: 'done', detail: { path: path.join(outside, 'x.ts') }, result: { diff: [makeFileDiff(path.join(outside, 'x.ts'), null, BAD)] } } as never) && writeFileSync(path.join(outside, 'x.ts'), BAD))).toEqual([]);
    expect(await found((h) => h.write('src/a.ts', `\u0000\n${BAD}`))).toEqual([]);
    expect(await found((h) => (h.write('src/a.ts', BAD, { status: 'error' }), h.write('src/b.ts', 'x')))).toEqual([]);
    expect(await found((h) => h.write('tests/a.ts', BAD), {}, { checks: [{ ...focus, except: ['tests/**'] }] })).toEqual([]);
  });

  it('a file named by its path from a subfolder the chat works in', async () => {
    const h = harness();
    h.put('apps/web/x', '');
    h.rt.meta.cwd = path.join(h.root, 'apps/web');
    await h.turn('Go', () => {
      h.put('apps/web/src/a.ts', BAD);
      h.rt.add<ToolItem>({ type: 'tool', kind: 'write', name: 'Write', title: 'x', status: 'done', detail: {}, result: { diff: [makeFileDiff('src/a.ts', null, BAD)] } } as never);
    });
    await h.rest();
    expect(h.sent[0].until?.project?.hits[0].path).toBe('apps/web/src/a.ts');
  });

  it('a step that still runs is looked at once it has ended', async () => {
    const h = harness();
    let id = '';
    await h.turn('Go', () => {
      id = h.write('src/a.ts', BAD, { status: 'running' });
      h.write('src/b.ts', 'fine');
    });
    await h.rest();
    expect(h.sent).toHaveLength(0);
    await h.turn('More', () => h.rt.patch<ToolItem>(id, { status: 'done' }));
    await h.rest();
    expect(h.sent[0].until?.project?.hits[0]).toMatchObject({ path: 'src/a.ts' });
  });
});

describe('the checks file', () => {
  it('holds as it stood when the turn began, and the agent changing it is said', async () => {
    const h = harness();
    await h.turn('Go', () => {
      h.write(CHECKS_FILE, '{"version":1,"checks":[]}');
      h.write('src/a.ts', BAD);
    });
    await h.rest();
    expect(h.sent[0].until?.project).toMatchObject({ hits: [{ check: 'focus' }], edited: true });
    // Fixed, with the file still changed: the end says both.
    h.write('src/a.ts', 'fine');
    h.end();
    await h.rest();
    expect(h.notices()[0].until).toMatchObject({ end: 'passed', project: { edited: true } });
    // From now on the file as it is.
    expect(await h.turn('Go on', () => h.write('src/b.ts', BAD))).toEqual({ owed: false, looks: false });
  });

  it('changed with nothing else wrong: one quiet line', async () => {
    const h = harness();
    await h.turn('Go', () => h.write(CHECKS_FILE, '{"version":1,"checks":[]}'));
    await h.rest();
    expect(h.sent).toEqual([]);
    expect(h.notices().map((n) => [n.variant, n.until?.end, n.until?.project?.edited])).toEqual([['info', undefined, true]]);
    // Removed by a command, too.
    const g = harness();
    await g.turn('Go', () => {
      rmSync(path.join(g.root, '.devpilot'), { recursive: true });
      g.rt.add<ToolItem>({ type: 'tool', kind: 'bash', name: 'Bash', title: 'rm', status: 'done', detail: { command: 'rm -rf .devpilot' } } as never);
    });
    await g.rest();
    expect(g.notices()).toHaveLength(1);
    // Only read, or written the same: nothing to say.
    const r = harness();
    await r.turn('Go', () => r.rt.add<ToolItem>({ type: 'tool', kind: 'bash', name: 'Bash', title: 'cat', status: 'done', detail: { command: `cat ${CHECKS_FILE}` } } as never));
    await r.rest();
    expect(r.notices()).toEqual([]);
  });

  it('made during the turn holds for it', async () => {
    const h = harness({ checks: null });
    await h.turn('Go', () => {
      h.file([focus]);
      h.write('src/a.ts', BAD);
    });
    await h.rest();
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0].until?.project?.edited).toBeUndefined();
  });

  it('changed by the person in Devpilot holds at once', async () => {
    const h = harness();
    h.begin('Go');
    await h.settled();
    h.write('src/a.ts', BAD);
    await h.service.save(h.root, { ...focus, off: true }, 'focus');
    expect(h.end()).toEqual({ owed: false, looks: false });
  });
});

describe('a pattern that takes for ever', () => {
  it('is said once, and the other checks still count', async () => {
    const h = harness({ checks: [{ ...focus, id: 'slow', pattern: '^(?:(?:xy)+)+z$|slow', bad: 'slow' }, focus] });
    for (const n of [1, 2]) {
      await h.turn('Go', () => h.write(`src/${n}.ts`, `${'xy'.repeat(40)}!\n${BAD}`));
      await until(() => !h.loop.looking(h.rt), 'the look', 15_000);
      h.loop.stop(h.rt);
      h.rt.endTurn();
    }
    expect(h.sent.map((s) => [s.until?.project?.hits.length, s.until?.project?.problems?.length])).toEqual([[1, 1], [1, undefined]]);
    expect(h.sent[0].until?.project?.problems?.[0]).toMatch(/"slow".*too long/);
  }, 30_000);
});

describe('a chat in a lane', () => {
  it('goes by the file of the folder it came from, and names its own files', async () => {
    const h = harness();
    const lane = temp('loop-lane-');
    writeFileSync(path.join(lane, '.git'), 'gitdir: nowhere');
    h.rt.meta.cwd = lane;
    h.rt.meta.lane = { folder: h.root, root: h.root, path: lane, branch: 'b', base: 'x', createdAt: 1 } as never;
    await h.turn('Go', () => {
      mkdirSync(path.join(lane, 'src'));
      writeFileSync(path.join(lane, 'src/a.ts'), BAD);
      h.rt.add<ToolItem>({ type: 'tool', kind: 'write', name: 'Write', title: 'x', status: 'done', detail: {}, result: { diff: [makeFileDiff('src/a.ts', null, BAD)] } } as never);
    });
    await h.rest();
    expect(h.sent[0].until?.project?.hits).toMatchObject([{ path: 'src/a.ts', line: 1 }]);
  });
});

describe('command checks', () => {
  const red = (output = 'src/a.ts: 2 problems\n      Tests  2 failed | 1 passed (3)'): CheckOutcome => ({ code: 1, output, durationMs: 5 });
  const allowed = async (o: Options) => {
    const h = harness({ checks: [lint], ...o });
    await h.service.allow(h.root, 'lint', lint.run, true);
    return h;
  };

  it('run only once allowed, and only for the files they are about', async () => {
    const h = harness({ checks: [lint] });
    expect((await h.turn('Go', () => h.write('src/a.ts', 'x'))).looks).toBe(false);
    expect(h.ran).toEqual([]);
    const g = await allowed({ run: async () => red() });
    await g.turn('Go', () => g.write('docs/a.md', 'x'));
    await g.rest();
    expect(g.ran).toEqual([]);
    await g.turn('Go', () => g.write('src/a.ts', 'x'));
    await g.rest();
    expect(g.ran).toEqual(['npm run lint']);
    expect(g.sent[0].until?.project?.commands).toMatchObject([{ id: 'lint', command: 'npm run lint', exitCode: 1, failing: 2, passed: false }]);
    expect(g.sent[0].text).toContain('2 failed | 1 passed');
  });

  it('run after a shell command that changes files, whatever files they are for, and not after one that only reads', async () => {
    const bash = (h: ReturnType<typeof harness>, command: string, more: Partial<ToolItem> = {}) => h.rt.add<ToolItem>({ type: 'tool', kind: 'bash', name: 'Bash', title: command, status: 'done', detail: { command }, result: { text: '', exitCode: 0 }, ...more } as never);
    const h = await allowed({ run: async () => red() });
    expect((await h.turn('Look', () => bash(h, 'grep -rn focus src'))).looks).toBe(false);
    expect((await h.turn('Rename it', () => bash(h, "sed -i 's/x/y/' src/a.ts"))).looks).toBe(true);
    await h.rest();
    expect([h.ran.length, h.sent.length]).toEqual([1, 1]);
    // A pattern alone has no line to look at.
    const g = harness();
    expect((await g.turn('Rename it', () => bash(g, "sed -i 's/x/y/' src/a.ts"))).looks).toBe(false);
  });

  it('a file that is gone still counts as changed', async () => {
    const h = await allowed({ run: async () => red() });
    h.put('src/a.ts', 'x');
    await h.turn('Go', () => {
      rmSync(path.join(h.root, 'src/a.ts'));
      h.rt.add<ToolItem>({ type: 'tool', kind: 'edit', name: 'Delete', title: 'x', status: 'done', detail: {}, result: { diff: [makeFileDiff('src/a.ts', 'x', null)] } } as never);
    });
    await h.rest();
    expect(h.ran).toHaveLength(1);
  });

  it('a missing program is said to the person once, and never sent', async () => {
    const h = await allowed({ run: async () => ({ code: null, output: '', durationMs: 1, missing: true }) });
    for (let i = 0; i < 3; i++) {
      await h.turn('Go', () => h.write('src/a.ts', `x${i}`));
      await h.rest();
    }
    expect(h.ran).toHaveLength(3);
    expect(h.sent).toEqual([]);
    expect(h.notices().map((n) => n.until?.project?.problems)).toEqual([['The check "lint" could not run its command: npm run lint']]);
  });

  it('one that never ends is ended, and read as failed', async () => {
    const was = { ...LOOK };
    cleanups.push(() => Object.assign(LOOK, was));
    Object.assign(LOOK, { commandMs: 60, graceMs: 60 });
    let aborted = false;
    const h = await allowed({ run: (_c, signal) => new Promise((r) => signal.addEventListener('abort', () => ((aborted = true), r({ code: null, output: 'half', durationMs: 60, aborted: true })))) });
    await h.turn('Go', () => h.write('src/a.ts', 'x'));
    await h.rest();
    expect(aborted).toBe(true);
    expect(h.sent[0].until?.project?.commands).toMatchObject([{ timedOut: true, exitCode: null }]);
    // Also when it does not even die.
    const g = await allowed({ run: () => new Promise(() => {}) });
    await g.turn('Go', () => g.write('src/a.ts', 'x'));
    await g.rest();
    expect(g.sent[0].until?.project?.commands).toMatchObject([{ timedOut: true }]);
  });

  it('run one after another, also across chats', async () => {
    let now = 0;
    let most = 0;
    const run = async () => {
      most = Math.max(most, ++now);
      await sleep(20);
      now--;
      return { code: 0, output: '', durationMs: 20 };
    };
    const h = harness({ checks: [lint, { ...lint, id: 'types', run: 'npm run types' }], run });
    await h.service.allow(h.root, 'lint', lint.run, true);
    await h.service.allow(h.root, 'types', 'npm run types', true);
    const other = new SessionRuntime({ ...h.rt.meta, id: 's2' }, () => {}, () => {});
    h.loop.turnStarted(other);
    await h.settled();
    other.add<ToolItem>({ type: 'tool', kind: 'write', name: 'Write', title: 'x', status: 'done', detail: {}, result: { diff: [makeFileDiff('src/o.ts', null, 'x')] } } as never);
    expect(h.loop.turnEnded(other)).toBe(true);
    await h.turn('Go', () => h.write('src/a.ts', 'x'));
    await until(() => !h.loop.looking(other) && !h.loop.looking(h.rt), 'both');
    expect(h.ran).toHaveLength(4);
    expect(most).toBe(1);
  });
});

describe('a look that is cut short', () => {
  it('by a turn: the command dies, nothing is sent, and what was owed is looked at after it', async () => {
    let signals = 0;
    const h = harness({ checks: [focus, lint], run: (_c, signal) => new Promise((r) => signal.addEventListener('abort', () => (signals++, r({ code: null, output: '', durationMs: 1, aborted: true })))) });
    await h.service.allow(h.root, 'lint', lint.run, true);
    await h.turn('Go', () => h.write('src/a.ts', BAD));
    await until(() => h.ran.length === 1, 'the command');
    h.begin('One more thing');
    expect(h.loop.looking(h.rt)).toBe(false);
    expect(h.rt.meta.checking).toBeFalsy();
    await until(() => signals === 1, 'the command to be ended');
    await sleep(30);
    expect(h.sent).toEqual([]);
    expect(h.nexts()).toBe(0);
    await h.service.save(h.root, { ...lint, off: true }, 'lint');
    h.say('ok');
    expect(h.end().looks).toBe(true);
    await h.rest();
    expect(h.sent[0].until?.project?.hits[0]).toMatchObject({ path: 'src/a.ts' });
  });

  it('by the person\'s Stop: it ends for good, and "Send again" still can', async () => {
    const h = harness({ checks: [focus, lint], run: (_c, signal) => new Promise((r) => signal.addEventListener('abort', () => r({ code: null, output: '', durationMs: 1, aborted: true }))) });
    await h.service.allow(h.root, 'lint', lint.run, true);
    await h.turn('Go', () => h.write('src/a.ts', BAD));
    await until(() => h.ran.length === 1, 'the command');
    expect(h.loop.stop(h.rt)).toBe(true);
    expect(h.rt.meta.checking).toBeFalsy();
    // What a stopped turn does, never what follows a finished one (an /until loop would run its check).
    await until(() => h.stops() === 1, 'what follows');
    expect([h.sent.length, h.nexts()]).toEqual([0, 0]);
    expect(h.loop.stop(h.rt)).toBe(false);
    // Told once more that the same turn ended: nothing.
    expect(h.loop.turnEnded(h.rt)).toBe(false);
  });

  it('a turn shorter than the reading of the checks: the chat says that they run only where there are any', async () => {
    for (const checks of [null, [focus]]) {
      const h = harness({ checks });
      let go!: () => void;
      const load = h.service.load.bind(h.service);
      const held = new Promise<void>((r) => (go = r));
      vi.spyOn(h.service, 'load').mockImplementation(async (cwd) => (await held, load(cwd)));
      let said = 0;
      const update = h.rt.update.bind(h.rt);
      h.rt.update = (patch) => (patch.checking && said++, update(patch));
      expect(await h.turn('Go', () => h.write('src/a.ts', BAD))).toEqual({ owed: false, looks: true });
      await sleep(20);
      expect(said).toBe(0);
      go();
      await h.rest();
      expect([said, h.sent.length, h.rt.meta.checking]).toEqual([checks ? 1 : 0, checks ? 1 : 0, undefined]);
    }
  });

  it('a round the person stopped is not sent again by itself', async () => {
    const h = harness();
    await h.turn('Go', () => h.write('src/a.ts', BAD));
    await h.rest();
    expect(h.sent).toHaveLength(1);
    h.loop.stop(h.rt);
    h.rt.endTurn();
    expect(await h.turn('Leave it. What does it do?', () => {})).toEqual({ owed: false, looks: false });
    expect(await h.loop.again(h.rt)).toEqual({ ok: true });
    await h.rest();
    expect(h.sent).toHaveLength(2);
    expect(h.sent[1].until?.project).toMatchObject({ round: 1, hits: [{ path: 'src/a.ts' }] });
  });

  it('by a Stop while its round is on its way: the chat is not checking any more, and nothing is sent again', async () => {
    let fail!: (err: Error) => void;
    const h = harness({ send: () => new Promise((_, no) => (fail = no)) });
    await h.turn('Go', () => h.write('src/a.ts', BAD));
    await until(() => !!fail, 'the round to be on its way');
    expect(h.loop.stop(h.rt)).toBe(true);
    expect(h.rt.meta.checking).toBeFalsy();
    fail(new Error('The chat was stopped'));
    await sleep(20);
    expect([h.sent.length, h.nexts(), h.stops(), h.notices().length]).toEqual([0, 0, 1, 0]);
    expect((await h.turn('Something else', () => {})).looks).toBe(false);
  });

  it('by a rewind, at once: its command dies with it', async () => {
    let died = false;
    const h = harness({ checks: [lint], run: (_c, signal) => new Promise((r) => signal.addEventListener('abort', () => ((died = true), r({ code: null, output: '', durationMs: 1, aborted: true })))) });
    await h.service.allow(h.root, 'lint', lint.run, true);
    h.rt.add<UserItem>({ type: 'user', text: 'Before', state: 'sent' });
    h.say('Ok.');
    const keep = h.rt.items.length;
    await h.turn('Go', () => h.write('src/a.ts', 'x'));
    await until(() => h.ran.length === 1, 'the command');
    h.loop.pruned(h.rt);
    expect(h.loop.looking(h.rt)).toBe(true);
    h.rt.reset(h.rt.items.slice(0, keep));
    h.loop.pruned(h.rt);
    expect([died, h.loop.looking(h.rt), h.rt.meta.checking]).toEqual([true, false, undefined]);
  });

  it('by a rewind while its round is on its way or waits in the queue: it is not wanted any more, and the count begins anew', async () => {
    let wanted!: () => boolean;
    const h = harness({ send: (w) => ((wanted = w), new Promise(() => {})) });
    h.rt.add<UserItem>({ type: 'user', text: 'Before', state: 'sent' });
    h.say('Ok.');
    const keep = h.rt.items.length;
    await h.turn('Go', () => h.write('src/a.ts', BAD));
    await until(() => !!wanted, 'the round to be on its way');
    expect(wanted()).toBe(true);
    h.rt.reset(h.rt.items.slice(0, keep));
    h.loop.pruned(h.rt);
    expect([wanted(), h.rt.meta.checking]).toEqual([false, undefined]);
    await h.turn('Other', () => {});
    await sleep(20);
    expect(h.notices()).toEqual([]);
  });

  it('by the chat closing', async () => {
    const h = harness({ settle: () => new Promise(() => {}) });
    await h.turn('Go', () => h.write('src/a.ts', BAD));
    await sleep(50);
    h.loop.closed(h.rt);
    expect(h.rt.meta.checking).toBeFalsy();
    await sleep(30);
    expect([h.sent.length, h.nexts(), h.loop.looking(h.rt)]).toEqual([0, 0, false]);
  });

  it('by a rewind: what was taken away is not sent', async () => {
    const waits: (() => void)[] = [];
    const h = harness({ settle: () => new Promise((r) => void waits.push(r)) });
    h.rt.add<UserItem>({ type: 'user', text: 'Before', state: 'sent' });
    h.say('Ok.');
    const keep = h.rt.items.length;
    await h.turn('Go', () => h.write('src/a.ts', BAD));
    await until(() => waits.length === 1, 'the move');
    h.rt.reset(h.rt.items.slice(0, keep));
    waits[0]();
    await h.rest();
    expect([h.sent.length, h.notices().length, h.nexts(), h.rt.meta.checking]).toEqual([0, 0, 1, undefined]);
    await h.turn('Other', () => h.write('src/b.ts', BAD));
    await until(() => waits.length === 2, 'the move');
    waits[1]();
    await h.rest();
    expect(h.sent[0].until?.project?.hits.map((x) => x.path)).toEqual(['src/b.ts']);
  });

  it('by something that throws: the chat goes on, and the next turn looks again', async () => {
    const h = harness();
    const load = vi.spyOn(h.service, 'match').mockRejectedValueOnce(new Error('no'));
    await h.turn('Go', () => h.write('src/a.ts', BAD));
    await h.rest();
    expect(load).toHaveBeenCalled();
    expect([h.sent.length, h.nexts(), h.rt.meta.checking]).toEqual([0, 1, undefined]);
    expect(h.logs.join()).toContain('no');
    expect((await h.turn('Next', () => {})).looks).toBe(true);
    await h.rest();
    expect(h.sent).toHaveLength(1);
  });
});

describe('right before a round goes out', () => {
  it('a message on its way goes first; the look is owed', async () => {
    let busy = false;
    const h = harness({ busy: () => busy });
    await h.turn('Go', () => {
      h.write('src/a.ts', BAD);
      busy = true;
    });
    await h.rest();
    expect([h.sent.length, h.notices().length, h.nexts()]).toEqual([0, 0, 1]);
    busy = false;
    expect((await h.turn('It', () => {})).looks).toBe(true);
    await h.rest();
    expect(h.sent).toHaveLength(1);
  });

  it('an account at its cap: a line with the places, no message', async () => {
    const h = harness({ capped: () => 'This account is at its cap' });
    await h.turn('Go', () => h.write('src/a.ts', BAD));
    await h.rest();
    expect(h.sent).toEqual([]);
    expect(h.notices()[0].until).toMatchObject({ end: 'cap', check: { failing: 1 }, project: { hits: [{ path: 'src/a.ts' }] } });
    expect(h.nexts()).toBe(1);
  });

  it('a send that fails: a line with the places, and the round is not counted', async () => {
    let fail = true;
    const h = harness({
      send: async () => {
        if (fail) throw new Error('refused');
      },
    });
    await h.turn('Go', () => h.write('src/a.ts', BAD));
    await h.rest();
    expect(h.notices()[0].until).toMatchObject({ end: 'stopped', project: { round: 0, hits: [{ path: 'src/a.ts' }] } });
    expect(h.nexts()).toBe(1);
    fail = false;
    expect(await h.loop.again(h.rt)).toEqual({ ok: true });
    await h.rest();
    expect(h.sent).toHaveLength(1);
  });

  it('a round that begins no turn does not leave the chat checking', async () => {
    const was = LOOK.startMs;
    cleanups.push(() => void (LOOK.startMs = was));
    LOOK.startMs = 40;
    const h = harness({ begins: false });
    await h.turn('Go', () => h.write('src/a.ts', BAD));
    await h.rest();
    expect(h.sent).toHaveLength(1);
    expect(h.rt.meta.checking).toBeGreaterThan(Date.now() - 60_000);
    await until(() => !h.rt.meta.checking, 'checking to end');
  });
});

describe('"Send again"', () => {
  it('begins anew after the rounds ran out, and says so when the places are gone', async () => {
    const h = harness();
    await h.turn('Go', () => h.write('src/a.ts', BAD));
    for (const n of [1, 2]) {
      await until(() => h.sent.length === n && !h.loop.looking(h.rt), `round ${n}`);
      h.end();
    }
    await h.rest();
    expect(h.notices()).toHaveLength(1);
    expect(await h.loop.again(h.rt)).toEqual({ ok: true });
    expect(await h.loop.again(h.rt)).toEqual({ ok: false, error: 'The checks are running.' });
    await h.rest();
    expect(h.sent[2].until?.project?.round).toBe(1);
    expect(await h.loop.again(h.rt)).toMatchObject({ ok: false, error: expect.stringMatching(/working/) });
    h.end();
    await h.rest();
    h.end();
    await h.rest();
    expect(h.notices()).toHaveLength(2);
    h.put('src/a.ts', 'fixed by hand');
    expect(await h.loop.again(h.rt)).toEqual({ ok: true });
    await h.rest();
    expect(h.notices().at(-1)).toMatchObject({ text: "The project's checks pass", until: { end: 'passed' } });
  });

  it('after a restart of Devpilot, from the last message on', async () => {
    const h = harness();
    h.rt.add<UserItem>({ type: 'user', text: 'Before', state: 'sent' });
    h.write('src/old.ts', BAD);
    h.rt.add<UserItem>({ type: 'user', text: 'Go', state: 'sent' });
    h.write('src/a.ts', BAD);
    expect(await h.loop.again(h.rt)).toEqual({ ok: true });
    await h.rest();
    expect(h.sent[0].until?.project?.hits.map((x) => x.path)).toEqual(['src/a.ts']);
    const none = harness();
    expect((await none.loop.again(none.rt)).ok).toBe(false);
  });
});

describe('proof', () => {
  const real: ProofClaim[] = [{ say: 'It works.', evidence: [{ kind: 'command', command: 'pnpm test', stepId: 't', exitCode: 0, at: 1 }] }];
  const shown = (h: ReturnType<typeof harness>, claims = real) => h.rt.add<ToolItem>({ type: 'tool', kind: 'proof', name: 'show_proof', title: 'Proof', status: 'done', detail: {}, proof: { claims, at: Date.now() } } as never);

  it('is asked for once, in a round of its own', async () => {
    const h = harness({ proof: true, checks: null });
    expect(await h.turn('Go', () => h.write('src/a.ts', 'x'))).toEqual({ owed: true, looks: true });
    await h.rest();
    expect(h.sent[0].until?.project).toMatchObject({ noProof: true, hits: [], round: 1, rounds: 1 });
    expect(h.sent[0].text).toContain('show_proof');
    shown(h);
    h.end();
    await h.rest();
    expect(h.notices().map((n) => [n.text, n.until?.end])).toEqual([['Proof was shown after 1 round', 'passed']]);
  });

  it('not given: one line, and no second round', async () => {
    const h = harness({ proof: true, on: false });
    await h.turn('Go', () => h.write('src/a.ts', BAD));
    await h.rest();
    expect(h.sent[0].until?.project).toMatchObject({ noProof: true, hits: [] });
    h.end();
    await h.rest();
    expect(h.sent).toHaveLength(1);
    expect(h.notices()[0]).toMatchObject({ text: 'The agent was asked for proof of the change and showed none', until: { end: 'rounds', project: { noProof: true } } });
  });

  it('an empty claim, a drawing alone and one from before the last edit are none', async () => {
    const drawn: ProofClaim[] = [{ say: 'It works.', evidence: [{ kind: 'diagram', mermaid: 'graph TD', at: 1 }] }];
    for (const claims of [[], [{ say: 'It works.', evidence: [] }], drawn]) {
      const h = harness({ proof: true, checks: null });
      await h.turn('Go', () => (h.write('src/a.ts', 'x'), shown(h, claims)));
      await h.rest();
      expect(h.sent[0]?.until?.project).toMatchObject({ noProof: true });
    }
    const h = harness({ proof: true, checks: null });
    await h.turn('Go', () => (shown(h), h.write('src/a.ts', 'x', { endedAt: Date.now() + 5 })));
    await h.rest();
    expect(h.sent).toHaveLength(1);
  });

  it('is not asked for when it was shown, when nothing of the project changed, or while something breaks', async () => {
    const h = harness({ proof: true });
    await h.turn('Go', () => (h.write('src/a.ts', 'x'), shown(h)));
    await h.rest();
    expect([h.sent.length, h.notices().length]).toEqual([0, 0]);
    const g = harness({ proof: true, checks: null });
    const note = path.join(temp(), 'note.md');
    await g.turn('Go', () => g.rt.add<ToolItem>({ type: 'tool', kind: 'write', name: 'Write', title: 'x', status: 'done', detail: {}, result: { diff: [makeFileDiff(note, null, 'x')] } } as never));
    await g.rest();
    expect(g.sent).toEqual([]);
    const f = harness({ proof: true });
    await f.turn('Go', () => f.write('src/a.ts', BAD));
    await f.rest();
    expect(f.sent[0].until?.project?.noProof).toBeUndefined();
    f.write('src/a.ts', 'fine');
    f.end();
    await until(() => f.sent.length === 2, 'the round for proof');
    expect(f.sent[1].until?.project).toMatchObject({ noProof: true, round: 2, rounds: 2 });
  });
});

// ─────────────────────────────────── in the app ───────────────────────────────────

async function realApp() {
  const home = temp('loop-app-');
  const app = new App({ home, userHome: home, providers: [(ctx) => new DemoProvider(ctx, { speed: 0 })], quiet: true });
  registerServices(app, { userHome: home });
  cleanups.push(() => app.dispose());
  const cwd = temp('loop-proj-');
  const snap = await app.call('session.create', { provider: 'demo', cwd, mode: 'bypassPermissions' });
  const rt = app.runtime(snap.session.id);
  const send = (text: string) => app.call('session.send', { sessionId: rt.id, text });
  const rest = (what: string) => until(() => !rt.turnActive && !rt.meta.checking && rt.meta.status === 'idle' && !rt.queue.length, what, 30_000);
  return { app, cwd, rt, send, rest };
}
const marks = (rt: SessionRuntime) => rt.items.flatMap((i) => (i.type === 'user' ? [i.until?.project ? `round ${i.until.project.round}: ${i.until.project.hits.length}` : i.text] : i.type === 'notice' && i.until?.project ? [`${i.until.end ?? 'quiet'}: ${i.text}`] : i.type === 'notice' && i.variant === 'error' ? [i.text] : []));

describe('in the app, with the Demo agent', () => {
  it('a workaround is sent back, fixed, and said to pass', async () => {
    const { rt, cwd, send, rest } = await realApp();
    const seen: unknown[] = [];
    await send('Do it with a workaround');
    await until(() => (seen.push([rt.meta.status, !!rt.meta.checking]), rt.items.some((i) => i.type === 'notice' && i.until?.end)), 'the end', 30_000);
    await rest('rest');
    expect(marks(rt)).toEqual(['Do it with a workaround', 'round 1: 2', "passed: The project's checks pass after 1 round"]);
    expect(readFileSync(path.join(cwd, 'src/palette.js'), 'utf8')).not.toContain('setTimeout');
    expect(rt.meta.checking).toBeFalsy();
  }, 60_000);

  it('a stubborn one runs out of rounds; "Send again" goes on', async () => {
    const { app, rt, send, rest } = await realApp();
    await send('A stubborn workaround, please');
    await until(() => rt.items.some((i) => i.type === 'notice' && i.until?.end), 'the end', 30_000);
    await rest('rest');
    expect(marks(rt)).toEqual(['A stubborn workaround, please', 'round 1: 2', 'round 2: 2', "rounds: The project's checks still fail after 2 rounds: 2 places"]);
    expect(await app.call('checks.run', { sessionId: rt.id })).toEqual({ ok: true });
    await until(() => marks(rt).length === 7, 'two more rounds', 30_000);
    expect(marks(rt).slice(4)).toEqual(['round 1: 2', 'round 2: 2', "rounds: The project's checks still fail after 2 rounds: 2 places"]);
  }, 60_000);

  it('a correction becomes a check the person adds, which then holds', async () => {
    const { app, rt, cwd, send, rest } = await realApp();
    await send('Turn this correction into a check: never focus with a timeout');
    await until(() => rt.items.some((i) => i.type === 'tool' && i.proposal?.state === 'waiting') && !rt.turnActive, 'the proposal', 30_000);
    const step = rt.items.find((i): i is ToolItem => i.type === 'tool' && !!i.proposal)!;
    expect(await app.call('checks.decide', { sessionId: rt.id, itemId: step.id, accept: true })).toEqual({ ok: true });
    expect(JSON.parse(readFileSync(path.join(cwd, CHECKS_FILE), 'utf8')).checks).toHaveLength(1);
    await send('Now a hack');
    await until(() => rt.items.some((i) => i.type === 'notice' && i.until?.end), 'the end', 30_000);
    await rest('rest');
    expect(marks(rt).slice(1)).toEqual(['Now a hack', 'round 1: 2', "passed: The project's checks pass after 1 round"]);
  }, 60_000);

  it('switched off, nothing is looked at; with proof wanted, the turn is sent back for it once', async () => {
    const { app, rt, send, rest } = await realApp();
    await app.call('app.setSettings', { patch: { projectChecks: false } });
    await send('Do it with a workaround');
    await rest('rest');
    await sleep(50);
    expect(marks(rt)).toEqual(['Do it with a workaround']);
    await app.call('app.setSettings', { patch: { proofAlways: true } });
    await send('Do it with a workaround');
    await until(() => rt.items.some((i) => i.type === 'notice' && i.until?.end), 'the end', 60_000);
    await rest('rest');
    expect(marks(rt).slice(1, 3)).toEqual(['Do it with a workaround', 'round 1: 0']);
  }, 90_000);

  it('the person\'s Stop ends a look, a message sent meanwhile goes first', async () => {
    const { app, rt, cwd, send, rest } = await realApp();
    const slow = { id: 'slow', say: 'Slow.', kind: 'command' as const, run: 'node -e "setTimeout(() => process.exit(1), 20000)"' };
    await app.call('checks.save', { cwd, check: slow });
    await send('Do it with a workaround');
    await until(() => rt.meta.checking && !rt.turnActive && rt.meta.status === 'idle', 'the look', 20_000);
    await sleep(300);
    await send('hello');
    expect(rt.meta.checking).toBeFalsy();
    await until(() => rt.meta.checking && !rt.turnActive, 'the look after it', 20_000);
    await sleep(300);
    await app.call('session.interrupt', { sessionId: rt.id });
    expect(rt.meta.checking).toBeFalsy();
    await rest('rest');
    await sleep(100);
    expect(marks(rt)).toEqual(['Do it with a workaround', 'hello']);
    expect(rt.meta.checking).toBeFalsy();
  }, 60_000);

  it('the person\'s Stop during a look holds an /until loop too', async () => {
    const { app, rt, cwd, send } = await realApp();
    await app.call('checks.save', { cwd, check: { id: 'slow', say: 'Slow.', kind: 'command', run: 'node -e "setTimeout(() => process.exit(1), 20000)"' } });
    await send('Do it with a workaround');
    await app.call('until.set', { sessionId: rt.id, text: 'node -e "process.exit(1)"' });
    await until(() => rt.meta.checking && !rt.turnActive && rt.meta.status === 'idle', 'the look', 20_000);
    await sleep(200);
    const n = rt.items.length;
    await app.call('session.interrupt', { sessionId: rt.id });
    await sleep(500);
    expect([rt.meta.until?.phase, rt.items.length - n, rt.turnActive]).toEqual(['paused', 0, false]);
  }, 60_000);

  it('a rewind takes a round with it that is still on its way', async () => {
    const { app, rt, send, rest } = await realApp();
    await send('hello');
    await rest('rest');
    const inside = app as unknown as { returnAfterLimit: (...a: unknown[]) => Promise<unknown> };
    const own = inside.returnAfterLimit.bind(app);
    let go!: () => void;
    await send('Do it with a workaround');
    // Held where a chat goes back to the account it left, right before the round goes out.
    inside.returnAfterLimit = () => new Promise<void>((r) => (go = r));
    await until(() => !!go, 'the round to be on its way', 30_000);
    const message = rt.items.find((i): i is UserItem => i.type === 'user' && i.text === 'Do it with a workaround')!;
    expect(await app.call('session.rewind', { sessionId: rt.id, itemId: message.id, restoreFiles: false })).toMatchObject({ ok: true });
    inside.returnAfterLimit = own;
    go();
    await sleep(300);
    await rest('rest');
    expect(marks(rt).filter((m) => m.startsWith('round') || m.startsWith('passed'))).toEqual([]);
    expect(rt.items.some((i) => i.type === 'user' && i.until)).toBe(false);
  }, 60_000);

  it('a Stop while a look moves the chat: what the person queued goes on after the move', async () => {
    const { app, rt, send, rest } = await realApp();
    const inside = app as unknown as { checkLoop: CheckLoop; checkCap: (rt: SessionRuntime) => Promise<void>; moving: Set<string>; moved: (rt: SessionRuntime, stops: number, compacted: boolean) => void; stopsOf: (rt: SessionRuntime) => number };
    const own = inside.checkCap.bind(app);
    let end!: () => void;
    await send('Do it with a workaround');
    inside.checkCap = async (r) => {
      if (!inside.checkLoop.looking(r)) return own(r);
      const stops = inside.stopsOf(r);
      inside.moving.add(r.id);
      await new Promise<void>((done) => (end = done));
      inside.moved(r, stops, false);
    };
    await until(() => !!end, 'the move', 30_000);
    inside.checkCap = own;
    void send('hello after it');
    await until(() => rt.queue.length === 1, 'the message in the queue');
    await app.call('session.interrupt', { sessionId: rt.id });
    await sleep(100);
    expect(rt.queue).toHaveLength(1);
    end();
    await until(() => marks(rt).includes('hello after it') && !rt.queue.length, 'the message to go', 10_000);
    // What the stopped look did not finish is looked at after that message's turn, never before it.
    expect(marks(rt).slice(0, 2)).toEqual(['Do it with a workaround', 'hello after it']);
    await rest('rest');
  }, 60_000);

  it('a move at the end of a turn: the look follows it', async () => {
    const { app, rt, send } = await realApp();
    const inside = app as unknown as { checkCap: (rt: SessionRuntime) => Promise<void>; moving: Set<string>; moved: (rt: SessionRuntime, stops: number, compacted: boolean) => void; stopsOf: (rt: SessionRuntime) => number };
    const own = inside.checkCap.bind(app);
    let end!: () => void;
    await send('Do it with a workaround');
    inside.checkCap = async (r) => {
      inside.checkCap = own;
      const stops = inside.stopsOf(r);
      inside.moving.add(r.id);
      await new Promise<void>((done) => (end = done));
      inside.moved(r, stops, false);
    };
    await until(() => !!end && !rt.turnActive, 'the move', 30_000);
    await sleep(50);
    expect([rt.meta.checking, marks(rt)]).toEqual([undefined, ['Do it with a workaround']]);
    end();
    await until(() => marks(rt).length === 3, 'the round and the end', 30_000);
    expect(marks(rt).slice(1)).toEqual(['round 1: 2', "passed: The project's checks pass after 1 round"]);
  }, 60_000);

  it('a round that waits behind a move goes with the Stop, and not later', async () => {
    const { app, rt, send, rest } = await realApp();
    const inside = app as unknown as { deliver: (...a: unknown[]) => Promise<unknown>; deferSend: (...a: unknown[]) => unknown };
    const deliver = inside.deliver.bind(app);
    // As when the chat moves to another account meanwhile: the round waits in the queue.
    inside.deliver = async (...a) => ((a[3] as { until?: { project?: unknown } })?.until?.project ? inside.deferSend(a[0], a[1], a[2], a[4], a[3]) : deliver(...a));
    await send('Do it with a workaround');
    await until(() => rt.queue.some((q) => q.until?.project), 'the round in the queue', 30_000);
    await app.call('session.interrupt', { sessionId: rt.id });
    expect([rt.queue.length, rt.meta.checking]).toEqual([0, undefined]);
    inside.deliver = deliver;
    await sleep(200);
    await rest('rest');
    expect(marks(rt)).toEqual(['Do it with a workaround']);
  }, 60_000);

  it('goes before an /until loop, which carries on after it', async () => {
    const { app, rt, send, rest } = await realApp();
    await send('hello');
    await rest('rest');
    await send('Do it with a workaround');
    await app.call('until.set', { sessionId: rt.id, text: 'node -e "process.exit(0)"' });
    await until(() => rt.items.some((i) => i.type === 'notice' && i.until?.end && !i.until.project), 'the loop to end', 30_000);
    await rest('rest');
    const ends = rt.items.flatMap((i) => (i.type === 'notice' && i.until?.end ? [i.until.project ? 'checks' : 'until'] : []));
    expect(ends).toEqual(['checks', 'until']);
  }, 60_000);
});
