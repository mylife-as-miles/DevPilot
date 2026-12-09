import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { PHONE_METHODS, type UserItem } from '../../shared/protocol';
import { App } from '../../server/app';
import { DemoProvider } from '../../server/providers/demo';
import { callKnowledge } from '../../server/providers/knowledge-tool';
import { registerIntelligence } from '../../server/services/intelligence';
import { WEB_DESK } from '../../server/services/web-desk';

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env, GIT_AUTHOR_NAME: 'Code graph tests', GIT_AUTHOR_EMAIL: 'test@example.invalid',
      GIT_COMMITTER_NAME: 'Code graph tests', GIT_COMMITTER_EMAIL: 'test@example.invalid',
    },
  }).trim();
}

it('indexes committed TypeScript through the local bridge and shares file anchors with project memory', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'devpilot-codebase-test-'));
  const cwd = path.join(root, 'checkout');
  const clone = path.join(root, 'clone');
  const home = path.join(root, 'profile');
  let app: App | undefined;
  const open = () => {
    const current = new App({ home, quiet: true, providers: [ctx => new DemoProvider(ctx)] });
    registerIntelligence(current);
    app = current;
    return current;
  };
  const memory = {
    kind: 'technical_constraint' as const, title: 'Retain checkout currency',
    content: 'Older clients read the currency field.', relatedFiles: ['src/checkout.ts'],
  };

  try {
    await mkdir(path.join(cwd, 'src'), { recursive: true });
    await mkdir(home);
    await writeFile(path.join(home, 'state.json'), JSON.stringify({
      projects: [], settings: { onboarded: true, prewarm: false }, sessions: [], accounts: [],
    }));
    await writeFile(path.join(cwd, 'src/checkout.ts'), 'import { roundAmount } from "./rounding.js";\nexport function quote() { return roundAmount(10); }\n');
    await writeFile(path.join(cwd, 'src/rounding.ts'), 'export function roundAmount(n: number) { return Math.round(n); }\n');
    git(cwd, 'init', '-b', 'main');
    git(cwd, 'add', '.');
    git(cwd, 'commit', '-m', 'Initial checkout');
    const firstCommit = git(cwd, 'rev-parse', 'HEAD');
    git(cwd, 'clone', cwd, clone);

    let current = open();
    const sessionId = (await current.call('session.create', { provider: 'demo', cwd, title: 'Checkout', mode: 'default' })).session.id;
    const params = { sessionId };
    const cloneId = (await current.call('session.create', { provider: 'demo', cwd: clone, title: 'Clone', mode: 'default' })).session.id;
    expect(await current.call('codebase.status', params)).toMatchObject({ state: 'not-indexed', policy: { enabled: true, automatic: false } });

    vi.stubEnv('GIT_DIR', path.join(clone, '.git'));
    vi.stubEnv('GIT_WORK_TREE', clone);
    try {
      expect(await current.call('codebase.build', params)).toMatchObject({
        state: 'ready', index: { commit: firstCommit, files: 2, symbols: 2, parsed: 2 },
      });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(await current.call('intelligence.status', params)).toMatchObject({ status: 'disabled' });
    await current.call('intelligence.policy', { ...params, policy: { enabled: true } });
    const { id } = await current.call('intelligence.save', { ...params, memory });
    expect(await current.call('codebase.search', { ...params, query: 'quo' })).toMatchObject({
      index: { commit: firstCommit }, matches: [{ name: 'quote', kind: 'function', path: 'src/checkout.ts', line: 2, exported: true }],
    });
    expect(await current.call('codebase.file', { ...params, path: 'src/checkout.ts' })).toMatchObject({
      file: { dependencies: ['src/rounding.ts'], memoryIds: [id] },
    });
    expect(await current.call('codebase.file', { ...params, path: 'src/rounding.ts' })).toMatchObject({
      file: { importers: ['src/checkout.ts'] },
    });
    const runtime = current.runtime(sessionId);
    const tool = await callKnowledge(current.intelligence, runtime, 'get_code_file', { path: 'src/checkout.ts' });
    expect(tool.ok).toBe(true);
    expect(JSON.parse(tool.text)).toMatchObject({ file: { dependencies: ['src/rounding.ts'] } });
    expect(await callKnowledge(current.intelligence, runtime, 'get_code_file', { path: '../outside.ts' })).toMatchObject({ ok: false });
    runtime.add<UserItem>({ type: 'user', text: 'Remote request', state: 'sent', remote: true });
    expect(await callKnowledge(current.intelligence, runtime, 'search_code_symbols', { query: 'quo' })).toMatchObject({ ok: false });
    await current.call('intelligence.policy', { sessionId: cloneId, policy: { enabled: true } });
    expect(await current.call('codebase.status', { sessionId: cloneId })).toMatchObject({ state: 'not-indexed' });

    await writeFile(path.join(cwd, 'src/checkout.ts'), 'import { roundAmount } from "./rounding.js";\nexport function quoteTotal() { return roundAmount(20); }\n');
    git(cwd, 'add', '.');
    git(cwd, 'commit', '-m', 'Name the checkout total');
    const nextCommit = git(cwd, 'rev-parse', 'HEAD');
    expect(await current.call('codebase.status', params)).toMatchObject({ state: 'stale', currentCommit: nextCommit, index: { commit: firstCommit } });
    await expect(current.call('codebase.search', { ...params, query: 'quo' })).rejects.toThrow(/out of date/i);
    expect(await current.call('codebase.build', params)).toMatchObject({ state: 'ready', index: { commit: nextCommit, reused: 1 } });

    await current.dispose();
    current = open();
    expect(await current.call('codebase.search', { ...params, query: 'quo' })).toMatchObject({
      index: { commit: nextCommit }, matches: [{ name: 'quoteTotal', path: 'src/checkout.ts' }],
    });
    await current.call('intelligence.clear', { ...params, confirm: true });
    expect(await current.call('codebase.file', { ...params, path: 'src/checkout.ts' })).toMatchObject({
      file: { dependencies: ['src/rounding.ts'], memoryIds: [] },
    });
    const restored = await current.call('intelligence.save', { ...params, memory });
    expect(restored.id).toBe(id);

    // Committed and effective views honor independent provenance when rules change.
    expect(await current.call('codebase.build', { ...params, mode: 'effective' })).toMatchObject({ state: 'ready' });
    current.intelligence.code.activate(current.runtime(sessionId), true);
    expect(await current.call('codebase.status', { ...params, mode: 'effective' })).toMatchObject({ state: 'stale' });
    await expect(current.call('codebase.search', { ...params, mode: 'effective', query: 'quo' })).rejects.toThrow(/out of date/i);
    expect(await current.call('codebase.status', params)).toMatchObject({ state: 'ready' });

    await current.call('codebase.configure', { ...params, policy: { exclude: ['src/rounding.ts'] } });
    await current.dispose();
    current = open();
    expect(await current.call('codebase.status', params)).toMatchObject({ state: 'stale', policy: { exclude: ['src/rounding.ts'] } });
    await expect(current.call('codebase.file', { ...params, path: 'src/rounding.ts' })).rejects.toThrow(/out of date/i);
    await expect(current.call('codebase.search', { ...params, query: 'roundAmount' })).rejects.toThrow(/out of date/i);
    expect(await current.call('codebase.build', params)).toMatchObject({ state: 'ready', index: { files: 1 } });
    expect(await current.call('codebase.file', { ...params, path: 'src/rounding.ts' })).toMatchObject({ file: null });

    expect(await current.call('codebase.clear', { ...params, confirm: true })).toMatchObject({ state: 'not-indexed' });
    expect(await current.call('intelligence.detail', { ...params, id })).toMatchObject({ memory: { title: memory.title } });
  } finally {
    try { await app?.dispose(); } finally { await rm(root, { recursive: true, force: true }); }
  }
}, 45_000);

it('keeps codebase operations outside both remote method allowlists', () => {
  expect(PHONE_METHODS.some(method => method.startsWith('codebase.'))).toBe(false);
  for (const name of ['status', 'search', 'file', 'build', 'configure', 'cancel', 'inspect', 'symbol', 'impact', 'clear'] as const) {
    expect(WEB_DESK[`codebase.${name}`].allow).toBe(false);
  }
});
