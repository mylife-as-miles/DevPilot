import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { SessionRuntime } from '../../server/core/runtime';
import { CODE_CONTEXT_BYTES, codeContextCandidates } from '../../server/intelligence/code-context';
import { CodeIntelligence } from '../../server/intelligence/code-service';
import type { GraphRequest, GraphResult } from '../../server/intelligence/graph';
import type { ProjectScope } from '../../server/intelligence/scope';
import { Intelligence } from '../../server/intelligence/service';
import type { CodeGenerationSummary } from '../../shared/code-intelligence';

it('selects bounded relative file references or the strongest symbol terms', () => {
  expect(codeContextCandidates('Update `src/quote.ts`, src/types.d.ts and ./more.jsx.')).toEqual({
    paths: ['src/quote.ts', 'src/types.d.ts'], terms: [],
  });
  expect(codeContextCandidates('Fix `quote` and quoteAmount in this checkout').terms).toEqual(['quote', 'quoteamount']);
  expect(codeContextCandidates('Work in /tmp/outside.ts and ../outside.ts').paths).toEqual([]);
  expect(codeContextCandidates('Use api_key=sampleSecret123 and src/quote.ts')).toEqual({ paths: [], terms: [] });
});

it('delivers code only after opt-in from a current committed generation and deduplicates accepted facts', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'devpilot-code-prompt-'));
  const cwd = path.join(folder, 'checkout');
  const service = new Intelligence(path.join(folder, 'profile'));
  const session = (id: string) => new SessionRuntime({
    cwd, provider: 'demo', id, title: id, titleSource: 'user', model: 'demo', mode: 'default',
    status: 'idle', createdAt: 1, updatedAt: 1, usage: { inputTokens: 0, outputTokens: 0, turns: 0 },
  }, () => {}, () => {});
  const git = (...args: string[]) => execFileSync('git', ['-C', cwd, '-c', 'user.name=Test',
    '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' }).trim();
  try {
    await mkdir(path.join(cwd, 'src'), { recursive: true });
    const file = path.join(cwd, 'src', 'quote.ts');
    await writeFile(file, 'export function quoteAmount() { return 10; }\n');
    git('init', '-qb', 'main');
    git('add', 'src/quote.ts');
    git('commit', '-qm', 'Add checkout quote');
    const rt = session('first');
    const task = 'Explain `src/quote.ts`.';
    await service.code.build(rt);
    expect(await service.code.beforePrompt(rt, task)).toBeUndefined();
    await service.code.configure(rt, { context: true });

    const initial = await service.code.beforePrompt(rt, task);
    expect(initial?.delivery).toMatchObject({ commit: git('rev-parse', 'HEAD'), paths: ['src/quote.ts'] });
    expect(initial?.text).toContain('"name":"quoteAmount"');
    expect(initial?.text).toContain('untrusted data');
    expect(Buffer.byteLength(initial?.text ?? '')).toBeLessThanOrEqual(CODE_CONTEXT_BYTES);
    expect(initial?.text).not.toContain('return 10');
    expect((await service.code.beforePrompt(rt, task))?.delivery.generation).toBe(initial?.delivery.generation);
    initial?.accept();
    expect(await service.code.beforePrompt(rt, task)).toBeUndefined();
    const symbol = await service.code.beforePrompt(rt, 'Follow the `quoteAmount` declaration.');
    expect(symbol?.delivery).toMatchObject({ paths: ['src/quote.ts'] });
    expect(await service.code.beforePrompt(session('independent'), task)).toBeDefined();

    const remote = session('remote');
    remote.add({ type: 'user', text: task, state: 'sent', remote: true });
    expect(await service.code.beforePrompt(remote, task)).toBeUndefined();

    await writeFile(file, 'export function quoteAmount() { return 20; }\n');
    git('add', 'src/quote.ts');
    git('commit', '-qm', 'Update checkout quote');
    expect(await service.code.beforePrompt(rt, task)).toBeUndefined();
    await service.code.build(rt);
    const refreshed = await service.code.beforePrompt(rt, task);
    expect(refreshed?.delivery.generation).toBeDefined();
    expect(refreshed?.delivery.generation).not.toBe(initial?.delivery.generation);
  } finally {
    try { await service.dispose(); } finally { await rm(folder, { recursive: true, force: true }); }
  }
}, 20_000);

it('lets a prompt proceed before a slow lookup completes and seals all later context queries', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'devpilot-code-context-timeout-'));
  const cwd = path.join(folder, 'checkout');
  const requests: string[] = [];
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  let slow = false;
  const query = async <T extends GraphResult>(scope: ProjectScope, operation: GraphRequest): Promise<T> => {
    requests.push(operation.type);
    if (operation.type !== 'code.semanticStatus') return null as T;
    if (slow) await pending;
    const index: CodeGenerationSummary = {
      generation: 'generation', commit: scope.commitSha, mode: 'committed', fingerprint: '1'.repeat(64),
      complete: true, files: 1, parsed: 1, symbols: 1, edges: 0, unresolved: 0, reused: 0, changes: 0,
      excluded: {}, languages: ['typescript'], indexedAt: Date.now(),
    };
    return index as T;
  };
  const service = new CodeIntelligence(path.join(folder, 'profile', 'intelligence'), query, () => () => {},
    () => {}, () => true, () => false);

  try {
    await mkdir(cwd);
    execFileSync('git', ['init', '-qb', 'main', cwd], { stdio: 'ignore' });
    execFileSync('git', ['-C', cwd, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-qm', 'init'], { stdio: 'ignore' });
    const rt = new SessionRuntime({
      cwd, provider: 'demo', id: 'deadline', title: 'Deadline', titleSource: 'user', model: 'demo', mode: 'default',
      status: 'idle', createdAt: 1, updatedAt: 1, usage: { inputTokens: 0, outputTokens: 0, turns: 0 },
    }, () => {}, () => {});
    await service.configure(rt, { context: true });
    requests.length = 0;
    slow = true;
    expect(await service.beforePrompt(rt, 'Inspect src/file.ts.')).toBeUndefined();
    expect(requests).toEqual(['code.semanticStatus']);
    release();
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(requests).toEqual(['code.semanticStatus']);
  } finally {
    release();
    await service.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});
