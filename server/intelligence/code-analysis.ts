import ts from 'typescript';
import {
  CODE_BATCH_BYTES,
  type CodeImport, type CodePosition, type CodeRelation, type CodeRelationKind, type CodeSourceCollection,
  type SemanticFile, type SemanticKind, type SemanticSymbol,
} from '../../shared/code-intelligence';
import { codeProgram } from './code-analysis-host';
import { digest, safeText } from './scope';

const LIMIT = { symbols: 192, imports: 128, relations: 768, unresolvedCalls: 128 } as const;
const TEST_FILE = /(?:^|\/)(?:__tests__|__specs__|tests?|specs?)\/|\.(?:test|spec)\.[cm]?[jt]sx?$/i;
const IDENTIFIER = /^#?[$_\p{ID_Start}][$_\p{ID_Continue}]*$/u;

type Source = CodeSourceCollection['files'][number];
type Checker = ts.TypeChecker;
type TSName = ts.Identifier | ts.PrivateIdentifier | ts.StringLiteralLike;
type Decl = { name: string; location: ts.Node; kind: SemanticKind; signature?: ts.SignatureDeclaration; exported?: boolean };
type IndexedSymbol = { value: SemanticSymbol; path: string; declarations: string[]; implementation: boolean };
type FileFacts = {
  file: SemanticFile;
  source: ts.SourceFile;
};

function safeMetadata(value: string, max: number) {
  try { return safeText(value, max) === value ? value : undefined; } catch { return undefined; }
}

function safeName(name: string) {
  return IDENTIFIER.test(name) ? safeMetadata(name, 96) : undefined;
}

function named(node: ts.Node | undefined): TSName | undefined {
  return node && (ts.isIdentifier(node) || ts.isPrivateIdentifier(node) || ts.isStringLiteralLike(node)) ? node : undefined;
}

function childNodes(node: ts.Node) {
  const children: ts.Node[] = [];
  ts.forEachChild(node, child => { children.push(child); });
  return children;
}

function* walk<T>(root: ts.Node, context: T, descend: (node: ts.Node, previous: T) => T): Generator<[ts.Node, T]> {
  const queue: [ts.Node, T][] = [[root, context]];
  while (queue.length) {
    const [node, previous] = queue.pop()!;
    const current = descend(node, previous);
    yield [node, current];
    const children = childNodes(node);
    for (let i = children.length - 1; i >= 0; i--) queue.push([children[i], current]);
  }
}

function modifier(node: ts.Node, kind: ts.SyntaxKind) {
  return ts.canHaveModifiers(node) && Boolean(ts.getModifiers(node)?.some(value => value.kind === kind));
}

function position(source: ts.SourceFile, offset: number): CodePosition {
  const { line, character } = source.getLineAndCharacterOfPosition(offset);
  return { line: line + 1, column: character + 1 };
}

function nodePosition(source: ts.SourceFile, node: ts.Node) {
  return position(source, node.getStart(source));
}

function hasJsx(body: ts.Node | undefined) {
  if (!body) return false;
  const queue = [body];
  for (let visited = 0; queue.length && visited < 2000; visited++) {
    const node = queue.pop()!;
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) return true;
    if (node === body || !ts.isFunctionLike(node)) for (const child of childNodes(node)) queue.push(child);
  }
  return false;
}

function functionKind(name: string, declaration: ts.SignatureDeclaration): SemanticKind {
  const body = 'body' in declaration ? declaration.body as ts.Node | undefined : undefined;
  return /^[A-Z]/.test(name) && hasJsx(body) ? 'component' : 'function';
}

function variableKind(node: ts.VariableDeclaration | ts.BindingElement): SemanticKind {
  let parent: ts.Node = node.parent;
  while (ts.isObjectBindingPattern(parent) || ts.isArrayBindingPattern(parent) ||
    ts.isBindingElement(parent) || ts.isVariableDeclaration(parent)) parent = parent.parent;
  return ts.isVariableDeclarationList(parent) && (parent.flags & ts.NodeFlags.Const) ? 'constant' : 'variable';
}

function commonJsExport(node: ts.Node) {
  if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return;
  const left = node.left;
  if (!ts.isPropertyAccessExpression(left)) return;
  const base = left.expression;
  if (ts.isIdentifier(base) && base.text === 'exports' || ts.isPropertyAccessExpression(base) &&
    base.name.text === 'exports' && ts.isIdentifier(base.expression) && base.expression.text === 'module') return left.name;
}

function declaration(node: ts.Node): Decl | undefined {
  const location = named((node as ts.NamedDeclaration).name);
  const anonymous = modifier(node, ts.SyntaxKind.DefaultKeyword) ? 'default' : undefined;
  const name = location?.text ?? anonymous ?? (ts.isConstructorDeclaration(node) ? 'constructor' : '');
  const decl = (kind: SemanticKind, signature?: ts.SignatureDeclaration): Decl | undefined => {
    const safe = safeName(name);
    return safe ? { name: safe, kind, location: location ?? node, signature } : undefined;
  };
  if (ts.isFunctionDeclaration(node)) return decl(functionKind(name, node), node);
  if (ts.isClassDeclaration(node)) return decl('class');
  if (ts.isInterfaceDeclaration(node)) return decl('interface');
  if (ts.isTypeAliasDeclaration(node)) return decl('type');
  if (ts.isEnumDeclaration(node)) return decl('enum');
  if (ts.isModuleDeclaration(node) && ts.isIdentifier(node.name)) return decl('namespace');
  if (ts.isMethodDeclaration(node) || ts.isMethodSignature(node)) return decl('method', node);
  if (ts.isConstructorDeclaration(node)) return decl('constructor', node);
  if (ts.isGetAccessorDeclaration(node)) return decl('getter', node);
  if (ts.isSetAccessorDeclaration(node)) return decl('setter', node);
  if (ts.isPropertyDeclaration(node) || ts.isPropertySignature(node) || ts.isEnumMember(node)) return decl('property');
  if (ts.isParameter(node) && ts.isConstructorDeclaration(node.parent) && [ts.SyntaxKind.PublicKeyword,
    ts.SyntaxKind.ProtectedKeyword, ts.SyntaxKind.PrivateKeyword, ts.SyntaxKind.ReadonlyKeyword].some(kind => modifier(node, kind))) return decl('property');
  if (ts.isVariableDeclaration(node) || ts.isBindingElement(node)) {
    const value = node.initializer;
    if (value && (ts.isArrowFunction(value) || ts.isFunctionExpression(value))) return decl(functionKind(name, value), value);
    if (value && ts.isClassExpression(value)) return decl('class');
    return decl(variableKind(node));
  }
  const property = commonJsExport(node);
  if (property && ts.isBinaryExpression(node)) {
    const value = node.right;
    const exportName = safeName(property.text);
    if (!exportName) return;
    const signature = ts.isArrowFunction(value) || ts.isFunctionExpression(value) ? value : undefined;
    return {
      name: exportName, location: property, exported: true, signature,
      kind: signature ? functionKind(exportName, signature) : ts.isClassExpression(value) ? 'class' : 'property',
    };
  }
}

function entityName(node: ts.EntityName) {
  const parts: string[] = [];
  let current = node;
  while (ts.isQualifiedName(current) && parts.length < 8) {
    parts.unshift(current.right.text);
    current = current.left;
  }
  if (!ts.isIdentifier(current)) return;
  parts.unshift(current.text);
  if (parts.every(safeName)) return safeMetadata(parts.join('.'), 96);
}

const PRIMITIVES = new Map([
  [ts.SyntaxKind.StringKeyword, 'string'], [ts.SyntaxKind.NumberKeyword, 'number'],
  [ts.SyntaxKind.BooleanKeyword, 'boolean'], [ts.SyntaxKind.VoidKeyword, 'void'], [ts.SyntaxKind.AnyKeyword, 'any'],
  [ts.SyntaxKind.UnknownKeyword, 'unknown'], [ts.SyntaxKind.NeverKeyword, 'never'], [ts.SyntaxKind.BigIntKeyword, 'bigint'],
]);

function explicitType(node: ts.TypeNode | undefined, depth = 0): string | undefined {
  if (!node || depth > 2) return;
  if (ts.isTypeReferenceNode(node)) return entityName(node.typeName);
  if (ts.isArrayTypeNode(node)) {
    const element = explicitType(node.elementType, depth + 1);
    return element ? `${element}[]` : undefined;
  }
  return PRIMITIVES.get(node.kind);
}

function safeSignature(name: string, signature?: ts.SignatureDeclaration) {
  if (!signature) return;
  const parameters = signature.parameters.slice(0, 12).map((param, i) => {
    const label = ts.isIdentifier(param.name) ? safeName(param.name.text) : undefined;
    const type = explicitType(param.type);
    return `${param.dotDotDotToken ? '...' : ''}${label ?? `arg${i + 1}`}${param.questionToken || param.initializer ? '?' : ''}${type ? `: ${type}` : ''}`;
  });
  if (signature.parameters.length > parameters.length) parameters.push('…');
  const type = explicitType(signature.type);
  return safeMetadata(`${name}(${parameters.join(', ')})${type ? `: ${type}` : ''}`, 160);
}

function visibility(node: ts.Node, decl: Decl): SemanticSymbol['visibility'] {
  if (decl.name.startsWith('#') || modifier(node, ts.SyntaxKind.PrivateKeyword)) return 'private';
  if (modifier(node, ts.SyntaxKind.ProtectedKeyword)) return 'protected';
  if (modifier(node, ts.SyntaxKind.PublicKeyword) || ts.isClassLike(node.parent) || ts.isInterfaceDeclaration(node.parent)) return 'public';
}

function unalias(checker: Checker, symbol?: ts.Symbol) {
  return symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
}

function exportedDeclaration(node: ts.Node) {
  return modifier(node, ts.SyntaxKind.ExportKeyword) || modifier(node, ts.SyntaxKind.DefaultKeyword) ||
    ts.isVariableDeclaration(node) && ts.isVariableStatement(node.parent.parent) && modifier(node.parent.parent, ts.SyntaxKind.ExportKeyword);
}

function collect(source: ts.SourceFile, input: Source, checker: Checker, bySymbol: Map<ts.Symbol, IndexedSymbol[]>,
    owners: Map<ts.Node, IndexedSymbol>): FileFacts {
  const { path, contentId, bytes, language, layer } = input;
  const file: SemanticFile = {
    path, contentId, bytes, language, layer, symbols: [], imports: [], relations: [], unresolvedCalls: [], diagnostics: 0, test: TEST_FILE.test(path),
  };
  const symbols: IndexedSymbol[] = [];
  const occurrences = new Map<string, number>();
  let symbolBytes = 0;
  function remember(node: ts.Node, entry: IndexedSymbol) {
    owners.set(node, entry);
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isFunctionLike(node.initializer)) owners.set(node.initializer, entry);
    if (ts.isBinaryExpression(node) && ts.isFunctionLike(node.right)) owners.set(node.right, entry);
  }
  const descend = (node: ts.Node, parent: IndexedSymbol | undefined) => {
    const decl = declaration(node);
    if (!decl) return parent;
    // A parameter property belongs to its class and is usable through `this`, unlike an ordinary parameter.
    const container = ts.isParameter(node) ? owners.get(node.parent.parent) ?? parent : parent;
    const qualifiedName = safeMetadata(container ? `${container.value.qualifiedName}.${decl.name}` : decl.name, 180);
    if (!qualifiedName) { file.limited = true; return parent; }
    const symbol = unalias(checker, checker.getSymbolAtLocation(decl.location));
    if (decl.kind === 'function' && ts.isFunctionDeclaration(node) && /^[A-Z]/.test(decl.name) &&
        symbol?.declarations?.some(candidate => ts.isFunctionDeclaration(candidate) && hasJsx(candidate.body))) decl.kind = 'component';
    const same = symbol && bySymbol.get(symbol)?.find(item => item.path === input.path && item.value.qualifiedName === qualifiedName &&
      item.value.kind === decl.kind && item.value.parent === container?.value.id);
    const fallback = decl.kind === 'constructor' ? symbols.find(item => item.value.kind === 'constructor' &&
      item.value.parent === container?.value.id) : undefined;
    const previous = same ?? fallback;
    const implementation = Boolean(decl.signature && 'body' in decl.signature && decl.signature.body);
    const start = nodePosition(source, decl.location);
    const end = position(source, node.end);
    const revision = digest(source.text.slice(node.getStart(source), node.end));
    if (previous) {
      previous.declarations.push(revision);
      previous.value.exported ||= Boolean(decl.exported || exportedDeclaration(node));
      if (implementation && !previous.implementation) {
        Object.assign(previous.value, start, { endLine: end.line, endColumn: end.column });
        previous.implementation = true;
      }
      remember(node, previous);
      return previous;
    }
    if (symbols.length >= LIMIT.symbols) { file.limited = true; return parent; }
    const key = `${qualifiedName}\0${decl.kind}`;
    const ordinal = occurrences.get(key) ?? 0;
    occurrences.set(key, ordinal + 1);
    const id = digest('semantic-symbol', input.path, qualifiedName, decl.kind, String(ordinal));
    const value: SemanticSymbol = {
      id, revision: '', name: decl.name, qualifiedName, kind: decl.kind, ...start,
      endLine: end.line, endColumn: end.column, exported: Boolean(decl.exported || exportedDeclaration(node)),
      parent: container?.value.id, signature: safeSignature(decl.name, decl.signature), visibility: visibility(node, decl),
    };
    // Permit long valid Unicode names without exceeding the per-file IPC row budget.
    const bytes = Buffer.byteLength(JSON.stringify(value)) + 80;
    if (symbolBytes + bytes > CODE_BATCH_BYTES / 2) { file.limited = true; return parent; }
    symbolBytes += bytes;
    const entry = { value, path: input.path, declarations: [revision], implementation };
    if (symbol) {
      const definitions = bySymbol.get(symbol) ?? [];
      definitions.push(entry);
      bySymbol.set(symbol, definitions);
    }
    remember(node, entry);
    symbols.push(entry);
    return entry;
  };
  for (const _entry of walk(source, undefined as IndexedSymbol | undefined, descend)) { /* Collect declarations first. */ }
  for (const symbol of symbols) symbol.value.revision = digest('semantic-revision', symbol.value.id, ...symbol.declarations);
  file.symbols = symbols.map(symbol => symbol.value);
  return { file, source };
}

type ImportSite = { location: ts.Node; expression?: ts.Node; typeOnly?: boolean; reexport?: boolean; dynamic?: boolean };

function localRequire(node: ts.CallExpression, checker: Checker, source: ts.SourceFile) {
  return ts.isIdentifier(node.expression) && node.expression.text === 'require' &&
    !checker.getSymbolAtLocation(node.expression)?.declarations?.some(decl => decl.getSourceFile() === source);
}

function importSite(node: ts.Node, checker: Checker, source: ts.SourceFile): ImportSite | undefined {
  if (ts.isImportDeclaration(node)) {
    const clause = node.importClause;
    const names = clause?.namedBindings;
    const typeOnly = clause?.isTypeOnly || (!clause?.name && names && ts.isNamedImports(names) &&
      names.elements.length > 0 && names.elements.every(item => item.isTypeOnly));
    return { location: node.moduleSpecifier, expression: node.moduleSpecifier, typeOnly };
  }
  if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
    const names = node.exportClause;
    const typeOnly = node.isTypeOnly || (names && ts.isNamedExports(names) && names.elements.length > 0 && names.elements.every(item => item.isTypeOnly));
    return { location: node.moduleSpecifier, expression: node.moduleSpecifier, typeOnly, reexport: true };
  }
  if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
    return { location: node.moduleReference, expression: node.moduleReference.expression, typeOnly: node.isTypeOnly };
  }
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
    return { location: node.argument, expression: node.argument.literal, typeOnly: true };
  }
  if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || localRequire(node, checker, source))) {
    return { location: node.arguments[0] ?? node, expression: node.arguments[0], dynamic: true };
  }
}

function importText(node?: ts.Node) {
  if (!node || !ts.isStringLiteralLike(node)) return;
  const value = node.text;
  // Project paths, package specifiers and Node builtin names are metadata. URLs and arbitrary strings are omitted.
  return /^(?:node:)?[\p{L}\p{N}@#./_$+-]+$/u.test(value) ? safeMetadata(value, 260) : undefined;
}

function referenceSite(node: ts.Identifier | ts.PrivateIdentifier) {
  const parent = node.parent;
  if (ts.isPartOfTypeNode(node) || ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent) ||
      ts.isImportClause(parent) || ts.isNamespaceImport(parent) || ts.isImportEqualsDeclaration(parent)) return false;
  if (ts.isPropertyAccessExpression(parent)) return true;
  if (ts.isShorthandPropertyAssignment(parent)) return true;
  return (parent as ts.NamedDeclaration).name !== node;
}

function add<T>(file: SemanticFile, values: T[], value: T, max: number) {
  if (values.length < max) values.push(value);
  else file.limited = true;
}

function limitFileBytes(file: SemanticFile) {
  let bytes = Buffer.byteLength(JSON.stringify(file));
  const ceiling = CODE_BATCH_BYTES - 512;
  if (bytes <= ceiling) return;
  if (!file.limited) file.diagnostics++;
  file.limited = true;
  // Declaration metadata is already below the byte ceiling. Keep the declarations so that
  // every retained symbol edge still points to a published identity.
  for (const rows of [file.relations, file.imports, file.unresolvedCalls]) {
    while (bytes > ceiling && rows.length) bytes -= Buffer.byteLength(JSON.stringify(rows.pop()));
  }
}

function analyzeFile(
  facts: FileFacts, project: ReturnType<typeof codeProgram>, checker: Checker, bySymbol: Map<ts.Symbol, IndexedSymbol[]>,
  declarations: Map<ts.Node, IndexedSymbol>,
) {
  const { file, source } = facts;
  const relations = new Set<string>();
  const seenImports = new Set<string>();
  function target(node: ts.Node | undefined, preferred?: SemanticKind) {
    if (!node) return;
    const symbol = unalias(checker, ts.isIdentifier(node) && ts.isShorthandPropertyAssignment(node.parent)
      ? checker.getShorthandAssignmentValueSymbol(node.parent)
      : checker.getSymbolAtLocation(ts.isPropertyAccessExpression(node) ? node.name : ts.isQualifiedName(node) ? node.right : node));
    if (!symbol) return;
    const items = bySymbol.get(symbol);
    return items?.find(item => item.value.kind === preferred) ?? items?.[0];
  }

  function relation(from: IndexedSymbol | undefined, to: IndexedSymbol | undefined, kind: CodeRelationKind, node: ts.Node) {
    if (!from || !to || kind === 'references' && from === to) return;
    const point = nodePosition(source, node);
    const key = `${from.value.id}:${to.value.id}:${kind}:${point.line}:${point.column}`;
    if (relations.has(key)) return;
    if (file.relations.length < LIMIT.relations) relations.add(key);
    add(file, file.relations, { from: from.value.id, to: to.value.id, kind, ...point }, LIMIT.relations);
  }

  function called(node: ts.CallExpression | ts.NewExpression) {
    const resolved = checker.getResolvedSignature(node)?.getDeclaration();
    const direct = resolved && declarations.get(resolved);
    return direct ?? target(node.expression, ts.isNewExpression(node) ? 'class' : undefined);
  }

  function inspectImport(site: ImportSite) {
    const label = importText(site.expression);
    if (!label && !site.dynamic) return;
    const details = label ? project.resolve(label, source, site.expression) : { kind: 'dynamic' as const };
    const specifier = label ?? '[dynamic]';
    const point = nodePosition(source, site.location);
    const key = `${point.line}:${point.column}:${specifier}`;
    if (seenImports.has(key)) return;
    if (file.imports.length < LIMIT.imports) seenImports.add(key);
    add(file, file.imports, { specifier, ...details, ...point, typeOnly: Boolean(site.typeOnly), reexport: Boolean(site.reexport) }, LIMIT.imports);
  }

  for (const [node, owner] of walk(source, undefined as IndexedSymbol | undefined, (child, parent) => declarations.get(child) ?? parent)) {
    const imported = importSite(node, checker, source);
    if (imported) inspectImport(imported);
    if ((ts.isCallExpression(node) || ts.isNewExpression(node)) && !imported) {
      const resolved = called(node);
      if (resolved) relation(owner, resolved, ts.isNewExpression(node) ? 'constructs' : 'calls', node.expression);
      else add(file, file.unresolvedCalls, nodePosition(source, node.expression), LIMIT.unresolvedCalls);
    } else if (ts.isExpressionWithTypeArguments(node) && ts.isHeritageClause(node.parent)) {
      relation(owner, target(node.expression), node.parent.token === ts.SyntaxKind.ImplementsKeyword ? 'implements' : 'extends', node.expression);
    } else if (ts.isTypeReferenceNode(node) || ts.isTypeQueryNode(node)) {
      const name = ts.isTypeReferenceNode(node) ? node.typeName : node.exprName;
      relation(owner, target(name), 'uses_type', name);
    } else if (ts.isImportTypeNode(node) && node.qualifier) {
      relation(owner, target(node.qualifier), 'uses_type', node.qualifier);
    } else if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      relation(owner, target(node.tagName, 'component'), 'calls', node.tagName);
    } else if ((ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) && referenceSite(node)) {
      const value = ts.isPropertyAccessExpression(node.parent) && node.parent.name === node ? node.parent : node;
      const parent = value.parent;
      if (!(ts.isCallExpression(parent) || ts.isNewExpression(parent)) || parent.expression !== value) {
        relation(owner, target(node), 'references', node);
      }
    }
  }
  file.diagnostics = project.program.getSyntacticDiagnostics(source).length + file.unresolvedCalls.length +
    file.imports.filter(entry => entry.kind === 'unresolved' || entry.kind === 'dynamic').length + Number(Boolean(file.limited));
  limitFileBytes(file);
}

/** Analyze a frozen source snapshot without opening files or invoking project code. */
export function* analyzeCodeSources(collection: CodeSourceCollection): Iterable<SemanticFile> {
  const project = codeProgram(collection);
  const checker = project.program.getTypeChecker();
  const bySymbol = new Map<ts.Symbol, IndexedSymbol[]>();
  const declarations = new Map<ts.Node, IndexedSymbol>();
  const files: (FileFacts | undefined)[] = [];
  const sorted = [...collection.files].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  for (const file of sorted) {
    const source = project.source(file.path);
    if (!source) throw new Error('The code snapshot contains an unsupported source path.');
    files.push(collect(source, file, checker, bySymbol, declarations));
  }
  for (const file of files) {
    const module = checker.getSymbolAtLocation(file!.source);
    if (!module) continue;
    for (const symbol of checker.getExportsOfModule(module)) {
      const target = unalias(checker, symbol);
      if (target) for (const found of bySymbol.get(target) ?? []) found.value.exported = true;
    }
  }
  for (let i = 0; i < files.length; i++) {
    const file = files[i]!;
    // Once yielded, import/relationship rows belong to the consumer. Keep only cross-file identities.
    files[i] = undefined;
    analyzeFile(file, project, checker, bySymbol, declarations);
    yield file.file;
  }
}
