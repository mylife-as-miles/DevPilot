import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * CLAUDE.md is loaded whole into every agent's session on this repository, so it is a short index and
 * the notes stand in docs/agents/, read when their area is touched. It had grown to 260 KB before.
 */

const root = path.resolve(__dirname, '..');
const index = readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');
const notes = readdirSync(path.join(root, 'docs', 'agents')).filter((f) => f.endsWith('.md'));
const read = (f: string) => readFileSync(path.join(root, 'docs', 'agents', f), 'utf8');

describe('the notes for agents', () => {
  it('keep CLAUDE.md short', () => {
    expect(Buffer.byteLength(index)).toBeLessThan(12 * 1024);
    // An `@path` is an import: Claude Code would load the file with every session.
    expect(index).not.toMatch(/(^|\s)@[\w./-]+\.md/m);
  });

  it('are all named in CLAUDE.md, and every link leads somewhere', () => {
    const links = [...index.matchAll(/\]\((?!https?:)([^)#]+)\)/g)].map((m) => m[1]);
    expect(links.filter((l) => !existsSync(path.join(root, l)))).toEqual([]);
    expect(notes.filter((f) => !links.includes(`docs/agents/${f}`))).toEqual([]);
  });

  it('are small enough to read one at a time', () => {
    expect(notes.filter((f) => Buffer.byteLength(read(f)) > 40 * 1024)).toEqual([]);
    expect(notes.filter((f) => !/^# .+\n\n\S/.test(read(f)))).toEqual([]);
  });
});
