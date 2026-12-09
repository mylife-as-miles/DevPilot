import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { CODE_BATCH_BYTES, CODE_BATCH_FILES, type CodeBuildOptions, type SemanticFile } from '../../shared/code-intelligence';
import { streamCodebase } from '../../server/intelligence/code-worker';

const options: CodeBuildOptions = { mode: 'committed', include: [], exclude: [], untracked: false };

async function fixture(run: (root: string, commit: string) => Promise<void>) {
  const root = await mkdtemp(path.join(tmpdir(), 'devpilot-code-stream-'));
  const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  try {
    git('init', '-b', 'main');
    git('config', 'user.name', 'Code stream tests');
    git('config', 'user.email', 'testing@example.invalid');
    await mkdir(path.join(root, 'src'));
    for (let index = 0; index < 137; index++) {
      await writeFile(path.join(root, 'src', `module-${index}.ts`),
        `export function module${index}() { return 'implementation detail stays local'; }\n`);
    }
    git('add', '.');
    git('commit', '-m', 'Add source fixtures');
    await run(root, git('rev-parse', 'HEAD'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

it('acknowledges bounded pages and sends structural facts without source text', async () => {
  await fixture(async (root, commit) => {
    const batches: SemanticFile[][] = [];
    const manifest = await streamCodebase(root, commit, options, {
      async manifest(value) {
        expect(value).toMatchObject({ commit, mode: 'committed', complete: true, fileCount: 137 });
        expect(batches).toHaveLength(0);
      },
      async batch(files) {
        expect(files.length).toBeLessThanOrEqual(CODE_BATCH_FILES);
        expect(Buffer.byteLength(JSON.stringify({ type: 'batch', files }))).toBeLessThanOrEqual(CODE_BATCH_BYTES);
        expect(JSON.stringify(files)).not.toContain('implementation detail stays local');
        batches.push(files);
        await setTimeout(2);
      },
    });
    expect(batches.length).toBeGreaterThan(1);
    expect(new Set(batches.flat().map(file => file.path)).size).toBe(manifest.fileCount);
    expect(batches.flat().find(file => file.path === 'src/module-0.ts')?.symbols).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'module0', line: 1, kind: 'function' }),
    ]));
    let replayedPages = 0;
    expect(await streamCodebase(root, commit, options, {
      async manifest(value) { return value.fingerprint !== manifest.fingerprint; },
      async batch() { replayedPages++; },
    })).toMatchObject({ fingerprint: manifest.fingerprint });
    expect(replayedPages).toBe(0);
  });
}, 35_000);

it('cancels an in-flight worker before another page reaches persistence', async () => {
  await fixture(async (root, commit) => {
    const stop = new AbortController();
    let batches = 0;
    await expect(streamCodebase(root, commit, options, {
      async manifest() {},
      async batch() {
        batches++;
        stop.abort();
      },
    }, stop.signal)).rejects.toThrow(/cancelled/i);
    expect(batches).toBe(1);
    await expect(streamCodebase(root, commit, options, {
      async manifest() { return false; },
      async batch() { throw new Error('An unchanged fixture should skip analysis.'); },
    })).resolves.toMatchObject({ fileCount: 137 });
  });
}, 30_000);
