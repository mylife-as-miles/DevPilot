import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { SessionRuntime } from '../../server/core/runtime';
import { Intelligence } from '../../server/intelligence/service';

it('reconciles opted-in scopes, invalidates observed edits, and resumes paused updates', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'devpilot-code-scheduler-'));
  const cwd = path.join(dir, 'project');
  const source = path.join(cwd, 'summary.ts');
  const memory = new Intelligence(path.join(dir, 'profile'), undefined, { current: () => true, onScreen: () => true });
  const rt = new SessionRuntime({
    cwd, provider: 'codex', id: 'code-schedule', title: '', titleSource: 'user', model: 'fixture', mode: 'default', status: 'idle',
    createdAt: 1, updatedAt: 1, usage: { inputTokens: 0, outputTokens: 0, turns: 0 },
  }, () => {}, () => {});
  function git(...args: string[]) {
    execFileSync('git', ['-C', cwd, ...args], { stdio: 'ignore' });
  }
  try {
    await mkdir(cwd);
    await writeFile(source, 'export function calculateSummary() { return 1; }\n');
    git('init', '-qb', 'main');
    git('add', '.');
    git('-c', 'user.name=Scheduler fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Initial fixture');
    expect(await memory.code.status(rt, 'effective')).toMatchObject({ state: 'not-indexed' });
    await memory.code.configure(rt, { automatic: true });
    await vi.waitFor(async () => {
      expect(await memory.code.status(rt, 'effective')).toMatchObject({ state: 'ready', index: { files: 1, changes: 0 } });
    }, { interval: 180, timeout: 20_000 });

    await memory.code.configure(rt, { paused: true });
    await writeFile(source, 'export function calculateSummary() { return 2; }\n');
    memory.code.gitChanged(cwd);
    expect(await memory.code.status(rt, 'effective')).toMatchObject({ state: 'stale', policy: { paused: true } });
    await expect(memory.code.search(rt, { query: 'calculateSummary', mode: 'effective' })).rejects.toThrow(/out of date/i);
    expect(await memory.code.status(rt, 'committed')).toMatchObject({ state: 'ready', index: { changes: 0 } });

    await memory.code.configure(rt, { paused: false });
    await vi.waitFor(async () => {
      const status = await memory.code.status(rt, 'effective');
      expect(status).toMatchObject({ state: 'ready', index: { changes: 1 } });
    }, { interval: 180, timeout: 18_000 });
    expect(await memory.code.inspect(rt, 'summary.ts', 'effective')).toMatchObject({
      file: { file: { layer: 'working_tree' } },
    });
  } finally {
    try { await memory.dispose(); } finally { await rm(dir, { recursive: true, force: true }); }
  }
}, 48_000);
