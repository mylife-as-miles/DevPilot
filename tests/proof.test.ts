import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type BridgeEvent, type BrowserAnswer, type BrowserRequest, type SessionMeta, type TimelineItem, type ToolItem } from '@shared/protocol';
import { changedAt, NO_PICTURES, PROOF_BOUNDS, shellEdits, type FrameRequest } from '@shared/proof';
import { SessionRuntime } from '../server/core/runtime';
import { browserActed, runBrowserTool } from '../server/providers/browser-tool';
import { ownToolByName } from '../server/providers/own-tools';
import { commandEvidence, Proofs, readClaims, shapeOf, writtenSince, type ProofHost } from '../server/services/proofs';

const dirs: string[] = [];
const temp = () => {
  const d = mkdtempSync(path.join(tmpdir(), 'proof-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  browserActed.clear();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** The least of a JPEG that says its size; `tag` makes one frame differ from the next. */
const jpeg = (tag = 0, width = 1280, height = 800, pad = 0) =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, tag & 255, tag >> 8]), Buffer.alloc(pad, tag), Buffer.from([0xff, 0xd9])]);
const url = (b: Buffer) => `data:image/jpeg;base64,${b.toString('base64')}`;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean, ms = 3000) => {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await wait(5);
  expect(ok()).toBe(true);
};

type Window = (r: BrowserRequest & FrameRequest) => BrowserAnswer | undefined;

function rig(o: { id?: string; mode?: string; home?: string; host?: Partial<ProofHost>; window?: Window; options?: SessionMeta['options']; keep?: { pictures: number; recordings: number; bytes: number } } = {}) {
  const home = o.home ?? temp();
  const events: BridgeEvent[] = [];
  const meta: SessionMeta = { id: o.id ?? 's1', provider: 'demo', cwd: '/x', title: 't', titleSource: 'auto', model: '', mode: o.mode ?? 'default', status: 'running', createdAt: 0, updatedAt: 0, usage: { inputTokens: 0, outputTokens: 0, turns: 0 }, options: o.options };
  let page = o.window;
  const asked: (BrowserRequest & FrameRequest)[] = [];
  let rt!: SessionRuntime;
  const proofs = new Proofs(
    { dir: home, whole: (_s, it) => it, written: async () => [], capturer: () => null, ...o.host },
    { rest: { frame: 8, act: 2, gone: 120 }, keep: o.keep },
  );
  rt = new SessionRuntime(meta, (e) => {
    events.push(e);
    proofs.feed(e);
    if (e.type === 'browser.request' && page) {
      asked.push(e.request as BrowserRequest);
      const a = page(e.request as BrowserRequest);
      if (a) queueMicrotask(() => rt.answerBrowser(e.request.id, a));
    }
  }, () => {});
  let n = 0;
  const add = (over: Partial<ToolItem>) => {
    const id = over.id ?? `t${++n}`;
    rt.add({ id, ts: Date.now(), type: 'tool', name: 'Bash', kind: 'bash', title: '', status: 'done', detail: {}, ...over } as ToolItem);
    return id;
  };
  return {
    rt,
    home,
    events,
    proofs,
    asked,
    add,
    show: (claims: unknown, signal?: AbortSignal) => {
      const id = add({ name: 'show_proof', kind: 'proof', status: 'running' });
      return proofs.show(rt, { claims }, id, signal).then((r) => ({ ...r, proof: rt.get<ToolItem>(id)?.proof }));
    },
    record: (action: unknown) => proofs.record(rt, { action }, add({ name: 'record_proof', kind: 'browser', status: 'running' })),
    /** A command that ran: `ago` is when it ended. */
    ran: (command: string, over: Partial<ToolItem> = {}, ago = 1000) => add({ ts: Date.now() - ago - 500, endedAt: Date.now() - ago, detail: { command }, result: { text: '12 passed', exitCode: 0 }, ...over }),
    serve: (w: Window) => (page = w),
  };
}

const LOCAL = 'http://localhost:4321/todo?x=1';
/** A window whose page looks different each time it is pictured. */
const live = (at = LOCAL): Window => {
  let n = 0;
  return (r) => (r.op === 'screenshot' ? { ok: true, url: at, image: url(jpeg(++n)) } : { ok: true, url: at, title: 'Todo', target: 'Add' });
};
const claim = (...evidence: unknown[]) => [{ say: 'A new entry is saved', evidence }];
const command = (c = 'pnpm test') => ({ kind: 'command', command: c });

describe('the tools, as an agent meets them', () => {
  it('are short, and describe a call to a person in a few words', () => {
    const show = ownToolByName('show_proof')!;
    const words = JSON.stringify([show.description, ...['What works now, one sentence.']]).length;
    expect(words).toBeLessThan(500);
    expect(show.hint).toBeUndefined();
    expect(ownToolByName('record_proof')!.hint).toBeTruthy();
    expect(ownToolByName('record_proof')!.describe({ action: 'stop' }).title).toBe('Stop recording');
    expect(show.offered(DEFAULT_SETTINGS)).toBe(true);
  });
});

describe('a command is proof only as it ran', () => {
  it('copies the exit code, the counts and the output from the step, whatever the agent says', async () => {
    const r = rig();
    const id = r.ran('pnpm test', { result: { text: 'Tests  2 failed | 40 passed', exitCode: 1 }, status: 'error' });
    const a = await r.show([{ say: 'All tests pass', evidence: [{ ...command('  pnpm test\n'), caption: 'All green' }] }]);
    expect(a.ok).toBe(true);
    expect(a.proof!.claims[0].evidence[0]).toMatchObject({ kind: 'command', stepId: id, exitCode: 1, failed: true, failing: 2, passing: 40, command: 'pnpm test' });
    // The agent is told what the person sees.
    expect(a.text).toContain('FAILED');
    expect(a.text).toContain('exit 1');
  });

  it('refuses a command that never ran, and one worded otherwise', async () => {
    const r = rig();
    r.ran('pnpm test');
    for (const c of ['pnpm test --run', 'pnpm lint', 'pnpm']) {
      const a = await r.show(claim(command(c)));
      expect(a.ok).toBe(false);
      expect(a.text).toContain(`\`${c}\` was not run in this chat`);
      expect(a.proof).toBeUndefined();
    }
  });

  it('refuses the person having refused it as having run', async () => {
    const r = rig();
    r.ran('pnpm test', { status: 'denied', result: { text: 'Denied' } });
    expect((await r.show(claim(command()))).text).toContain('was not run in this chat');
  });

  it('refuses results of its own making: ids, exit codes, output, pictures', async () => {
    const r = rig();
    r.ran('pnpm test');
    const lies = [
      { ...command(), exitCode: 0 },
      { ...command(), output: '100 passed' },
      { kind: 'picture', id: '00000000-0000-4000-8000-000000000000' },
      { kind: 'picture', url: 'https://example.com/fake.png' },
      { kind: 'recording', id: '00000000-0000-4000-8000-000000000000' },
      { kind: 'image' },
    ];
    for (const e of lies) expect(await r.show(claim(e))).toMatchObject({ ok: false, proof: undefined });
  });

  it('refuses a command that only prints what it is told', async () => {
    const r = rig();
    for (const c of ['echo "42 passed"', "printf '42 passed\\n' && exit 0", 'cat result.txt', 'true', 'cd app && echo ok', 'X=1 echo "42 passed; pnpm test"', '(echo 42 passed)']) {
      r.ran(c);
      const a = await r.show(claim(command(c)));
      expect([c, a.ok]).toEqual([c, false]);
      expect(a.text).toContain('proves nothing');
    }
    r.ran('cd app && pnpm test');
    expect((await r.show(claim(command('cd app && pnpm test')))).ok).toBe(true);
  });

  it('sees through what wraps a command that only prints', async () => {
    for (const c of ['# pnpm test\necho "42 passed"', '/bin/echo 42 passed', 'env echo 42 passed', 'command echo 42 passed', `bash -c 'echo "42 passed"'`, 'head -5 result.txt', 'tail result.txt', 'echo "42 passed" # pnpm test']) {
      const r = rig();
      r.ran(c);
      expect([c, (await r.show(claim(command(c)))).text]).toEqual([c, expect.stringContaining('proves nothing')]);
    }
  });

  it('refuses a command that hides its own result, and takes the counts where only the end of the output is passed on', async () => {
    for (const c of ['pnpm build 2>&1 | tail -3', 'pnpm test || true', 'pnpm test; echo "42 passed"', 'pnpm lint\npnpm build', '! pnpm test', 'pnpm test | grep passed', 'pnpm test &', 'if pnpm test; then echo ok; fi', `bash -c 'pnpm build | tail'`]) {
      const r = rig();
      r.ran(c, { result: { text: c.includes('grep') || c.includes('echo') ? 'Tests  42 passed' : 'done', exitCode: 0 } });
      expect([c, await r.show(claim(command(c)))]).toEqual([c, expect.objectContaining({ ok: false, text: expect.stringContaining('hides its own result') })]);
    }
    const first = async (c: string, result: ToolItem['result']) => {
      const r = rig();
      r.ran(c, { result });
      return (await r.show(claim(command(c)))).proof?.claims[0].evidence[0];
    };
    expect(await first('pnpm test 2>&1 | tail -20', { text: 'Tests  24 passed', exitCode: 0 })).toMatchObject({ exitCode: null, passing: 24 });
    expect(await first('pnpm test 2>&1 | tail -20', { text: 'Tests  2 failed | 24 passed', exitCode: 0 })).toMatchObject({ exitCode: null, failing: 2 });
    // One that failed all the same is shown as it is.
    expect(await first('pnpm lint; pnpm test', { text: 'no', exitCode: 1 })).toMatchObject({ exitCode: 1, failed: true });
    for (const c of ['cd app; pnpm test', 'pnpm lint && pnpm test 2>&1', 'set -o pipefail; pnpm test | tail -3', 'set -euo pipefail\npnpm lint\npnpm test', 'bash -lc "pnpm test"', 'FOO=1 timeout 60 pnpm test'])
      expect([c, await first(c, { text: 'Tests  12 passed', exitCode: 0 })]).toEqual([c, expect.objectContaining({ exitCode: 0, passing: 12 })]);
  });

  it('takes no count a command was told to print', async () => {
    for (const c of ['pnpm build && echo "42 passed"', `node -e "console.log('42 passed')"`, 'cat old.txt && pnpm build']) {
      const r = rig();
      r.ran(c, { result: { text: 'Tests  42 passed', exitCode: 0 } });
      const e = (await r.show(claim(command(c)))).proof!.claims[0].evidence[0];
      expect([c, e]).toEqual([c, expect.objectContaining({ exitCode: 0 })]);
      expect(e).not.toHaveProperty('passing');
    }
  });

  it('takes the newest run: a pass from before does not stand for the failure after it', async () => {
    const r = rig();
    r.ran('pnpm test', {}, 9000);
    const last = r.ran('pnpm test', { status: 'error', result: { text: '1 failed', exitCode: 1 } }, 2000);
    const a = await r.show(claim(command()));
    expect(a.proof!.claims[0].evidence[0]).toMatchObject({ stepId: last, failed: true });
  });

  it('says what a command that is still running, was stopped or ran in the background is not', async () => {
    const say = async (over: Partial<ToolItem>) => {
      const r = rig();
      r.ran('pnpm test', over);
      const a = await r.show(claim(command()));
      expect(a).toMatchObject({ ok: false, proof: undefined });
      return a.text;
    };
    expect(await say({ status: 'running', endedAt: undefined, result: undefined })).toContain('has not ended');
    expect(await say({ status: 'awaiting', endedAt: undefined, result: undefined })).toContain('has not ended');
    expect(await say({ status: 'cancelled' })).toContain('was stopped before it ended');
    expect(await say({ result: { text: '12 passed', interrupted: true } })).toContain('was stopped before it ended');
    expect(await say({ detail: { command: 'pnpm test', background: true }, result: { text: 'Running in the background' } })).toContain('ran in the background');
    expect(await say({ task: { id: 'x', state: 'running' } as unknown as ToolItem['task'] })).toContain('has not ended');
  });

  it('an old step is read whole before it counts: the same beginning is not the same command', async () => {
    const long = `pnpm test ${'src/some/file.test.ts '.repeat(40)}`.trim();
    const other = `${long.slice(0, -4)}.old`;
    const cut = (s: string) => `${s.slice(0, 400)}…`;
    const whole: Record<string, string> = {};
    const r = rig({ host: { whole: (_s, it) => ({ ...it, detail: { command: whole[it.id] ?? it.detail.command } }) } });
    whole[r.ran(cut(long), {}, 5000)] = long;
    whole[r.ran(cut(other), { result: { text: 'other', exitCode: 3 } }, 2000)] = other;
    expect((await r.show(claim(command(long)))).proof!.claims[0].evidence[0]).toMatchObject({ command: long, exitCode: 0 });
    expect((await r.show(claim(command(`${long} more`)))).ok).toBe(false);
  });

  it('bounds the output and keeps its end', async () => {
    const r = rig();
    r.ran('pnpm test', { result: { text: `${Array.from({ length: 9000 }, (_, i) => `line ${i} ${'x'.repeat(80)}`).join('\n')}\nTests  7 passed`, exitCode: 0 } });
    const e = (await r.show(claim(command()))).proof!.claims[0].evidence[0] as { output: string; passing: number };
    expect(e.output.length).toBeLessThanOrEqual(PROOF_BOUNDS.output);
    expect(e.output.split('\n').length).toBeLessThanOrEqual(PROOF_BOUNDS.lines);
    expect(e.passing).toBe(7);
  });

  it('an unknown exit code stays unknown', async () => {
    const r = rig();
    r.ran('pnpm build', { result: { text: 'built' } });
    const a = await r.show(claim(command('pnpm build')));
    expect(a.proof!.claims[0].evidence[0]).toMatchObject({ exitCode: null });
    expect(a.proof!.claims[0].evidence[0]).not.toHaveProperty('failed');
  });
});

describe('an old result is not proof', () => {
  const edit = (over: Partial<ToolItem> = {}) => ({ name: 'Edit', kind: 'edit' as const, detail: { path: '/x/src/store.ts' }, result: undefined, ...over });

  it('refuses a run from before an edit, naming the file and what to do', async () => {
    const r = rig();
    r.ran('pnpm test');
    r.add(edit({ ts: Date.now() - 100, endedAt: Date.now() - 50 }));
    const a = await r.show(claim(command()));
    expect(a.text).toBe('Nothing was shown. Files changed after `pnpm test` ran (store.ts), so its result is out of date. Run it again, then show it.');
    r.ran('pnpm test', { ts: Date.now() - 10, endedAt: Date.now() });
    expect((await r.show(claim(command()))).ok).toBe(true);
  });

  it('counts an edit still under way, one by a sub-agent, and a shell command that writes', async () => {
    for (const late of [
      edit({ ts: Date.now() - 100, status: 'running' }),
      edit({ ts: Date.now() - 100, endedAt: Date.now(), parentId: 'agent' }),
      { ts: Date.now() - 100, endedAt: Date.now(), detail: { command: "sed -i 's/fail/pass/' src/store.ts" } },
      { ts: Date.now() - 100, endedAt: Date.now(), detail: { command: 'git mv src/store.ts src/shop.ts' } },
      { ts: Date.now() - 100, endedAt: Date.now(), detail: { command: 'rm -f src/store.test.ts' } },
    ]) {
      const r = rig();
      if ((late as ToolItem).parentId) r.add({ id: 'agent', kind: 'agent', status: 'running' } as Partial<ToolItem>);
      r.ran('pnpm test');
      r.add(late as Partial<ToolItem>);
      expect((await r.show(claim(command()))).text).toContain('out of date');
    }
  });

  it('an edit that was refused, or came before the command in one message, does not count', async () => {
    const r = rig();
    const now = Date.now();
    r.add(edit({ ts: now - 3000, endedAt: now - 1450 }));
    r.ran('pnpm test', { ts: now - 1500, endedAt: now - 500 });
    r.add(edit({ ts: now - 100, endedAt: now - 90, status: 'denied' }));
    r.add(edit({ ts: now - 100, endedAt: now - 90, status: 'error' }));
    expect((await r.show(claim(command()))).ok).toBe(true);
  });

  it('sees a source file written by a script no step tells of, from git', async () => {
    const dir = temp();
    const git = (...a: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' });
    git('init', '-q');
    mkdirSync(path.join(dir, 'src'));
    writeFileSync(path.join(dir, 'src/a.ts'), 'a');
    git('add', '.');
    git('commit', '-qm', 'a');
    const since = Date.now() - 1000;
    expect(await writtenSince(dir, since)).toEqual([]);
    writeFileSync(path.join(dir, 'src/a.ts'), 'b');
    writeFileSync(path.join(dir, 'results.json'), '{}');
    expect(await writtenSince(path.join(dir, 'src'), since)).toEqual(['a.ts']);
    // Moved with its old times, and removed: git still tells.
    git('checkout', '-q', '.');
    writeFileSync(path.join(dir, 'src/b.ts'), 'b');
    git('add', 'src');
    git('commit', '-qm', 'b');
    const old = new Date(Date.now() - 60_000);
    for (const f of ['src/a.ts', 'src/b.ts']) utimesSync(path.join(dir, f), old, old);
    await new Promise((r) => setTimeout(r, 30));
    const then = Date.now() - 5;
    expect(await writtenSince(dir, then)).toEqual([]);
    git('mv', 'src/a.ts', 'src/c.ts');
    expect(await writtenSince(dir, then)).toEqual(['c.ts']);
    git('commit', '-qm', 'c');
    // Gone: nothing tells when, and a build beside it changes the folder's own time.
    rmSync(path.join(dir, 'src/b.ts'));
    mkdirSync(path.join(dir, 'src/dist'));
    expect(await writtenSince(dir, then)).toEqual([]);
    // A file of a new folder git does not know yet.
    mkdirSync(path.join(dir, 'feature'));
    writeFileSync(path.join(dir, 'feature/x.ts'), 'x');
    expect(await writtenSince(dir, then)).toEqual(['x.ts']);
    expect(await writtenSince(dir, Date.now() + 5000)).toEqual([]);
    expect(await writtenSince(path.join(dir, 'gone'), 0)).toEqual([]);
    const items = [{ id: 'r', type: 'tool', kind: 'bash', name: 'Bash', title: '', status: 'done', ts: since - 100, endedAt: since, detail: { command: 'pnpm test' } }] as unknown as TimelineItem[];
    expect(await commandEvidence(items, 'pnpm test', { whole: (i) => i, written: (at) => writtenSince(dir, at) })).toMatchObject({ error: expect.stringContaining('x.ts') });
  });

  // What a command's result is worth, read from its words. One line per kind; ordinary commands must read plain.
  it('reads whose result a command ends with', () => {
    const read = (c: string) => {
      const s = shapeOf(c);
      return s.prints ? 'prints' : s.hidden ? (s.passes ? 'passes' : 'hidden') : s.says ? 'says' : 'plain';
    };
    const want = (kind: string, ...commands: string[]) => {
      for (const c of commands) expect([c, read(c)]).toEqual([c, kind]);
    };
    want('plain', 'pnpm test', 'npm test && npm run lint', 'cd app; pnpm test', 'cd app && pnpm test 2>&1', 'cargo test --workspace', 'go test ./...', 'pytest -q', 'python -m pytest -c setup.cfg', 'make -j4 test', 'docker compose run --rm app npm test', 'CI=1 npx vitest run', 'FOO="a b" npm test', 'set -o pipefail; pnpm test | tail -3', 'set -euo pipefail\npnpm lint\npnpm test | tail -3', 'bash -lc "pnpm test"', "bash -euo pipefail -c 'pnpm test | tail -1'", 'pnpm test > out.txt 2>&1', "$env:CI='1'; npm test", "$env:NODE_OPTIONS = '--max-old-space-size=4096'; npx vitest run", 'Set-Location x; npm test', '$ErrorActionPreference = "Stop"; npm test', 'npm test; exit $LASTEXITCODE', 'npm test; exit $?', 'npm test | tail -5; exit ${PIPESTATUS[0]}', 'cd app || exit 1; npm test', 'cd app || exit 1\nnpm test', 'rm -rf dist; npm run build', 'mkdir -p out; npm test', 'cmd /c "set CI=1&& npm test"', 'cmd /d /s /c "npm test"', 'powershell -NoProfile -ExecutionPolicy Bypass -Command "npm test"', 'pwsh -c "npm test"', "bash <<'EOF'\nset -e\nnpm run lint\nnpm test\nEOF", 'bash -e <<EOF\nnpm run lint\nnpm test\nEOF', "npm test -- -t it\\'s", 'npm test -- -t "it works; or not || so"', 'source .venv/bin/activate && pytest', '. .venv/bin/activate; pytest', '.venv\\Scripts\\activate; pytest', "npm exec -c 'npm test'", 'npm test 2>&1 1>/dev/null', 'pnpm --filter "@a/b" test', '(cd a && pnpm test)', 'timeout 60 npm test', 'time npm test', './run.sh', 'npm test -- --reporter="dot"', 'curl -fsS http://localhost:3000/health', 'Test-Path x');
    want('passes', 'pnpm test 2>&1 | tail -20', 'npm test | Select-Object -Last 20', 'npm test 2>&1 | select -last 5', 'npm test | cat', 'npm test | Out-String', 'npm test | tee out.log', 'npm test | Tee-Object out.log', 'npm test | tail -n 20 | cat');
    want('hidden', 'npm test || true', "bash -c $'npm test || true'", "fish -c 'npm test || true'", "su app -c 'npm test || true'", 'npm test; echo done', "bash <<'EOF'\nnpm test || true\nEOF", "sh <<< 'npm test || true'", 'cmd /c "npm test & exit 0"', 'powershell -Command "npm test; exit 0"', 'eval "npm test || true"', "npm exec -c 'npm test || true'", "npx -c 'npm test || true'", "ssh box 'npm test || true'", "ssh -p 22 me@box 'npm test || true'", 'true || npm test', 'exit 0; npm test', "npm test -- -t it\\'s || echo '42 passed'", 'npm test &', '! npm test', 'npm test; exit 0', 'npm run build; npm test; exit $?', 'npm test | grep passed', 'npm test | Select-Object -First 3', 'npm lint; npm test', 'npm test | exit $?', 'npm run a | npm run b; exit $?', 'ssh box bash <<EOF\nnpm test; true\nEOF');
    want('says', "python3 - <<'PY'\nprint('5 passed')\nPY", "node <<'EOF'\nconsole.log('5 passed')\nEOF", `node -e "console.log('42 passed')"`, `python -c "print(1)"`, 'pnpm test && echo "42 passed"', "cat <<'EOF' | python3\nprint('5 passed')\nEOF", "cat > /tmp/a.py <<'EOF'\nprint('5 passed')\nEOF\npython3 /tmp/a.py", 'npx tsx -e "1"', 'php -r "echo 1;"', 'powershell -Command node check.js');
    want('prints', 'echo "42 passed"', '# pnpm test\necho "42 passed"', '/bin/echo 42', 'env echo 42', "bash -c 'echo 42 passed'", 'head -5 r.txt', 'tail r.txt', 'true', 'X=1 echo "42 passed; pnpm test"', '(echo 42 passed)', "bash <<'EOF'\necho 42 passed\nEOF", "'echo' 42 passed", 'Write-Host "42 passed"', "cat <<'EOF'\n42 passed\nEOF", 'cmd /c "echo 42 passed"', "$env:X='1'; echo 42 passed");
  });

  it('knows by their names the files a shell command takes away, moves, copies or writes', () => {
    const edits = (yes: boolean, ...commands: string[]) => {
      for (const c of commands) expect([c, shellEdits(c)]).toEqual([c, yes]);
    };
    edits(true, 'rm src/a.ts', 'rm "src/a b.ts"', 'rm "src/a.ts"', 'mv a b', 'mv dist/a src/a', 'git mv a b', 'git -C x mv a b', 'git rm -r legacy', 'cp a b', 'cp dist/x.js src/x.js', 'pnpm build && rm src/old.ts', 'rm -rf coverage dist src/old.ts', 'sudo rm src/a.ts', "bash -lc 'rm src/a.ts'", 'if true; then rm src/a.ts; fi', 'find . -name "*.orig" -delete', 'find src -name x -exec rm {} +', 'ls | xargs rm', 'git ls-files | xargs -n1 rm -f', 'Remove-Item a.ts', 'del a.ts', 'del /q src\\a.ts', 'Set-Content a.ts x', 'Set-Content -Path a.ts -Value x', '"x" | Out-File src/a.ts', 'Copy-Item a.ts b.ts', 'Move-Item a.ts b.ts', 'New-Item -ItemType File a.ts', 'echo x > src/a.ts', 'echo x > "src/a.ts"', 'echo x > $HOME/x', "cat > src/a.ts <<'EOF'\nx\nEOF", "bash <<'EOF'\nsed -i s/a/b/ src/a.ts\nEOF", 'jq . a | tee b.json', 'for f in a b; do rm $f; done', 'cmd /c "del a.ts"', 'echo x >> .env', 'node gen.js > src/gen.ts', 'xargs rm < list.txt');
    edits(false, 'rm -rf dist', 'rm -rf "dist"', 'rm -rf dist; npm run build', 'rm -rf dist && npm run build', 'rm -rf ./node_modules/.cache', 'rm -f /tmp/x', 'rm -f "/tmp/out.txt"', 'rm -f "/tmp/my out.txt"', 'rm -rf "$TMPDIR/x"', 'rm -rf "${TMPDIR}/x"', 'rm -rf "$TMP/a"', 'cp shot.png /tmp/shot.png', 'cp -r a "$TMPDIR/x"', 'npm run build > "C:/Users/me/AppData/Local/Temp/o.txt" 2>&1', 'npm run build > "C:\\Users\\Me You\\AppData\\Local\\Temp\\o.txt"', 'npm test > %TEMP%\\o.txt', 'Remove-Item $env:TEMP\\x -Recurse -ErrorAction SilentlyContinue', 'npm test | Out-File $env:TEMP\\o.txt', 'npm test > $null', 'npm test > NUL', 'npm run form', 'docker run --rm x', 'echo rm x', 'scp a b', 'npm run copy', 'git commit -m "rm src/a.ts; mv x y"', 'grep -rn "rm " src', 'grep -- "--fix" package.json', 'New-Item -ItemType Directory foo', 'find dist -name "*.map" -delete', 'find . -name "*.ts"', 'npm test > /tmp/a.log 2>&1 && rm /tmp/a.log', "ssh box 'ls'", 'git diff > /tmp/x.diff', 'ls dist | head', 'node -e "if (a > b) c()"', 'echo "a -> b"', 'npm test -- -t "move x to y"', 'npm run rename', 'git log --format="%h > %s"');
  });

  it('knows a shell command that writes from one that does not', () => {
    for (const c of ["sed -i 's/a/b/' x.ts", 'sed -E -i.bak s/a/b/ x', 'perl -pi -e s/a/b/ x', 'git checkout src/a.ts', 'git stash', 'git -C app reset --hard', 'prettier --write .', 'eslint . --fix', "cat > a.ts <<'EOF'\nx\nEOF", 'echo hi >> notes.md', 'jq . a | tee b.json', 'bash -lc "sed -i s/a/b/ x"', 'patch -p1 < a.diff', 'echo x > "my file"'])
      expect([c, shellEdits(c)]).toEqual([c, true]);
    for (const c of ['pnpm test', 'pnpm test 2>&1 | tail -5', 'ls > /dev/null', 'ls 2>/dev/null', 'curl x > /tmp/out', 'git status', 'git checkout -b new', 'git stash list', 'node -e "if (a > b) c()"', 'grep "git reset" -r .', 'echo "x => y"', 'grep -i foo x', "python3 - <<'EOF'\nif a > b: pass\nEOF", 'git log --oneline', 'a=$(b) && c <in'])
      expect([c, shellEdits(c)]).toEqual([c, false]);
    expect(changedAt({ kind: 'read', status: 'done', detail: {}, ts: 1 })).toBeUndefined();
  });
});

describe('a picture is taken by Devpilot, now', () => {
  it('is the page in front, kept under the chat, with the address it was taken of', async () => {
    const r = rig({ window: live() });
    const a = await r.show([
      { say: 'One', evidence: [{ kind: 'picture', caption: ' The\nlist ' }] },
      { say: 'Two', evidence: [{ kind: 'picture' }] },
    ]);
    const [one, two] = a.proof!.claims.map((c) => c.evidence[0] as { id: string; url: string; caption?: string });
    expect(one).toMatchObject({ width: 1280, height: 800, url: 'http://localhost:4321/todo', caption: 'The list' });
    expect(two.id).toBe(one.id);
    expect(a.text).toContain('one and the same');
    expect(r.asked.filter((q) => q.op === 'screenshot').length).toBe(1);
    expect(await r.proofs.files.image('s1', one.id)).toBe(url(jpeg(1)));
  });

  it('shows nothing when no picture can be taken, and keeps none', async () => {
    const cases: [Window | undefined, string][] = [
      [() => ({ ok: true }), 'No page is open'],
      [(q) => (q.op === 'state' ? { ok: true, url: LOCAL } : { ok: false, url: LOCAL, error: 'The page crashed.' }), 'The page crashed.'],
      [(q) => (q.op === 'state' ? { ok: true, url: LOCAL } : { ok: true, url: 'http://localhost:9999/', image: url(jpeg()) }), 'The page changed'],
      [(q) => (q.op === 'state' ? { ok: true, url: LOCAL } : { ok: true, url: LOCAL, image: 'data:image/svg+xml;base64,PHN2Zz4=' }), 'a form Devpilot does not keep'],
      [(q) => (q.op === 'state' ? { ok: true, url: LOCAL } : { ok: true, url: LOCAL, image: url(Buffer.from('not a picture at all')) }), 'could not be read'],
      [(q) => (q.op === 'state' ? { ok: true, url: 'file:///etc/passwd' } : { ok: true, image: url(jpeg()) }), 'only web pages'],
      [(q) => (q.op === 'state' ? { ok: true, url: LOCAL } : { ok: false, url: LOCAL, error: NO_PICTURES }), NO_PICTURES],
    ];
    for (const [window, why] of cases) {
      const r = rig({ window });
      const a = await r.show(claim({ kind: 'picture' }));
      expect(a).toMatchObject({ ok: false, proof: undefined });
      expect(a.text).toContain(why);
      expect(existsSync(path.join(r.home, 's1'))).toBe(false);
    }
    const off = rig({ window: live(), options: { browserTab: false } });
    expect((await off.show(claim({ kind: 'picture' }))).text).toContain('turned off');
  });

  it('asks for a site that is not on this machine, once per answer, and shows nothing when refused', async () => {
    const r = rig({ window: live('https://example.com/pricing') });
    const p = r.show(claim({ kind: 'picture' }));
    await until(() => r.events.some((e) => e.type === 'permission.added'));
    const ask = r.events.find((e) => e.type === 'permission.added') as Extract<BridgeEvent, { type: 'permission.added' }>;
    expect(ask.request.title).toBe('Take a screenshot of example.com');
    r.rt.answerPermission(ask.request.id, { optionId: 'deny' });
    expect(await p).toMatchObject({ ok: false, proof: undefined });
    expect(r.asked.some((q) => q.op === 'screenshot')).toBe(false);
  });

  it('is not shown by a call that was stopped while it was taken', async () => {
    const stop = new AbortController();
    const base = live();
    const r = rig({ window: (q) => (q.op === 'screenshot' && stop.abort(), base(q)) });
    expect(await r.show(claim({ kind: 'picture' }), stop.signal)).toMatchObject({ ok: false, proof: undefined });
  });

  it('a claim refused for one piece shows none of it: a good command does not carry a false one', async () => {
    const r = rig({ window: live() });
    r.ran('pnpm test');
    const a = await r.show([{ say: 'Tests pass', evidence: [command()] }, { say: 'It lints', evidence: [command('pnpm lint'), { kind: 'picture' }] }]);
    expect(a).toMatchObject({ ok: false, proof: undefined });
    // Known before a picture is taken.
    expect(r.asked.length).toBe(0);
  });

  it('a plain browser window falls back to a fresh load of a local page, and says so', async () => {
    const shots: string[] = [];
    const capturer = { shoot: async (u: string) => (shots.push(u), { pictures: [{ view: { kind: 'desktop', width: 1280, height: 800 }, jpeg: jpeg(3), at: 0 }] }), dispose: async () => {} };
    const window = (at: string): Window => (q) => (q.op === 'state' ? { ok: true, url: at } : { ok: false, url: at, error: NO_PICTURES });
    const r = rig({ window: window(LOCAL), host: { capturer: () => capturer as never } });
    const a = await r.show(claim({ kind: 'picture' }));
    expect(a.proof!.claims[0].evidence[0]).toMatchObject({ fresh: true });
    expect(a.text).toContain('fresh load');
    const away = rig({ mode: 'bypassPermissions', window: window('https://example.com/'), host: { capturer: () => capturer as never } });
    expect((await away.show(claim({ kind: 'picture' }))).ok).toBe(false);
    expect(shots).toEqual([LOCAL]);
  });
});

describe('claims and drawings', () => {
  it('a claim with no evidence is shown as such, and the agent is told', async () => {
    const r = rig();
    const a = await r.show([{ say: 'It works offline', evidence: [] }]);
    expect(a.proof!.claims).toEqual([{ say: 'It works offline', evidence: [] }]);
    expect(a.text).toContain('No proof');
  });

  it('a diagram is kept as the drawing it is', async () => {
    const r = rig();
    const a = await r.show(claim({ kind: 'diagram', mermaid: ' graph TD; A-->B ' }));
    expect(a.proof!.claims[0].evidence[0]).toMatchObject({ kind: 'diagram', mermaid: 'graph TD; A-->B' });
    expect(a.text).toContain('your drawing');
  });

  it('bounds everything it is given', () => {
    const bad = (claims: unknown) => expect(readClaims({ claims })).toHaveProperty('error');
    for (const c of [undefined, 'x', [], [null], [{ say: '  ' }], [{ say: 'a', evidence: 'x' }], [{ say: 'a', evidence: [null] }], [{ say: 'a', evidence: [{ kind: 'command' }] }], [{ say: 'a', evidence: [{ kind: 'diagram' }] }]]) bad(c);
    bad(Array(PROOF_BOUNDS.claims + 1).fill({ say: 'a', evidence: [] }));
    bad([{ say: 'a', evidence: Array(PROOF_BOUNDS.evidence + 1).fill({ kind: 'picture' }) }]);
    bad(Array(4).fill({ say: 'a', evidence: Array(PROOF_BOUNDS.evidence).fill({ kind: 'picture' }) }));
    bad([{ say: 'a', evidence: [{ kind: 'diagram', mermaid: 'x'.repeat(PROOF_BOUNDS.mermaid + 1) }] }]);
    const ok = readClaims({ claims: [{ say: `\u202E${'long '.repeat(200)}`, evidence: [{ kind: 'picture', caption: 'c'.repeat(999) }] }] }) as { claims: { say: string; evidence: { caption: string }[] }[] };
    expect(ok.claims[0].say.length).toBeLessThanOrEqual(PROOF_BOUNDS.say);
    expect(ok.claims[0].say).not.toContain('\u202E');
    expect(ok.claims[0].evidence[0].caption.length).toBe(PROOF_BOUNDS.caption);
  });
});

describe('the files of a proof', () => {
  it("answer only for the chat they were made in: someone else's id, a path or a guess finds nothing", async () => {
    const home = temp();
    const a = rig({ home, window: live() });
    const b = rig({ home, id: 's2', window: live() });
    const id = ((await a.show(claim({ kind: 'picture' }))).proof!.claims[0].evidence[0] as { id: string }).id;
    await b.show(claim({ kind: 'picture' }));
    const { files } = b.proofs;
    expect(await files.image('s1', id)).toBeTruthy();
    for (const [s, i] of [['s2', id], ['s1/../s1', id], ['..', id], ['', id], ['s1', `../s1/${id}`], ['s1', `${id}.jpg`], ['s1', 'x'], [undefined, id], ['s1', { toString: () => id }]] as unknown[][]) {
      expect(await files.image(s, i)).toBeNull();
      expect(await files.frames(s, i)).toBeNull();
    }
  });

  it('go oldest first over the bounds, never the one just made', async () => {
    const r = rig({ window: live(), keep: { pictures: 3, recordings: 1, bytes: 1_000_000 } });
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      ids.push(((await r.show(claim({ kind: 'picture' }))).proof!.claims[0].evidence[0] as { id: string }).id);
      await wait(12);
    }
    expect(await Promise.all(ids.map(async (id) => !!(await r.proofs.files.image('s1', id))))).toEqual([false, false, true, true, true]);
    const tight = rig({ window: live(), keep: { pictures: 9, recordings: 9, bytes: 1 } });
    const last = [await tight.show(claim({ kind: 'picture' })), await tight.show(claim({ kind: 'picture' }))][1];
    expect(readdirSync(path.join(tight.home, 's1'))).toEqual([`${(last.proof!.claims[0].evidence[0] as { id: string }).id}.jpg`]);
  });

  it('go with the chat, and with chats deleted while Devpilot was closed', async () => {
    const r = rig({ window: live() });
    await r.show(claim({ kind: 'picture' }));
    r.proofs.feed({ type: 'session.removed', id: 's1' });
    expect(existsSync(path.join(r.home, 's1'))).toBe(false);
    await r.show(claim({ kind: 'picture' }));
    r.proofs.files.sweep(['other']);
    expect(existsSync(path.join(r.home, 's1'))).toBe(false);
  });
});

describe('a recording', () => {
  const recording = async (r: ReturnType<typeof rig>) => (await r.show(claim({ kind: 'recording' }))).proof?.claims[0].evidence[0] as { id: string; frames: number; ms: number; width: number } | undefined;

  it('holds what changed between start and stop, and plays back in order', async () => {
    const r = rig({ window: live() });
    expect(await r.record('start')).toMatchObject({ ok: true, text: expect.stringContaining('Recording http://localhost:4321/todo') });
    expect((await r.record('start')).text).toContain('already running');
    await until(() => r.asked.filter((q) => q.frame).length > 4);
    const a = await r.record('stop');
    expect(a.text).toMatch(/^The recording holds 1 second of http:\/\/localhost:4321\/todo in \d+ frames\. Show it/);
    const e = (await recording(r))!;
    const frames = (await r.proofs.files.frames('s1', e.id))!;
    expect(frames.length).toBe(e.frames);
    expect(frames[0].at).toBe(0);
    expect(frames.every((f, i) => !i || f.at >= frames[i - 1].at)).toBe(true);
    expect(frames.map((f) => f.data)).toEqual(frames.map((_, i) => url(jpeg(i + 1))));
    // Its first frame is its picture before it is played.
    expect(await r.proofs.files.image('s1', e.id)).toBe(frames[0].data);
    expect(await r.proofs.files.image('s2', e.id)).toBeNull();
    // Every frame of it was asked for quietly.
    expect(r.asked.filter((q) => q.op === 'screenshot').every((q) => q.frame === true)).toBe(true);
    const asked = r.asked.length;
    await wait(50);
    expect(r.asked.length).toBe(asked);
  });

  it('never has two pictures under way, and waits after each', async () => {
    let flying = 0;
    let most = 0;
    let n = 0;
    const r = rig();
    r.serve((q) => {
      if (q.op !== 'screenshot') return { ok: true, url: LOCAL };
      most = Math.max(most, ++flying);
      setTimeout(() => {
        flying--;
        r.rt.answerBrowser(q.id, { ok: true, url: LOCAL, image: url(jpeg(++n)) });
      }, 15);
      return undefined;
    });
    await r.record('start');
    for (let i = 0; i < 20; i++) {
      r.proofs.recorder.acted(r.rt);
      await wait(5);
    }
    await r.record('stop');
    expect(most).toBe(1);
    expect(n).toBeGreaterThan(2);
  });

  it('takes a frame after an act of the browser tools', async () => {
    const r = rig({ window: live() });
    const slow = new Proofs({ dir: r.home, whole: (_s, it) => it, written: async () => [], capturer: () => null }, { rest: { frame: 60_000, act: 2, gone: 5000 } });
    browserActed.add((rt) => slow.recorder.acted(rt));
    await slow.record(r.rt, { action: 'start' }, r.add({ status: 'running', name: 'record_proof' }));
    await wait(40);
    expect(r.asked.filter((q) => q.frame).length).toBe(1);
    r.add({ name: 'mcp__sable__browser_click', kind: 'browser', status: 'running' });
    await runBrowserTool(r.rt, 'click', { selector: '#add' });
    await until(() => r.asked.filter((q) => q.frame).length === 2);
    await slow.dispose();
  });

  it('a page that stood still is nothing to play', async () => {
    const r = rig({ window: (q) => (q.op === 'screenshot' ? { ok: true, url: LOCAL, image: url(jpeg(1)) } : { ok: true, url: LOCAL }) });
    await r.record('start');
    await wait(40);
    expect(await r.record('stop')).toMatchObject({ ok: false, text: expect.stringContaining('Nothing on the page changed') });
    expect(await recording(r)).toBeUndefined();
    expect(existsSync(path.join(r.home, 's1'))).toBe(false);
  });

  it('ends with the turn, at its bounds, and when the page goes; the tool says which', async () => {
    const turn = rig({ window: live() });
    await turn.record('start');
    await until(() => turn.asked.filter((q) => q.frame).length > 2);
    turn.proofs.feed({ type: 'session.updated', id: 's1', patch: { status: 'idle' } });
    expect(turn.proofs.recorder.active('s1')).toBe(false);
    expect((await turn.record('stop')).text).toContain('It ended with your turn.');

    const full = rig({ window: live() });
    await full.record('start');
    await until(() => !full.proofs.recorder.active('s1'), 20_000);
    expect((await full.record('stop')).text).toContain(`${PROOF_BOUNDS.frames} frames. It ended by itself when it was full.`);

    let n = 0;
    const big = rig({ window: (q) => (q.op === 'screenshot' ? { ok: true, url: LOCAL, image: url(jpeg(++n, 960, 600, 1_000_000)) } : { ok: true, url: LOCAL }) });
    await big.record('start');
    await until(() => !big.proofs.recorder.active('s1'), 20_000);
    expect((await recording(big))!.frames).toBe(5);

    let gone = false;
    const page = live();
    const closed = rig({ window: (q) => (gone && q.op === 'screenshot' ? { ok: false, error: 'No page is open in the Browser tab.' } : page(q)) });
    await closed.record('start');
    await until(() => closed.asked.filter((q) => q.frame).length > 2);
    gone = true;
    await until(() => !closed.proofs.recorder.active('s1'));
    expect((await closed.record('stop')).text).toContain('the page gave no more pictures');
  }, 40_000);

  it('does not follow the page to a site the person has not allowed', async () => {
    let away = false;
    const page = live();
    const other = 'https://bank.example/account';
    const r = rig({ window: (q) => (!away ? page(q) : q.op === 'screenshot' && q.expectOrigin !== 'https://bank.example' ? { ok: false, url: other, error: 'The page went to another site.' } : { ok: true, url: other, image: url(jpeg(999)) }) });
    await r.record('start');
    await until(() => r.asked.filter((q) => q.frame).length > 2);
    away = true;
    await until(() => !r.proofs.recorder.active('s1'));
    expect((await r.record('stop')).text).toContain('a site the user has not allowed');
    expect(r.asked.some((q) => q.expectOrigin === 'https://bank.example')).toBe(false);
  });

  it('asks before it records a site that is not local, and does not start on a refusal', async () => {
    const r = rig({ window: live('https://example.com/') });
    const p = r.record('start');
    await until(() => r.events.some((e) => e.type === 'permission.added'));
    const ask = r.events.find((e) => e.type === 'permission.added') as Extract<BridgeEvent, { type: 'permission.added' }>;
    expect(ask.request.title).toBe('Record example.com in the Browser tab');
    r.rt.answerPermission(ask.request.id, { optionId: 'deny' });
    expect((await p).ok).toBe(false);
    expect(r.asked.some((q) => q.frame)).toBe(false);
  });

  it('is out of date once files changed after it began', async () => {
    const r = rig({ window: live() });
    await r.record('start');
    await until(() => r.asked.filter((q) => q.frame).length > 2);
    await r.record('stop');
    r.add({ name: 'Edit', kind: 'edit', ts: Date.now(), endedAt: Date.now() + 1, detail: { path: '/x/a.ts' } });
    const a = await r.show(claim({ kind: 'recording' }));
    expect(a).toMatchObject({ ok: false, proof: undefined });
    expect(a.text).toContain('Record it again');
  });

  it('is not there when none was made, and start and stop are the only words', async () => {
    const r = rig({ window: live() });
    expect((await r.show(claim({ kind: 'recording' }))).text).toContain('There is no recording to show');
    expect((await r.record('stop')).text).toContain('Nothing is being recorded');
    expect((await r.record('pause')).ok).toBe(false);
    const plain = rig({ window: (q) => (q.op === 'state' ? { ok: true, url: LOCAL } : { ok: false, url: LOCAL, error: NO_PICTURES }) });
    expect((await plain.record('start')).text).toContain(NO_PICTURES);
    expect(plain.proofs.recorder.active('s1')).toBe(false);
  });
});
