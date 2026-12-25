import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** Every stylesheet of the window. */
const sheets = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sheets(path.join(dir, e.name)) : e.name.endsWith('.css') ? [path.join(dir, e.name)] : []));

describe("an icon's parts belong to the icon", () => {
  // The triage deck was `.tri` (fixed, half its width to the left) and so is the play icon's triangle:
  // every play icon stood beside its place.
  it('no stylesheet moves or hides a part of an icon by its bare name', () => {
    const parts = new Set([...readFileSync('src/icons/animated/parts.tsx', 'utf8').matchAll(/\bc="([\w -]+)"/g)].flatMap((m) => m[1].split(' ')).filter(Boolean));
    expect(parts.has('tri')).toBe(true);
    const bare: string[] = [];
    for (const file of sheets('src')) {
      if (file.includes(path.join('icons', 'animated'))) continue;
      const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const m of css.matchAll(/(?:^|[{};])\s*([^{};@()]+)\{([^{}]*)\}/g)) {
        if (!/(?:^|[;\s])(?:translate|scale|rotate|transform|opacity|visibility|animation)\s*:/.test(m[2])) continue;
        for (const sel of m[1].split(',')) if (/^\.[\w-]+$/.test(sel.trim()) && parts.has(sel.trim().slice(1))) bare.push(`${file}: ${sel.trim()}`);
      }
    }
    expect(bare).toEqual([]);
  });
});
