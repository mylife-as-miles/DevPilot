import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { DatabaseOwners } from '../../server/intelligence/database';
import { graphScope } from '../../server/intelligence/graph';
import { projectScope } from '../../server/intelligence/scope';
import { scanCodeFreshness, scanCodeHistory } from '../../server/intelligence/code-worker';

it('reads bounded local history and compares evidence by blob across a reset', async () => {
  const temp = await mkdtemp(path.join(tmpdir(), 'devpilot-code-history-'));
  const root = path.join(temp, 'repo');
  const shallow = path.join(temp, 'shallow');
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  const commit = (message: string) => git(root, '-c', 'user.name=History fixture', '-c', 'user.email=fixture@example.invalid',
    'commit', '-qm', message);
  try {
    await mkdir(root);
    git(root, 'init', '-b', 'main');
    await writeFile(path.join(root, 'before.ts'), 'export const quote = 1;\n');
    await writeFile(path.join(root, 'stable.ts'), 'export const currency = "USD";\n');
    git(root, 'add', '.');
    commit('Initial fixture');
    const initial = git(root, 'rev-parse', 'HEAD');
    git(root, 'mv', 'before.ts', 'after.ts');
    commit('Move fixture');
    const renamed = git(root, 'rev-parse', 'HEAD');
    await writeFile(path.join(root, 'after.ts'), 'export const quote = 2;\n');
    git(root, 'add', 'after.ts');
    commit('Controlled fixture content');
    const tip = git(root, 'rev-parse', 'HEAD');
    const history = await scanCodeHistory(root, tip, 'after.ts', 10);
    expect(history).toMatchObject({ head: tip, shallow: false, items: [
      { commit: tip, parents: [renamed], change: 'modified', path: 'after.ts' },
      { commit: renamed, parents: [initial], change: 'renamed', previousPath: 'before.ts', path: 'after.ts' },
      { commit: initial, parents: [], change: 'added', path: 'before.ts' },
    ] });
    expect(JSON.stringify(history)).not.toContain('Controlled fixture content');
    expect(JSON.stringify(history)).not.toContain('fixture@example.invalid');
    const local = graphScope((await projectScope({ cwd: root }))!);
    const data = path.join(temp, 'profile', 'intelligence');
    const first = new DatabaseOwners(data);
    try {
      await first.execute(local, { type: 'code.historySave', path: 'after.ts', window: history });
      await first.execute(local, { type: 'clear' });
    } finally { await first.dispose(); }
    const reopened = new DatabaseOwners(data);
    try {
      expect(await reopened.execute(local, { type: 'code.historyRead', path: 'after.ts', limit: 10 })).toEqual(history);
      await reopened.execute(local, { type: 'code.clear' });
      expect(await reopened.execute(local, { type: 'code.historyRead', path: 'after.ts', limit: 10 })).toBeNull();
    } finally { await reopened.dispose(); }
    expect(await scanCodeFreshness(root, tip, renamed, ['after.ts', 'stable.ts'])).toMatchObject({ files: [
      { path: 'after.ts', state: 'changed' }, { path: 'stable.ts', state: 'unchanged' },
    ] });
    expect(await scanCodeFreshness(root, initial, tip, ['after.ts'])).toMatchObject({
      files: [{ path: 'after.ts', state: 'removed' }],
    });
    git(root, 'clone', '--depth=1', pathToFileURL(root).href, shallow);
    expect(await scanCodeHistory(shallow, tip, 'after.ts', 10)).toMatchObject({
      shallow: true, items: [{ commit: tip }],
    });
    expect(await scanCodeFreshness(shallow, tip, initial, ['stable.ts'])).toMatchObject({
      files: [{ path: 'stable.ts', state: 'unknown' }],
    });
    await expect(scanCodeHistory(root, tip, '../before.ts')).rejects.toThrow();
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}, 35_000);
