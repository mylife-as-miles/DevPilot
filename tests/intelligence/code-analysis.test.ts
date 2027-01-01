import { createHash } from 'node:crypto';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { analyzeCodeSources } from '../../server/intelligence/code-analysis';
import type { CodeSourceCollection, SemanticFile } from '../../shared/code-intelligence';

function snapshot(sources: Record<string, string>, configs: Record<string, string> = {}): CodeSourceCollection {
  const files: CodeSourceCollection['files'] = Object.entries(sources).map(([path, text]) => ({
    path, text, bytes: Buffer.byteLength(text), contentId: createHash('sha256').update(text).digest('hex'),
    language: /\.[cm]?tsx?$/i.test(path) ? 'typescript' : 'javascript', layer: 'committed',
  }));
  return {
    files, configs: Object.entries(configs).map(([path, text]) => ({ path, text })),
    manifest: { commit: '1'.repeat(40), mode: 'committed', fingerprint: '2'.repeat(64), complete: true, fileCount: files.length,
      sourceBytes: files.reduce((sum, file) => sum + file.bytes, 0), changeCount: 0, changes: [], excluded: {} },
  };
}

function analyze(sources: Record<string, string>, configs?: Record<string, string>) {
  return Object.fromEntries([...analyzeCodeSources(snapshot(sources, configs))].map(file => [file.path, file]));
}

function symbol(file: SemanticFile, name: string) {
  const result = file.symbols.find(entry => entry.qualifiedName === name);
  expect(result, `${file.path} declares ${name}`).toBeDefined();
  return result!;
}

describe('snapshot semantic analysis', () => {
  it('indexes a deep import chain without recursively expanding the snapshot', () => {
    // Sort entry points before their dependencies to reproduce the worst traversal.
    const file = (i: number) => 'unit-' + String(i).padStart(4, '0');
    const sources: Record<string, string> = {};
    const count = 5000;
    for (let i = 0; i < count; i++) {
      sources[file(i) + '.ts'] = i === count - 1
        ? 'export function quote(): number { return 0 }'
        : `import { quote as next } from './${file(i + 1)}'; export function quote(): number { return next() + 1 }`;
    }
    const files = analyze(sources);
    expect(Object.keys(files)).toHaveLength(count);
    for (const i of [0, 2500, count - 2]) {
      const source = files[file(i) + '.ts'];
      const target = files[file(i + 1) + '.ts'];
      expect(source.imports[0].target).toBe(target.path);
      expect(source.relations).toContainEqual(expect.objectContaining({
        kind: 'calls', from: symbol(source, 'quote').id, to: symbol(target, 'quote').id,
      }));
    }
  }, 45_000);

  it('resolves aliases, workspace exports, reexports, types and symbol relationships from supplied snapshots', () => {
    const result = analyze({
      'app/src/index.ts': [
        'import { round } from "@util/math";',
        'import { Base, type Price } from "@shop/contracts/core";',
        'import { helper } from "./barrel.js";',
        'export type Method = import("@shop/contracts/core").Price;',
        'export class Checkout extends Base implements Price {',
        '  private balance = 10;',
        '  constructor(readonly total: number) { super(); }',
        '  get amount(): number { return this.balance; }',
        '  set amount(value: number) { this.balance = value; }',
        '  charge(value: Price): number { const calculate = round; return this.amount + calculate(helper(value)); }',
        '}',
        'export const instance = new Checkout(5);',
      ].join('\n'),
      'app/src/barrel.ts': 'export { adjust as helper } from "@util/math";',
      'lib/math.ts': 'export const round = (value: number) => Math.round(value);\nexport function adjust(value: {amount: number}) { return value.amount; }',
      'packages/contracts/src/core.ts': 'export class Base {}\nexport interface Price { amount: number }',
    }, {
      'app/tsconfig.json': '{ "extends": "../tsconfig.base.json", "compilerOptions": { "plugins": [{ "name": "bad-plugin" }] } }',
      'tsconfig.base.json': '{"compilerOptions":{"baseUrl":".","paths":{"@util/*":["lib/*"]}}}',
      'packages/contracts/package.json': '{"name":"@shop/contracts","exports":{"./*":{"types":"./src/*.ts","default":"./dist/*.js"}}}',
    });
    const main = result['app/src/index.ts'];
    const contract = result['packages/contracts/src/core.ts'];
    const math = result['lib/math.ts'];
    const checkout = symbol(main, 'Checkout');
    const charge = symbol(main, 'Checkout.charge');
    expect(checkout).toMatchObject({ kind: 'class', line: 5, column: 14, exported: true });
    expect(charge).toMatchObject({ kind: 'method', parent: checkout.id, visibility: 'public', signature: 'charge(value: Price): number' });
    expect(symbol(main, 'Checkout.balance')).toMatchObject({ kind: 'property', visibility: 'private' });
    expect(symbol(main, 'Checkout.constructor')).toMatchObject({ kind: 'constructor', visibility: 'public' });
    expect(symbol(main, 'Checkout.total')).toMatchObject({ kind: 'property', parent: checkout.id });
    expect(main.symbols.filter(item => item.qualifiedName === 'Checkout.amount').map(item => item.kind)).toEqual(['getter', 'setter']);
    expect(main.imports).toEqual(expect.arrayContaining([
      expect.objectContaining({ specifier: '@util/math', kind: 'internal', target: 'lib/math.ts' }),
      expect.objectContaining({ specifier: '@shop/contracts/core', kind: 'workspace', target: 'packages/contracts/src/core.ts', typeOnly: true }),
      expect.objectContaining({ specifier: './barrel.js', kind: 'internal', target: 'app/src/barrel.ts' }),
    ]));
    expect(result['app/src/barrel.ts'].imports).toMatchObject([{ specifier: '@util/math', reexport: true, target: 'lib/math.ts' }]);
    expect(main.relations).toEqual(expect.arrayContaining([
      expect.objectContaining({ from: checkout.id, to: symbol(contract, 'Base').id, kind: 'extends', line: 5 }),
      expect.objectContaining({ from: checkout.id, to: symbol(contract, 'Price').id, kind: 'implements', line: 5 }),
      expect.objectContaining({ from: charge.id, to: symbol(contract, 'Price').id, kind: 'uses_type' }),
      expect.objectContaining({ from: symbol(main, 'Method').id, to: symbol(contract, 'Price').id, kind: 'uses_type' }),
      expect.objectContaining({ from: charge.id, to: symbol(math, 'round').id, kind: 'calls' }),
      expect.objectContaining({ from: charge.id, to: symbol(math, 'adjust').id, kind: 'calls' }),
      expect.objectContaining({ from: charge.id, to: symbol(main, 'Checkout.amount').id, kind: 'references' }),
      expect.objectContaining({ from: symbol(main, 'instance').id, to: symbol(main, 'Checkout.constructor').id, kind: 'constructs' }),
    ]));
  });

  it('indexes JS, JSX components, literal loaders, unresolved calls and test names without saving expression text', () => {
    const result = analyze({
      'src/format.js': [
        'export class Formatter { render() { return "ghp_syntheticcredentialexample99999"; } }',
        '/** @param {Formatter} formatter */',
        'export function format(formatter) { return formatter.render(); }',
      ].join('\n'),
      'src/Card.jsx': 'import { format } from "./format.js";\nexport const Card = () => <p>{format()}</p>;',
      'src/wrapper.jsx': 'import { Card } from "./Card.jsx";\nexport function Wrapper() { return <Card />; }',
      'tests/checkout.spec.cjs': [
        'const { format } = require("../src/format.js");',
        'exports.checkout = function checkout(name) {',
        '  unknownCall();',
        '  require(name + "private");',
        '  return format();',
        '};',
        'exports.later = () => import("../src/Card.jsx");',
        'function shadow(require) { require("./pretend.js"); }',
      ].join('\n'),
    });
    const file = result['tests/checkout.spec.cjs'];
    const card = result['src/Card.jsx'];
    const wrapper = result['src/wrapper.jsx'];
    expect(file.test).toBe(true);
    expect(card.test).toBe(false);
    expect(symbol(card, 'Card')).toMatchObject({ kind: 'component', exported: true });
    expect(symbol(file, 'checkout')).toMatchObject({ kind: 'function', exported: true });
    expect(file.imports).toEqual(expect.arrayContaining([
      expect.objectContaining({ specifier: '../src/format.js', target: 'src/format.js', kind: 'internal' }),
      expect.objectContaining({ specifier: '[dynamic]', kind: 'dynamic' }),
      expect.objectContaining({ specifier: '../src/Card.jsx', target: 'src/Card.jsx', kind: 'internal' }),
    ]));
    expect(file.imports.some(entry => entry.specifier === './pretend.js')).toBe(false);
    expect(file.unresolvedCalls).toEqual(expect.arrayContaining([expect.objectContaining({ line: 3 })]));
    expect(file.relations).toEqual(expect.arrayContaining([expect.objectContaining({
      from: symbol(file, 'checkout').id, to: symbol(result['src/format.js'], 'format').id, kind: 'calls',
    })]));
    expect(result['src/format.js'].relations).toEqual(expect.arrayContaining([expect.objectContaining({
      from: symbol(result['src/format.js'], 'format').id, to: symbol(result['src/format.js'], 'Formatter.render').id, kind: 'calls',
    })]));
    expect(wrapper.relations).toEqual(expect.arrayContaining([expect.objectContaining({
      from: symbol(wrapper, 'Wrapper').id, to: symbol(card, 'Card').id, kind: 'calls',
    })]));
    const metadata = JSON.stringify(result);
    expect(metadata).not.toContain('ghp_syntheticcredentialexample99999');
    expect(metadata).not.toContain('name +');
    expect(metadata).not.toContain('unknownCall');
  });

  it('keeps overload identities and unchanged revisions stable across line edits and source order', () => {
    const one = 'export function lookup(key: string): string;\nexport function lookup(key: number): number;\nexport function lookup(key: string | number) { return key; }';
    const two = one.replace('return key;', 'return String(key);');
    const old = analyze({ 'b.ts': 'export const other = 2;', 'a.ts': one });
    const moved = analyze({ 'a.ts': `// moved\n${one}`, 'b.ts': 'export const other = 2;' });
    const changed = analyze({ 'a.ts': two });
    const originalSymbol = symbol(old['a.ts'], 'lookup');
    expect(old['a.ts'].symbols.filter(item => item.name === 'lookup')).toHaveLength(1);
    expect(symbol(moved['a.ts'], 'lookup')).toMatchObject({ id: originalSymbol.id, revision: originalSymbol.revision, line: originalSymbol.line + 1 });
    expect(symbol(changed['a.ts'], 'lookup').id).toBe(originalSymbol.id);
    expect(symbol(changed['a.ts'], 'lookup').revision).not.toBe(originalSymbol.revision);
  });

  it('uses the supplied workspace import and require targets when compiled declarations are absent', () => {
    const result = analyze({
      'src/modern.mts': 'import { quote } from "@demo/checkout";\nexport const useQuote = () => quote();',
      'src/legacy.cjs': 'const { quote } = require("@demo/checkout");\nexports.useQuote = () => quote();',
      'packages/checkout/src/modern.mts': 'export function quote() { return 1; }',
      'packages/checkout/src/legacy.cjs': 'exports.quote = function quote() { return 2; };',
    }, {
      'packages/checkout/package.json': JSON.stringify({ name: '@demo/checkout', exports: { '.': {
        types: './dist/absent.d.ts', import: './src/modern.mts', require: './src/legacy.cjs',
      } } }),
    });
    expect(result['src/modern.mts'].imports).toMatchObject([{ kind: 'workspace', target: 'packages/checkout/src/modern.mts' }]);
    expect(result['src/legacy.cjs'].imports).toMatchObject([{ kind: 'workspace', target: 'packages/checkout/src/legacy.cjs' }]);
    for (const filename of ['modern.mts', 'legacy.cjs']) {
      const caller = result[`src/${filename}`];
      const callee = result[`packages/checkout/src/${filename}`];
      expect(caller.relations).toEqual(expect.arrayContaining([expect.objectContaining({
        from: symbol(caller, 'useQuote').id, to: symbol(callee, 'quote').id, kind: 'calls',
      })]));
    }
  });

  it('bounds metadata and ignores absolute compiler paths and out-of-snapshot references', () => {
    const source = ['/// <reference path="/etc/passwd" />', 'import { get } from "@aliases/private";',
      'export const a = () => get();', ...Array.from({ length: 220 }, (_, i) => `export const item${i} = ${i};`)].join('\n');
    const forbid = () => { throw new Error('Unexpected TypeScript filesystem access'); };
    const probes = [vi.spyOn(ts.sys, 'readFile').mockImplementation(forbid), vi.spyOn(ts.sys, 'fileExists').mockImplementation(forbid),
      vi.spyOn(ts.sys, 'readDirectory').mockImplementation(forbid)];
    try {
      const result = analyze({ 'src/main.ts': source }, {
        'tsconfig.json': '{"extends":"/etc/devpilot-tsconfig.json","compilerOptions":{"baseUrl":".","paths":{"@aliases/*":["../../etc/*"]}}}',
      });
      const file = result['src/main.ts'];
      expect(file.symbols).toHaveLength(192);
      expect(file.limited).toBe(true);
      expect(file.diagnostics).toBeGreaterThan(0);
      expect(file.imports[0]).toMatchObject({ kind: 'unresolved' });
      expect(file.imports[0]).not.toHaveProperty('target');
      expect(JSON.stringify(file)).not.toContain('/etc/');
      expect(file.relations).toEqual([]);
      for (const probe of probes) expect(probe).not.toHaveBeenCalled();
    } finally { for (const probe of probes) probe.mockRestore(); }
  });
});
