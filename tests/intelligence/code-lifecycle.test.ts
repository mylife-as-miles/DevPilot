import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { SessionRuntime } from '../../server/core/runtime';
import { CodeIntelligence } from '../../server/intelligence/code-service';
import { streamCodebase } from '../../server/intelligence/code-worker';
import type { GraphRequest, GraphResult } from '../../server/intelligence/graph';
import type { ProjectScope } from '../../server/intelligence/scope';

vi.mock('../../server/intelligence/code-worker');

function barrier() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}

it('revokes an in-flight stage after cancellation before allowing it to publish', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'devpilot-code-cancel-'));
  const cwd = path.join(folder, 'checkout');
  const staged = barrier();
  const releaseStage = barrier();
  const stopped = barrier();
  const requests: string[] = [];
  const query = async <T extends GraphResult>(_scope: ProjectScope, operation: GraphRequest): Promise<T> => {
    requests.push(operation.type);
    if (operation.type === 'code.stage') {
      staged.release();
      await releaseStage.promise;
      requests.push('stage finished');
      return {} as T;
    }
    if (operation.type === 'code.collect') return { more: false } as T;
    return null as T;
  };
  const service = new CodeIntelligence(path.join(folder, 'profile', 'intelligence'), query, () => () => {},
    () => {}, () => true, () => false);
  vi.mocked(streamCodebase).mockImplementation(async (_root, commit, options, hooks, signal) => {
    const manifest = {
      commit, mode: options.mode, fingerprint: '1'.repeat(64), complete: true, fileCount: 0,
      sourceBytes: 0, changeCount: 0, changes: [], excluded: {},
    };
    const delivered = hooks.manifest(manifest).then(() => manifest);
    const cancelled = new Promise<never>((_resolve, reject) => signal!.addEventListener('abort', () => {
      stopped.release();
      reject(new Error('Codebase indexing was cancelled.'));
    }, { once: true }));
    return Promise.race([delivered, cancelled]);
  });
  try {
    await mkdir(cwd);
    execFileSync('git', ['init', '-qb', 'main', cwd], { stdio: 'ignore' });
    execFileSync('git', ['-C', cwd, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-qm', 'init'], { stdio: 'ignore' });
    const rt = new SessionRuntime({
      cwd, provider: 'demo', id: 'cancel', title: 'Cancel', titleSource: 'user', model: 'demo', mode: 'default',
      status: 'idle', createdAt: 1, updatedAt: 1, usage: { inputTokens: 0, outputTokens: 0, turns: 0 },
    }, () => {}, () => {});
    const build = service.build(rt, 'effective');
    await staged.promise;
    expect(await service.status(rt, 'effective')).toMatchObject({ state: 'not-indexed', progress: { stage: 'discovering' } });
    const cancel = service.cancel(rt);
    await stopped.promise;
    expect(requests).not.toContain('code.abort');
    releaseStage.release();

    expect(await cancel).toMatchObject({ state: 'not-indexed' });
    expect(await build).toMatchObject({ state: 'not-indexed' });
    expect(requests.indexOf('code.abort')).toBeGreaterThan(requests.indexOf('stage finished'));
    expect(requests).not.toContain('code.publish');
  } finally {
    releaseStage.release();
    vi.mocked(streamCodebase).mockReset();
    await service.dispose();
    await rm(folder, { recursive: true, force: true });
  }
}, 15_000);
