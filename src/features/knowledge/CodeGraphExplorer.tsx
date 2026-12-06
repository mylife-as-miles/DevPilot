import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { CodeFileView, CodeIndexSummary } from '@shared/codebase';
import {
  CODE_DEPTH, CODE_RELATIONS, type CodeExplore, type CodeFileInspection, type CodeLayer,
  type CodeMode, type CodeNode, type CodePath, type CodeRelationKind, type CodeSymbolResult,
} from '@shared/code-intelligence';
import { showRailFile } from '@/state/actions';
import { bridge } from '@/lib/bridge';
import type { FailureMatch } from '@shared/failures';
import { codebase, hasGeneration, indexIdentity, useGraphRequest } from './codebase-client';
import { CodeFileHistory } from './CodeGraphProvenance';

const SEARCH_LIMIT = 24;
const MEMORY_TITLE_LIMIT = 8;
const layerNames: Record<CodeLayer, string> = { committed: 'Committed', staged: 'Staged', working_tree: 'Working tree' };
const readable = (value: string) => value.replaceAll('_', ' ');
const incomingRelations: Record<string, string> = {
  calls: 'called by', references: 'referenced by', constructs: 'constructed by', extends: 'extended by',
  implements: 'implemented by', uses_type: 'used as a type by', imports: 'imported by',
};
const relationNames: Record<string, string> = {
  calls: 'call', references: 'reference', constructs: 'construction', extends: 'inheritance',
  implements: 'implementation', uses_type: 'type use', imports: 'import',
};

type Target = { type: 'file'; path: string } | { type: 'symbol'; path: string; id: string; name: string };
type Direction = NonNullable<CodeExplore['direction']>;

function checkIndex<T extends { index: CodeIndexSummary }>(expected: string, result: T): T {
  if (indexIdentity(result.index) !== expected) throw new Error('The codebase graph changed. Check its status and try again.');
  return result;
}

export function CodeGraphExplorer({ sessionId, mode, active, index, onUpdate, onMemory }: {
  sessionId: string; mode: CodeMode; active: boolean; index: CodeIndexSummary;
  onUpdate: () => void; onMemory: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [path, setPath] = useState('');
  const [trail, setTrail] = useState<Target[]>([]);
  const requested = query.trim();
  const current = trail.at(-1);
  const expected = indexIdentity(index);
  const semanticIndex = hasGeneration(index);
  const detailRef = useRef<HTMLElement>(null);
  const detailsId = useId();
  const loadSearch = useCallback(async () => checkIndex(expected, await codebase.search(sessionId, mode, requested, SEARCH_LIMIT)), [expected, sessionId, mode, requested]);
  const search = useGraphRequest(active && requested ? loadSearch : undefined, 200, onUpdate);
  const loadTarget = useCallback(async () => {
    if (!current) return;
    if (!semanticIndex) return { type: 'legacy' as const, data: checkIndex(expected, await codebase.file(sessionId, mode, current.path)) };
    return current.type === 'file'
      ? { type: 'file' as const, data: checkIndex(expected, await codebase.inspect(sessionId, mode, current.path)) }
      : { type: 'symbol' as const, data: checkIndex(expected, await codebase.symbol(sessionId, mode, current.id)) };
  }, [sessionId, mode, current, expected, semanticIndex]);
  const result = useGraphRequest(active && current ? loadTarget : undefined, 0, onUpdate);
  const file = result?.value?.type === 'file' ? result.value.data.file : undefined;
  const symbol = result?.value?.type === 'symbol' ? result.value.data.symbol : undefined;
  const legacy = result?.value?.type === 'legacy' ? result.value.data.file : undefined;
  const memoryIds = result?.value?.type === 'symbol' ? result.value.data.memoryIds : (file ?? legacy)?.memoryIds;

  useEffect(() => {
    if (active && current) detailRef.current?.scrollIntoView({ block: 'nearest' });
  }, [current, active]);

  function inspect(target: Target, replace = false) {
    setTrail(previous => {
      const selected = previous.at(-1);
      const alreadySelected = selected?.type === target.type && (selected.type === 'file'
        ? selected.path === target.path
        : target.type === 'symbol' && selected.id === target.id);
      if (alreadySelected) return previous;
      return replace ? [target] : [...previous.slice(-11), target];
    });
  }

  function inspectFile(event: FormEvent) {
    event.preventDefault();
    const value = path.trim();
    if (value) inspect({ type: 'file', path: value }, true);
  }

  function openNode(node: CodeNode) {
    inspect(node.id ? { type: 'symbol', id: node.id, name: node.name ?? node.path, path: node.path } : { type: 'file', path: node.path });
  }

  return <>
    <input className="cg-input" aria-label="Search codebase symbols" type="search" maxLength={80} placeholder="Search symbols" value={query} onChange={event => setQuery(event.target.value)} />
    <details className="cg-links">
      <summary>Find a file by path</summary>
      <form className="cg-controls" onSubmit={inspectFile}>
        <input className="cg-input" aria-label="Project-relative file path" placeholder="src/checkout.ts" maxLength={300} required value={path} onChange={event => setPath(event.target.value)} />
        <button type="submit" className="btn btn-sm">Inspect file</button>
      </form>
    </details>
    {requested && !search && <p className="cx-note" role="status">Searching symbols</p>}
    {search?.error && <p className="pm-error" role="alert">{search.error}</p>}
    {search?.value?.matches.length === 0 && <p className="cx-note">No matching symbols.</p>}
    {!!search?.value?.matches.length && <ul className="cg-list" aria-label="Symbol matches">
      {search.value.matches.map((match, i) => {
        const semantic = 'id' in match ? match : undefined;
        const name = semantic?.qualifiedName ?? match.name;
        const selected = current?.type === 'symbol' ? current.id === semantic?.id : current?.path === match.path;
        return <li key={semantic?.id ?? `${match.path}:${match.line}:${match.name}:${i}`}>
          <button type="button" className="pm-entry" aria-controls={selected ? detailsId : undefined} aria-expanded={selected} onClick={() => inspect(semantic?.id
            ? { type: 'symbol', id: semantic.id, name, path: match.path }
            : { type: 'file', path: match.path }, true)}>
            <strong>{name}</strong>
            <span>{match.kind}{match.exported ? ' · exported' : ''}{semantic?.layer ? ` · ${layerNames[semantic.layer]}` : ''}</span>
            <span className="pm-meta">{match.path}:{match.line}</span>
          </button>
        </li>;
      })}
    </ul>}
    {current && <section className="pm-detail" ref={detailRef} id={detailsId} aria-label={current.type === 'file' ? 'Indexed file details' : 'Indexed symbol details'}>
      <header className="pm-head">
        <strong>{current.type === 'symbol' ? current.name : current.path}</strong>
        <div className="pm-actions">
          {trail.length > 1 && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setTrail(previous => previous.slice(0, -1))}>Back</button>}
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setTrail([])}>Close</button>
        </div>
      </header>
      {!result && <p className="cx-note" role="status">Reading {current.type} relationships</p>}
      {result?.error && <p className="pm-error" role="alert">{result.error}</p>}
      {(file === null || symbol === null || legacy === null) && <p className="cx-note">This {current.type} is outside the indexed graph.</p>}
      {file && <FileDetails file={file} inspect={inspect} />}
      {symbol && <SymbolDetails symbol={symbol} inspect={inspect} />}
      {legacy && <LegacyFileDetails file={legacy} inspect={inspect} />}
      {(file || legacy) && <CodeFileHistory key={current.path} sessionId={sessionId} path={current.path} active={active} head={index.commit} onUpdate={onUpdate} />}
      {(file || symbol || legacy) && <LinkedMemories key={JSON.stringify(memoryIds)} ids={memoryIds ?? []} sessionId={sessionId} active={active} onOpen={onMemory} />}
      {(file || symbol || legacy) && <CodeFailureLinks key={JSON.stringify(current)} sessionId={sessionId} target={current} />}
      {(file || symbol) && <ImpactExplorer key={JSON.stringify(current)} sessionId={sessionId} mode={mode} active={active} expected={expected} current={current} onUpdate={onUpdate} openNode={openNode} onMemory={onMemory} />}
    </section>}
  </>;
}

function CodeFailureLinks({ sessionId, target }: { sessionId: string; target: Target }) {
  const [open, setOpen] = useState(false);
  const [matches, setMatches] = useState<FailureMatch[]>();
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!open) return;
    let current = true;
    bridge.call('failures.search', { sessionId, query: { files: [target.path], symbol: target.type === 'symbol' ? target.id : undefined, limit: 4 } })
      .then(value => { if (current) setMatches(value); })
      .catch(err => { if (current) setMessage((err as Error).message); });
    return () => { current = false; };
  }, [open, sessionId, target]);
  return <details className="cg-links" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Related engineering experience</summary>
    {message && <p className="cx-note">{message}</p>}
    {open && !matches && !message && <p className="cx-note" role="status">Finding related episodes…</p>}
    {matches?.length === 0 && <p className="cx-note">No related episodes.</p>}
    {!!matches?.length && <ul className="cg-list">{matches.map(({ episode, via, applicability }) => <li key={episode.id}>
      <strong>{episode.signature.diagnostic}</strong><span className="pm-meta"> · {readable(episode.state)} · {readable(via)} · {readable(applicability)}</span>
    </li>)}</ul>}
  </details>;
}

function LegacyFileDetails({ file, inspect }: { file: CodeFileView; inspect: (target: Target) => void }) {
  return <>
    <p className="cx-note">Refresh this index to use symbol and impact exploration.</p>
    <button type="button" className="btn btn-sm btn-ghost" onClick={() => showRailFile(file.path)}>Open working copy</button>
    <FileLinks label="Dependencies" paths={file.dependencies} inspect={inspect} />
    <FileLinks label="Importers" paths={file.importers} inspect={inspect} />
    {!!file.symbols.length && <details className="cg-links">
      <summary>Symbols · {file.symbols.length}</summary>
      <ul className="cg-list">{file.symbols.map((symbol, i) => <li key={`${symbol.name}:${symbol.line}:${i}`}>
        {symbol.name} <span className="pm-meta">· {symbol.kind} · line {symbol.line}</span>
      </li>)}</ul>
    </details>}
  </>;
}

function FileLinks({ label, paths, inspect }: { label: string; paths: string[]; inspect: (target: Target) => void }) {
  return paths.length ? <details className="cg-links">
    <summary>{label} · {paths.length}</summary>
    <ul className="cg-list">{paths.map(path => <li key={path}>
      <button type="button" className="pm-entry" onClick={() => inspect({ type: 'file', path })}>{path}</button>
    </li>)}</ul>
  </details> : <p className="cx-note">No {label.toLowerCase()} in this snapshot.</p>;
}

function FileDetails({ file, inspect }: { file: CodeFileInspection; inspect: (target: Target) => void }) {
  const { path, layer, language, contentId } = file.file;
  return <>
    <p className="pm-meta">{layerNames[layer]} · {language === 'typescript' ? 'TypeScript' : 'JavaScript'}{file.test ? ' · test file' : ''} · <code title={contentId}>{contentId.slice(0, 12)}</code></p>
    <div className="pm-actions"><button type="button" className="btn btn-sm btn-ghost" onClick={() => showRailFile(path)}>Open working copy</button></div>
    {!!file.diagnostics && <p className="cx-note">{file.diagnostics} parser {file.diagnostics === 1 ? 'diagnostic' : 'diagnostics'}</p>}
    {!!file.unresolvedCalls.length && <details className="cg-links">
      <summary>Unresolved calls · {file.unresolvedCalls.length}</summary>
      <ul className="cg-list">{file.unresolvedCalls.map(({ line, column }, i) => <li key={`${line}:${column}:${i}`} className="pm-meta">Line {line}, column {column}</li>)}</ul>
    </details>}
    {file.imports.length ? <details className="cg-links">
      <summary>Dependencies · {file.imports.length}</summary>
      <ul className="cg-list">{file.imports.map((entry, i) => {
        const meta = `${entry.kind}${entry.typeOnly ? ' · type only' : ''}${entry.reexport ? ' · re-export' : ''} · line ${entry.line}`;
        const target = entry.target;
        return <li key={`${entry.specifier}:${entry.line}:${entry.column}:${i}`}>
          {target ? <button type="button" className="pm-entry" onClick={() => inspect({ type: 'file', path: target })}>
            <strong>{target}</strong><span>{entry.specifier} · {meta}</span>
          </button> : <div className="cg-meta-row"><strong>{entry.specifier}</strong> <span className="pm-meta">· {meta}</span></div>}
        </li>;
      })}</ul>
    </details> : <p className="cx-note">No dependencies in this snapshot.</p>}
    <FileLinks label="Importers" paths={file.importers} inspect={inspect} />
    {file.symbols.length > 0 && <details className="cg-links">
      <summary>Symbols · {file.symbols.length}</summary>
      <ul className="cg-list">{file.symbols.map(symbol => <li key={symbol.id}>
        <button type="button" className="pm-entry" onClick={() => inspect({ type: 'symbol', id: symbol.id, path, name: symbol.qualifiedName })}>
          <strong>{symbol.qualifiedName}</strong><span>{symbol.kind} · line {symbol.line}</span>
        </button>
      </li>)}</ul>
    </details>}
  </>;
}

function SymbolDetails({ symbol, inspect }: { symbol: CodeSymbolResult; inspect: (target: Target) => void }) {
  return <>
    <p className="pm-meta">{symbol.kind}{symbol.exported ? ' · exported' : ''}{symbol.visibility ? ` · ${symbol.visibility}` : ''} · {layerNames[symbol.layer]}</p>
    <p className="pm-meta">{symbol.path}:{symbol.line}:{symbol.column} · <code title={symbol.revision}>{symbol.revision.slice(0, 12)}</code></p>
    {symbol.signature && <pre className="cg-signature">{symbol.signature}</pre>}
    <div className="pm-actions">
      <button type="button" className="btn btn-sm" onClick={() => inspect({ type: 'file', path: symbol.path })}>Inspect file</button>
      <button type="button" className="btn btn-sm btn-ghost" onClick={() => showRailFile(symbol.path)}>Open working copy</button>
    </div>
  </>;
}

function LinkedMemories({ ids, sessionId, active, onOpen }: { ids: string[]; sessionId: string; active: boolean; onOpen: (id: string) => void }) {
  const load = useCallback(async () => {
    const entries = await Promise.allSettled(ids.slice(0, MEMORY_TITLE_LIMIT).map(async id => [id, await codebase.memory(sessionId, id)] as const));
    return new Map(entries.flatMap(entry => entry.status === 'fulfilled' && entry.value[1] ? [[entry.value[0], entry.value[1].memory.title]] : []));
  }, [ids, sessionId]);
  const titles = useGraphRequest(active && ids.length ? load : undefined);
  return <div className="cg-links">
    <h4>Linked memories</h4>
    {!ids.length && <p className="cx-note">No linked memories.</p>}
    {!!ids.length && <ul className="cg-list">{ids.map(id => {
      const title = titles?.value?.get(id);
      return <li key={id}>
        {title && <button type="button" className="pm-entry" onClick={() => onOpen(id)}><strong>{title}</strong></button>}
        <code className="cg-memory-id" title={id}>{id}</code>
      </li>;
    })}</ul>}
  </div>;
}

function ImpactExplorer({ sessionId, mode, active, expected, current, onUpdate, openNode, onMemory }: {
  sessionId: string; mode: CodeMode; active: boolean; expected: string; current: Target;
  onUpdate: () => void; openNode: (node: CodeNode) => void; onMemory: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [direction, setDirection] = useState<Direction>('both');
  const [depth, setDepth] = useState(2);
  const [kind, setKind] = useState<CodeRelationKind | ''>('');
  const [options, setOptions] = useState<CodeExplore>();
  const load = useCallback(async () => options && checkIndex(expected, await codebase.impact(sessionId, mode, options)), [expected, sessionId, mode, options]);
  const result = useGraphRequest(active && expanded && options ? load : undefined, 0, onUpdate);
  const impact = result?.value;

  function explore(event: FormEvent) {
    event.preventDefault();
    setOptions({ ...(current.type === 'file' ? { path: current.path } : { symbolId: current.id }), direction, depth, limit: 16,
      ...(kind ? { kinds: [kind] } : {}) });
  }

  return <details className="cg-links" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>Explore impact</summary>
    <form className="cg-impact-form" aria-label="Explore graph impact" onSubmit={explore}>
      <div className="cg-controls">
        <label>Direction <select className="cg-input" value={direction} onChange={event => setDirection(event.target.value as Direction)}>
          <option value="both">Both</option><option value="incoming">Incoming</option><option value="outgoing">Outgoing</option>
        </select></label>
        <label>Depth <select className="cg-input" value={depth} onChange={event => setDepth(Number(event.target.value))}>
          {Array.from({ length: CODE_DEPTH }, (_, i) => <option key={i + 1}>{i + 1}</option>)}
        </select></label>
        {current.type === 'symbol' && <label>Relationship <select className="cg-input" value={kind} onChange={event => setKind(event.target.value as CodeRelationKind | '')}>
          <option value="">All</option>{CODE_RELATIONS.map(value => <option value={value} key={value}>{readable(value)}</option>)}
        </select></label>}
      </div>
      <button type="submit" className="btn btn-sm">Find impact</button>
    </form>
    {options && !result && <p className="cx-note" role="status">Tracing relationships</p>}
    {result?.error && <p className="pm-error" role="alert">{result.error}</p>}
    {impact && <div className="cg-links">
      <p className="cx-note">Static analysis · {options?.direction} · up to {options?.depth} hops</p>
      {!!impact.unresolved && <p className="cx-note">{impact.unresolved} unresolved references may affect coverage.</p>}
      {impact.truncated && <p className="cx-note">Result limit reached.</p>}
      <ImpactPaths title="Relationship paths" paths={impact.paths} direction={options?.direction ?? 'both'} openNode={openNode} />
      <ImpactPaths title="Related tests" paths={impact.tests} direction={options?.direction ?? 'both'} openNode={openNode} />
      {!!impact.memoryIds.length && <LinkedMemories ids={impact.memoryIds} sessionId={sessionId} active={active} onOpen={onMemory} />}
    </div>}
  </details>;
}

function ImpactPaths({ title, paths, direction, openNode }: {
  title: string; paths: CodePath[]; direction: Direction; openNode: (node: CodeNode) => void;
}) {
  return <section className="cg-links" aria-label={title}>
    <h4>{title}</h4>
    {paths.length === 0 ? <p className="cx-note">None found.</p> : <ul className="cg-list">
      {paths.map((path, i) => <li className="cg-path" key={i}>
        <ol className="cg-list">
          {path.nodes.map((node, offset) => {
            const site = path.sites?.[offset - 1];
            const relationship = path.via[offset - 1];
            const hop = path.directions?.[offset - 1] ?? direction;
            const labels = hop === 'incoming' ? incomingRelations : hop === 'both' ? relationNames : undefined;
            const label = labels?.[relationship] ?? readable(relationship ?? '');
            const sitePath = hop === 'incoming' ? node.path : hop === 'outgoing' ? path.nodes[offset - 1]?.path : undefined;
            return <li key={`${node.id ?? node.path}:${offset}`}>
              {relationship && <span className="pm-meta">{label}{site && sitePath ? ` · ${sitePath}:${site.line}:${site.column}` : ''}</span>}
              <button type="button" className="pm-entry" onClick={() => openNode(node)}>
                <strong>{node.name ?? node.path}</strong>
                <span>{node.name && `${node.path} · `}{layerNames[node.layer]}</span>
              </button>
            </li>;
          })}
        </ol>
        {path.confidence === 'inferred' && <p className="cx-note">Inferred relationship</p>}
      </li>)}
    </ul>}
  </section>;
}
