import path from 'node:path';
import ts from 'typescript';
import type { CodeImport, CodeSourceCollection } from '../../shared/code-intelligence';
import { relativeFile } from './scope';

const ROOT = '/devpilot-snapshot';
const posix = path.posix;
const CONFIG = /(?:^|\/)(?:(?:ts|js)config(?:\.[^/]+)?\.json|package\.json)$/i;
const PACKAGE = /^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/;
const MAX_CONFIG = 512 * 1024;

const OPTIONS: ts.CompilerOptions = {
  allowJs: true, allowImportingTsExtensions: true, esModuleInterop: true,
  jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler, noLib: true, noEmit: true, types: [],
  skipLibCheck: true,
};

type Config = Record<string, unknown>;
type Resolution = Pick<CodeImport, 'target' | 'kind'>;
type Workspace = { directory: string; config: Config };

function record(value: unknown): Config | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const prototype = Object.getPrototypeOf(value);
  if (prototype === Object.prototype || prototype === null) return value as Config;
}

function within(directory: string, file: string) {
  return file === directory || file.startsWith(directory + '/');
}

function virtual(file: string) {
  return relativeFile(file) === file ? `${ROOT}/${file}` : undefined;
}

function configSource(name: string, text: string) {
  if (Buffer.byteLength(text) > MAX_CONFIG) return;
  const parsed = ts.parseConfigFileTextToJson(name, text);
  if (!parsed.error) return record(parsed.config);
}

function* exportedTargets(value: unknown, mode: ts.ResolutionMode, budget = { remaining: 64 }, depth = 0): Generator<string> {
  if (depth > 8 || --budget.remaining < 0) return;
  if (typeof value === 'string') { yield value; return; }
  if (Array.isArray(value)) {
    for (const alternative of value.slice(0, 16)) yield* exportedTargets(alternative, mode, budget, depth + 1);
    return;
  }
  const config = record(value);
  if (!config) return;
  for (const condition of ['types', mode === ts.ModuleKind.CommonJS ? 'require' : 'import', 'node', 'default']) {
    if (Object.hasOwn(config, condition)) yield* exportedTargets(config[condition], mode, budget, depth + 1);
  }
}

function packageTargets(config: Config, subpath: string, mode: ts.ResolutionMode): string[] {
  if (config.exports === undefined) {
    if (subpath !== '.') return [subpath];
    return [config.types, config.typings, config.module, config.main, './src/index', './index']
      .filter((value): value is string => typeof value === 'string');
  }
  const exports = record(config.exports);
  const localTargets = (value: unknown) => [...exportedTargets(value, mode)].filter(target => target.startsWith('./'));
  if (exports && Object.hasOwn(exports, subpath)) return localTargets(exports[subpath]);
  if (exports) {
    const patterns = Object.keys(exports).filter(key => key.startsWith('./') && key.split('*').length === 2)
      .sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
    for (const pattern of patterns) {
      const [prefix, suffix] = pattern.split('*');
      if (!subpath.startsWith(prefix) || !subpath.endsWith(suffix) || subpath.length < prefix.length + suffix.length) continue;
      const middle = subpath.slice(prefix.length, subpath.length - suffix.length);
      return localTargets(exports[pattern]).map(target => target.replaceAll('*', () => middle));
    }
  }
  return subpath === '.' ? localTargets(config.exports) : [];
}

function aliasMatches(pattern: string, value: string) {
  const parts = pattern.split('*');
  return parts.length === 1 ? pattern === value : parts.length === 2 && value.startsWith(parts[0]) &&
    value.endsWith(parts[1]) && value.length >= parts[0].length + parts[1].length;
}

function modeFor(source: ts.SourceFile, literal?: ts.Node): ts.ResolutionMode {
  if (!literal || !ts.isStringLiteralLike(literal)) return;
  const parent = literal.parent;
  if (ts.isExternalModuleReference(parent) || ts.isCallExpression(parent) &&
      ts.isIdentifier(parent.expression) && parent.expression.text === 'require') return ts.ModuleKind.CommonJS;
  return ts.getModeForUsageLocation(source, literal, OPTIONS);
}

export function codeProgram(collection: CodeSourceCollection) {
  const sources = new Map<string, string>();
  for (const file of collection.files) {
    const name = virtual(file.path);
    if (name) sources.set(name, file.text);
  }
  const configs = new Map<string, { config: Config; text: string }>();
  const workspaces = new Map<string, Workspace | null>();
  for (const file of collection.configs) {
    const name = virtual(file.path);
    if (!name || !CONFIG.test(name)) continue;
    const config = configSource(name, file.text);
    if (!config) continue;
    configs.set(name, { config, text: file.text });
    if (!name.endsWith('/package.json') || typeof config.name !== 'string' || !PACKAGE.test(config.name)) continue;
    workspaces.set(config.name, workspaces.has(config.name) ? null : { config, directory: posix.dirname(name) });
  }

  const directories = new Set<string>();
  for (const file of [...sources.keys(), ...configs.keys()]) {
    let dir = posix.dirname(file);
    while (within(ROOT, dir) && !directories.has(dir)) {
      directories.add(dir);
      dir = posix.dirname(dir);
    }
  }
  const fileExists = (name: string) => sources.has(name) || configs.has(name);
  const readFile = (name: string) => sources.get(name) ?? configs.get(name)?.text;
  const lookup = { fileExists, readFile, directoryExists: (name: string) => directories.has(name), getCurrentDirectory: () => ROOT };

  const configOptions = new Map<string, ts.CompilerOptions>();
  function optionsFor(name: string, seen = new Set<string>()): ts.CompilerOptions {
    const prior = configOptions.get(name);
    if (prior) return prior;
    if (seen.size >= 12 || seen.has(name)) return OPTIONS;
    const config = configs.get(name)?.config;
    if (!config) return OPTIONS;
    seen.add(name);
    const dir = posix.dirname(name);
    let options = OPTIONS;
    const extended = Array.isArray(config.extends) ? config.extends.slice(0, 12) : [config.extends];
    for (const value of extended) {
      if (typeof value !== 'string' || !/^\.\.?\//.test(value)) continue;
      const candidate = posix.resolve(dir, value);
      const file = [candidate, `${candidate}.json`, `${candidate}/tsconfig.json`].find(entry => configs.has(entry));
      if (file) options = { ...options, ...optionsFor(file, new Set(seen)) };
    }
    const raw = record(config.compilerOptions);
    const local: ts.CompilerOptions = { ...options };
    if (typeof raw?.baseUrl === 'string') {
      const candidate = posix.resolve(dir, raw.baseUrl);
      if (within(ROOT, candidate)) local.baseUrl = candidate;
    }
    const mappings = record(raw?.paths);
    if (mappings) {
      const paths = Object.entries(mappings).slice(0, 256).flatMap(([alias, values]) => {
        if (!Array.isArray(values) || alias.length > 240) return [];
        const targets = values.slice(0, 16).filter((value): value is string => typeof value === 'string' && value.length <= 300)
          .map(value => posix.resolve(local.baseUrl ?? dir, value)).filter(value => within(ROOT, value));
        return [[alias, targets] as const];
      });
      local.paths = Object.fromEntries(paths);
      local.baseUrl ??= dir;
    }
    configOptions.set(name, local);
    return local;
  }

  const nearest = new Map<string, ts.CompilerOptions>();
  function lookupOptions(file: string) {
    const start = posix.dirname(file);
    if (nearest.has(start)) return nearest.get(start)!;
    for (let dir = start; within(ROOT, dir); dir = posix.dirname(dir)) {
      const name = [`${dir}/tsconfig.json`, `${dir}/jsconfig.json`].find(config => configs.has(config));
      if (!name) continue;
      const options = optionsFor(name);
      nearest.set(start, options);
      return options;
    }
    nearest.set(start, OPTIONS);
    return OPTIONS;
  }

  const resolved = new Map<string, { module?: ts.ResolvedModuleFull; value: Resolution }>();
  function resolve(specifier: string, containingFile: string, mode: ts.ResolutionMode) {
    const key = `${containingFile}\0${mode ?? ''}\0${specifier}`;
    const prior = resolved.get(key);
    if (prior) return prior;
    if (!specifier || specifier.length > 300 || /[\\\x00-\x20\x7f]/.test(specifier)) return { value: { kind: 'unresolved' } as Resolution };
    const options = lookupOptions(containingFile);
    const local = ts.resolveModuleName(specifier, containingFile, options, lookup, undefined, undefined, mode).resolvedModule;
    let module = local && sources.has(local.resolvedFileName) ? local : undefined;
    let kind: Resolution['kind'] = specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('#') ||
      Object.keys(options.paths ?? {}).some(pattern => aliasMatches(pattern, specifier)) ? 'unresolved' : 'external';
    if (module) kind = 'internal';
    else {
      const parts = specifier.split('/');
      const base = parts.splice(0, specifier.startsWith('@') ? 2 : 1).join('/');
      const workspace = workspaces.get(base);
      if (workspace) {
        kind = 'unresolved';
        const subpath = parts.length ? './' + parts.join('/') : '.';
        for (const entry of packageTargets(workspace.config, subpath, mode)) {
          const candidate = posix.resolve(workspace.directory, entry);
          if (!within(workspace.directory, candidate)) continue;
          const relative = './' + posix.relative(workspace.directory, candidate);
          const found = ts.resolveModuleName(relative, `${workspace.directory}/package.json`, OPTIONS, lookup).resolvedModule;
          if (!found || !sources.has(found.resolvedFileName) || !within(workspace.directory, found.resolvedFileName)) continue;
          module = found;
          kind = 'workspace';
          break;
        }
      }
    }
    const value: Resolution = module ? { kind, target: module.resolvedFileName.slice(ROOT.length + 1) } : { kind };
    const result = { module, value };
    resolved.set(key, result);
    return result;
  }

  // A CompilerHost with no ts.sys fallbacks. The snapshot is the resolver's entire filesystem.
  const host: ts.CompilerHost = {
    ...lookup,
    // Keep JavaScript JSDoc types. TypeScript's prose and links are unused by the semantic index.
    jsDocParsingMode: ts.JSDocParsingMode.ParseForTypeInfo,
    getSourceFile(name, languageVersion) {
      const text = sources.get(name);
      return text === undefined ? undefined : ts.createSourceFile(name, text, languageVersion);
    },
    getDefaultLibFileName: () => '/devpilot-empty.lib.d.ts',
    getCanonicalFileName: name => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    getDirectories: () => [],
    writeFile: () => {},
    resolveModuleNameLiterals: (literals, source, _reference, _options, importing) => literals.map(literal => ({
      resolvedModule: resolve(literal.text, source, modeFor(importing, literal)).module,
    })),
  };
  // Every eligible file is already a root. Resolve imports through the snapshot
  // host, but skip TypeScript's recursive expansion of the file list. A long
  // chain of imports can otherwise exhaust the worker stack during parsing.
  const program = ts.createProgram({
    rootNames: [...sources.keys()].sort(),
    options: { ...OPTIONS, noResolve: true },
    host,
  });
  return {
    program,
    source: (file: string) => program.getSourceFile(`${ROOT}/${file}`),
    resolve: (specifier: string, source: ts.SourceFile, usage?: ts.Node) => resolve(specifier, source.fileName, modeFor(source, usage)).value,
  };
}
