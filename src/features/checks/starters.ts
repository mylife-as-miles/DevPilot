import type { BanCheck } from '@shared/project-checks';

/**
 * Checks ready to add with one click (Settings › Checks), for things agents write again and again.
 * Never added by themselves. Each pattern reads one line at a time and is proven against its own
 * examples and a few near misses in `tests/checks-ui-starters.test.ts`.
 */

const SCRIPTS = '*.{ts,tsx,js,jsx,mts,cts,mjs,cjs}';
const TESTS = ['*.{test,spec}.*', '**/__tests__/**', '**/tests/**', '**/test/**', '**/e2e/**'];

export interface Starter {
  /** Its name in the list. */
  name: string;
  check: BanCheck;
}

export const STARTERS: Starter[] = [
  {
    name: 'Focus from a timer',
    check: {
      id: 'no-focus-timeout',
      kind: 'ban',
      say: 'Do not focus an element from a timer. Focus it when it mounts, or fix why it cannot take the focus yet.',
      pattern: '\\bsetTimeout\\s*\\(.*\\.focus\\s*\\(',
      files: [SCRIPTS, '*.{vue,svelte}'],
      except: TESTS,
      bad: 'setTimeout(() => inputRef.current?.focus(), 0);',
      good: 'inputRef.current?.focus();',
    },
  },
  {
    name: 'useEffect in components',
    check: {
      id: 'no-use-effect',
      kind: 'ban',
      say: 'Do not use useEffect here. Work it out while rendering, or do it in the event that causes it.',
      pattern: '\\buse(Layout)?Effect\\s*[(<]',
      files: ['*.{tsx,jsx}'],
      except: TESTS,
      bad: 'useEffect(() => setTotal(price * count), [price, count]);',
      good: 'const total = price * count;',
    },
  },
  {
    name: 'Comments that excuse a workaround',
    check: {
      id: 'no-workaround-comments',
      kind: 'ban',
      say: 'Do not leave a workaround with a comment that excuses it. Fix the cause, or say why you cannot.',
      pattern: '((^|[\\s{])(//|/\\*|<!--|#\\s|--\\s)|^\\s*\\*\\s).*\\b(work-?around|hack|hacky|for now|temporary fix|quick fix)\\b',
      ignoreCase: true,
      files: ['*.{ts,tsx,js,jsx,mts,cts,mjs,cjs,vue,svelte,css,scss,py,rb,go,rs,java,kt,swift,cs,php,sql,sh}'],
      bad: '// Workaround: the list is not ready yet, so wait a bit',
      good: '// The list loads first, so its height is known here',
    },
  },
  {
    name: 'Skipped or focused tests',
    check: {
      id: 'no-skipped-tests',
      kind: 'ban',
      say: 'Do not skip a test or run one alone. Make it pass, or remove it and say why.',
      pattern: '\\b(describe|it|test|suite|bench)(\\.\\w+)*\\.(only|skip)\\b|^\\s*(xit|xdescribe|xtest|fit|fdescribe)\\s*\\(\\s*["\'`]',
      files: ['*.{test,spec}.{ts,tsx,js,jsx,mts,cts,mjs,cjs}', '**/__tests__/**', '**/tests/**', '**/test/**', '**/e2e/**'],
      bad: "it.skip('saves the draft', async () => {",
      good: "it('saves the draft', async () => {",
    },
  },
  {
    name: 'Ignored type and lint errors',
    check: {
      id: 'no-ignored-errors',
      kind: 'ban',
      say: 'Do not switch off a type or lint error. Fix what it says.',
      pattern: '@ts-(ignore|nocheck)\\b|\\b(eslint|oxlint)-disable\\b|\\bbiome-ignore\\b',
      files: [SCRIPTS, '*.{vue,svelte}'],
      bad: '// @ts-ignore',
      good: '// @ts-expect-error the wrong type is the point of this test',
    },
  },
  {
    name: 'Leftover console.log and debugger',
    check: {
      id: 'no-leftover-logs',
      kind: 'ban',
      say: 'Remove console.log and debugger before you finish. Use the logger of the project where a log belongs.',
      pattern: '^(?!\\s*(//|\\*)).*\\bconsole\\.(log|debug)\\s*\\(|(^\\s*|[;{]\\s*)debugger\\s*(;|$)',
      files: [SCRIPTS, '*.{vue,svelte}'],
      except: [...TESTS, '**/scripts/**', '**/bin/**', '*.config.*'],
      bad: "console.log('saved', draft);",
      good: "console.error('Could not save the draft', err);",
    },
  },
];
