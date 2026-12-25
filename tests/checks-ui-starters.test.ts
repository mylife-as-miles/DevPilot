import { describe, expect, it } from 'vitest';
import { banFinds, filesOf, readCheck } from '../shared/project-checks';
import { STARTERS } from '../src/features/checks/starters';

/** The ready checks of Settings › Checks: each must find what it is for and leave its near misses alone. */

const of = (id: string) => STARTERS.find((s) => s.check.id === id)!.check;
const LINES: Record<string, { finds: string[]; lets: string[]; looks: string[]; skips: string[] }> = {
  'no-focus-timeout': {
    finds: ['setTimeout(() => ref.current?.focus(), 0);', 'window.setTimeout(function () { el.focus({ preventScroll: true }) }, 50)', 'const t = setTimeout(() => { if (open) input.focus() }, 100);'],
    lets: ['ref.current?.focus();', 'setTimeout(() => setOpen(false), 200);', 'setTimeout(save, 100); // focuses later', 'el.addEventListener("focus", onFocus);'],
    looks: ['src/Dialog.tsx', 'app/lib/focus.js', 'src/Field.vue'],
    skips: ['src/Dialog.test.tsx', 'tests/dialog.ts', 'packages/ui/__tests__/a.ts', 'docs/focus.md'],
  },
  'no-use-effect': {
    finds: ['useEffect(() => {', '  React.useEffect(() => load(id), [id]);', 'useLayoutEffect(() => measure());'],
    lets: ["import { useEffect, useState } from 'react';", 'useEffectEvent(() => log());', 'const effect = useMemo(() => a + b, [a, b]);', 'useOnMount(() => load());'],
    looks: ['src/App.tsx', 'components/List.jsx'],
    skips: ['src/hooks/useSize.ts', 'src/App.test.tsx', 'e2e/app.tsx'],
  },
  'no-workaround-comments': {
    finds: ['// Workaround for the menu closing early', '  /* hack: measure twice */', ' * A temporary fix until the API answers.', 'const a = 1; // good enough for now', '# quick fix, remove later', '{/* work-around for the scroll jump */}', '<!-- hacky, sorry -->', '-- workaround: the index is missing'],
    lets: ['// The list loads first, so its height is known here', "const url = 'https://hack.example.com';", '// Shown at the hackathon', 'const workaround = true;', '#hack { color: red; }', 'const area = width * hack;', '// He is known for nowhere'],
    looks: ['src/a.ts', 'styles/main.css', 'server/app.py', 'db/seed.sql'],
    skips: ['README.md', 'package.json'],
  },
  'no-skipped-tests': {
    finds: ["it.only('saves', () => {", "describe.skip('drafts', () => {", "test.only.each([1, 2])('adds %i', (n) => {", "test.describe.skip('checkout', () => {", "  xit('loads', async () => {", "fdescribe('list', () => {"],
    lets: ["it('skips empty rows', () => {", 'await limit.only(() => run());', 'list.skip(2);', 'model.fit(data);', '  fit(box, stage);', "it('only one', () => {"],
    looks: ['src/a.test.ts', 'tests/list.spec.tsx', 'e2e/login.ts'],
    skips: ['src/a.ts', 'src/iterator.js'],
  },
  'no-ignored-errors': {
    finds: ['// @ts-ignore', '  // @ts-nocheck', '/* eslint-disable */', '// eslint-disable-next-line no-console', '// biome-ignore lint: why not', '// oxlint-disable-line'],
    lets: ['// @ts-expect-error the wrong type is the point here', "import eslint from 'eslint';", 'const ignore = true;', '/* eslint-enable */'],
    looks: ['src/a.ts', 'vite.config.mjs', 'src/a.test.ts'],
    skips: ['docs/lint.md', '.eslintrc.json'],
  },
  'no-leftover-logs': {
    finds: ["console.log('here');", '  if (x) console.debug(x)', '  debugger;', 'debugger', 'if (a) { debugger; }'],
    lets: ["console.error('Could not save', err);", "// console.log('off')", 'myconsole.log(1);', '  // attach the debugger here', 'const debuggerPort = 9229;', 'logger.log("saved");', '* console.log(value) prints it'],
    looks: ['src/a.ts', 'src/List.svelte'],
    skips: ['src/a.test.ts', 'scripts/build.mjs', 'packages/cli/bin/run.js', 'vite.config.ts', 'README.md'],
  },
};

describe('ready checks', () => {
  it('covers every one of them here, each with an id of its own', () => {
    expect(STARTERS.map((s) => s.check.id).sort()).toEqual(Object.keys(LINES).sort());
  });

  it.each(STARTERS)('$name holds as the project file reads it', ({ check }) => {
    const read = readCheck(JSON.parse(JSON.stringify(check)));
    expect(read).toEqual({ check });
    expect(banFinds(check, check.bad)).toBe(true);
    expect(check.good && banFinds(check, check.good)).toBe(false);
  });

  it.each(Object.keys(LINES))('%s finds what it is for and nothing beside it', (id) => {
    const check = of(id);
    const { finds, lets, looks, skips } = LINES[id];
    expect(finds.filter((l) => !banFinds(check, l))).toEqual([]);
    expect(lets.filter((l) => banFinds(check, l))).toEqual([]);
    const at = filesOf(check);
    expect(looks.filter((p) => !at(p))).toEqual([]);
    expect(skips.filter((p) => at(p))).toEqual([]);
  });

  it('answers quickly on a long line made to be slow', () => {
    const lines = ['// '.repeat(660), 'setTimeout('.repeat(180), 'x '.repeat(1000), ' '.repeat(2000), 'it.a'.repeat(500), '{ debugger '.repeat(180)];
    const from = performance.now();
    for (const { check } of STARTERS) for (const l of lines) banFinds(check, l);
    expect(performance.now() - from).toBeLessThan(1000);
  });
});
