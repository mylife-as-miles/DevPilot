import { createHash } from 'node:crypto';
import path from 'node:path';
import ts from 'typescript';
import {
  CODE_SYMBOL_KINDS, MAX_CODE_EDGES, MAX_CODE_FILE_IMPORTS, MAX_CODE_FILE_SYMBOLS, MAX_CODE_FILES, MAX_CODE_SYMBOLS,
  type CodeFileFacts, type CodeIndexDraft, type CodeSymbol,
} from '../../shared/codebase';
import { relativeFile, safeText } from './scope';
import { CodeIntakeError, withLocalCodeGit } from './code-git';

export { CodeIntakeError } from './code-git';

const FILE_BYTES = 256 * 1024;
const INPUT_BYTES = 16 * 1024 * 1024;
const LIST_BYTES = 4 * 1024 * 1024;
const DRAFT_BYTES = 3_900_000;
const BATCH_SIZE = 8;
const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts'];
const EXCLUDED = /^(?:node_modules|vendor|vendors|third[-_]party|dist|build|coverage|out|\.next|\.nuxt|\.cache|\.opencode|\.sable|\.devpilot)$/i;

interface TreeFile { path: string; blob: string; bytes: number }
type ParsedFile = Pick<CodeFileFacts, 'symbols' | 'imports'>;

function validPath(value: string) {
  if (/[\uFFFD\p{Cf}]/u.test(value) || relativeFile(value) !== value || value.split('/').some(part => EXCLUDED.test(part))) return false;
  try { return Boolean(relativeFile(safeText(value, 300))); } catch { return false; }
}

function treeFiles(list: Buffer, oidLength: number): TreeFile[] {
  if (list.length && list.at(-1) !== 0) throw new CodeIntakeError('listing');
  const files: TreeFile[] = [];
  const rows = list.toString('utf8').split('\0');
  for (const row of rows.slice(0, -1)) {
    const split = row.indexOf('\t');
    const match = /^([0-7]{6}) (blob|commit) ([a-f0-9]+) +(-|[0-9]+)$/.exec(row.slice(0, split));
    if (!match || match[3].length !== oidLength) throw new CodeIntakeError('git');
    const [, mode, type, blob, size] = match;
    if (type !== 'blob' || (mode !== '100644' && mode !== '100755')) continue;
    const name = row.slice(split + 1);
    if (!EXTENSIONS.includes(path.posix.extname(name)) || !validPath(name)) continue;
    const bytes = Number(size);
    if (!Number.isSafeInteger(bytes)) throw new CodeIntakeError('git');
    if (bytes > FILE_BYTES) throw new CodeIntakeError('fileBytes');
    files.push({ path: name, blob, bytes });
    if (files.length > MAX_CODE_FILES) throw new CodeIntakeError('files');
  }
  return files;
}

function importTarget(file: string, specifier: string) {
  const local = /^(?:\.\/|(?:\.\.\/)+)(.+)$/.exec(specifier)?.[1];
  if (!local || specifier.length > 300 || !validPath(local)) return;
  const resolved = path.posix.join(path.posix.dirname(file), specifier);
  return validPath(resolved) ? resolved : undefined;
}

function candidates(target: string) {
  const extension = path.posix.extname(target);
  if (EXTENSIONS.includes(extension)) return [target];
  const base = extension ? target.slice(0, -extension.length) : target;
  switch (extension) {
    case '.js': return [`${base}.ts`, `${base}.tsx`, `${base}.d.ts`];
    case '.jsx': return [`${base}.tsx`, `${base}.ts`];
    case '.mjs': return [`${base}.mts`, `${base}.d.mts`];
    case '.cjs': return [`${base}.cts`, `${base}.d.cts`];
    default:
      // A suffix such as .service can be part of a TypeScript filename's stem.
      return [...EXTENSIONS.map(ext => target + ext), `${target}.d.ts`, ...EXTENSIONS.map(ext => `${target}/index${ext}`), `${target}/index.d.ts`];
  }
}

function validName(value: string) {
  if (!/^[\p{L}_$][\p{L}\p{N}\p{M}_$]*$/u.test(value)) return false;
  try { return safeText(value, 96) === value; } catch { return false; }
}

function bindingIdentifiers(name: ts.BindingName) {
  const names: ts.Identifier[] = [];
  const pending = [name];
  while (pending.length) {
    const current = pending.pop()!;
    if (ts.isIdentifier(current)) names.push(current);
    else {
      for (const element of [...current.elements].reverse()) if (ts.isBindingElement(element)) pending.push(element.name);
    }
  }
  return names;
}

function declaredSymbol(node: ts.Statement): { kind: CodeSymbol['kind']; name?: ts.Identifier } | undefined {
  if (ts.isFunctionDeclaration(node)) return { kind: 'function', name: node.name };
  if (ts.isClassDeclaration(node)) return { kind: 'class', name: node.name };
  if (ts.isInterfaceDeclaration(node)) return { kind: 'interface', name: node.name };
  if (ts.isTypeAliasDeclaration(node)) return { kind: 'type', name: node.name };
  if (ts.isEnumDeclaration(node)) return { kind: 'enum', name: node.name };
  if (ts.isModuleDeclaration(node) && ts.isIdentifier(node.name)) return { kind: 'namespace', name: node.name };
}

function parse(file: TreeFile, contents: Buffer): ParsedFile {
  let source: ts.SourceFile;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(contents);
    source = ts.createSourceFile(file.path, text, ts.ScriptTarget.Latest, false, file.path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  } catch { throw new CodeIntakeError('parse'); }
  const symbols: CodeSymbol[] = [];
  const imports = new Set<string>();
  const namedExports = new Set<string>();
  for (const statement of source.statements) {
    if (ts.isExportAssignment(statement) && ts.isIdentifier(statement.expression)) namedExports.add(statement.expression.text);
    if (!ts.isExportDeclaration(statement) || statement.moduleSpecifier || !statement.exportClause || !ts.isNamedExports(statement.exportClause)) continue;
    for (const element of statement.exportClause.elements) namedExports.add((element.propertyName ?? element.name).text);
  }
  const add = (kind: CodeSymbol['kind'], name: ts.Identifier | undefined, node: ts.Statement, exported: boolean, isDefault: boolean) => {
    const value = name?.text ?? (isDefault ? 'default' : '');
    if (!validName(value)) return;
    const line = source.getLineAndCharacterOfPosition((name ?? node).getStart(source)).line + 1;
    symbols.push({ name: value, line, kind, exported: exported || namedExports.has(value) });
    if (symbols.length > MAX_CODE_FILE_SYMBOLS) throw new CodeIntakeError('symbols');
  };
  for (const statement of source.statements) {
    const specifier = ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement) ? statement.moduleSpecifier
      : ts.isImportEqualsDeclaration(statement) && ts.isExternalModuleReference(statement.moduleReference) ? statement.moduleReference.expression
        : undefined;
    if (specifier && ts.isStringLiteral(specifier) && importTarget(file.path, specifier.text)) imports.add(specifier.text);
    if (imports.size > MAX_CODE_FILE_IMPORTS) throw new CodeIntakeError('imports');
    const flags = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) : undefined;
    const exported = flags?.some(flag => flag.kind === ts.SyntaxKind.ExportKeyword) ?? false;
    const isDefault = flags?.some(flag => flag.kind === ts.SyntaxKind.DefaultKeyword) ?? false;
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        for (const name of bindingIdentifiers(declaration.name)) add('variable', name, statement, exported, false);
      }
    } else {
      const symbol = declaredSymbol(statement);
      if (symbol) add(symbol.kind, symbol.name, statement, exported, isDefault);
    }
  }
  return { symbols, imports: [...imports] };
}

function reusable(facts: CodeFileFacts, file: TreeFile) {
  return facts.blob === file.blob && facts.symbols.length <= MAX_CODE_FILE_SYMBOLS && facts.imports.length <= MAX_CODE_FILE_IMPORTS &&
    facts.symbols.every(value => CODE_SYMBOL_KINDS.includes(value.kind) && validName(value.name) &&
      Number.isSafeInteger(value.line) && value.line >= 1 && typeof value.exported === 'boolean') &&
    facts.imports.every(value => importTarget(file.path, value));
}

function decodeBlobs(batch: TreeFile[], output: Buffer) {
  let offset = 0;
  return batch.map(file => {
    const end = output.indexOf(10, offset);
    if (end < 0 || output.toString('ascii', offset, end) !== `${file.blob} blob ${file.bytes}`) throw new CodeIntakeError('git');
    const start = end + 1;
    offset = start + file.bytes + 1;
    if (output[offset - 1] !== 10) throw new CodeIntakeError('git');
    const contents = output.subarray(start, offset - 1);
    const oid = createHash(file.blob.length === 40 ? 'sha1' : 'sha256').update(`blob ${file.bytes}\0`).update(contents).digest('hex');
    if (oid !== file.blob) throw new CodeIntakeError('git');
    return parse(file, contents);
  });
}

/** Reads only the pinned commit's regular, eligible blobs; no working-tree file is opened. */
export async function indexCodebase(root: string, commit: string, cached: CodeFileFacts[]): Promise<CodeIndexDraft> {
  return withLocalCodeGit(root, commit, async ({ revision }) => {
    const files = treeFiles(await revision(['ls-tree', '-r', '-z', '-l', '--full-tree', commit, '--'], LIST_BYTES, '', 'listing'), commit.length);
    const old = new Map(cached.map(value => [value.path, value]));
    const tree = new Set(files.map(file => file.path));
    const prepared = new Map<string, ParsedFile>();
    const changed = files.filter(file => {
      const current = old.get(file.path);
      if (!current || !reusable(current, file)) return true;
      prepared.set(file.path, { symbols: current.symbols, imports: current.imports });
      return false;
    });
    if (changed.reduce((sum, file) => sum + file.bytes, 0) > INPUT_BYTES) throw new CodeIntakeError('inputBytes');
    for (let start = 0; start < changed.length; start += BATCH_SIZE) {
      const batch = changed.slice(start, start + BATCH_SIZE);
      const input = batch.map(file => `${file.blob}\n`).join('');
      const max = batch.reduce((sum, file) => sum + file.bytes + 80, 8_192);
      const results = decodeBlobs(batch, await revision(['cat-file', '--batch'], max, input));
      batch.forEach((file, index) => prepared.set(file.path, results[index]));
    }
    let symbolCount = 0;
    let importCount = 0;
    const draft: CodeIndexDraft = { commit, parsed: changed.length, files: files.map(file => {
      const { symbols, imports } = prepared.get(file.path)!;
      symbolCount += symbols.length;
      importCount += imports.length;
      if (symbolCount > MAX_CODE_SYMBOLS) throw new CodeIntakeError('symbols');
      if (importCount > MAX_CODE_EDGES) throw new CodeIntakeError('imports');
      const dependencies = new Set<string>();
      for (const specifier of imports) {
        const target = importTarget(file.path, specifier);
        const resolved = target && candidates(target).find(candidate => tree.has(candidate));
        if (resolved && resolved !== file.path) dependencies.add(resolved);
      }
      return { path: file.path, blob: file.blob, symbols, imports, dependencies: [...dependencies].sort() };
    }) };
    if (Buffer.byteLength(JSON.stringify(draft)) > DRAFT_BYTES) throw new CodeIntakeError('draft');
    return draft;
  });
}
