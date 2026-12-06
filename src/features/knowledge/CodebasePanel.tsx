import { useEffect, useId, useRef, useState } from 'react';
import type { CodeFileView, CodeIndexStatus, CodeSymbolMatch } from '@shared/codebase';
import { Icon } from '@/icons';
import { bridge } from '@/lib/bridge';
import { Modal } from '@/ui';
import './codebase.css';

const SEARCH_LIMIT = 24;
const MEMORY_TITLE_LIMIT = 8;
const shortCommit = (commit: string) => commit.slice(0, 12);

type Search = { commit: string; query: string; matches: CodeSymbolMatch[]; error?: string };
type FileDetail = { commit: string; path: string; file?: CodeFileView | null; titles?: Record<string, string>; error?: string };

export function CodebasePanel({ sessionId, active, gitRevision }: {
  sessionId: string; active: boolean; gitRevision?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const [status, setStatus] = useState<CodeIndexStatus>();
  const [statusError, setStatusError] = useState('');
  const [checking, setChecking] = useState(false);
  const [revision, setRevision] = useState(0);
  const [operation, setOperation] = useState<'build' | 'clear'>();
  const [actionError, setActionError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<Search>();
  const [selected, setSelected] = useState<{ commit: string; path: string }>();
  const [detail, setDetail] = useState<FileDetail>();
  const mutating = useRef(false);
  const contentId = useId();
  const fileId = useId();
  const visible = active && expanded;
  const index = status?.state === 'ready' || status?.state === 'stale' ? status.index : undefined;
  const readyCommit = status?.state === 'ready' && !statusError && !operation ? status.index.commit : undefined;
  const currentCommit = status && 'currentCommit' in status ? status.currentCommit : undefined;
  const requested = query.trim();
  const searchView = search?.commit === readyCommit && search?.query === requested ? search : undefined;
  const selection = selected?.commit === readyCommit ? selected : undefined;
  const filePath = selection?.path;
  const fileView = detail?.commit === readyCommit && detail?.path === filePath ? detail : undefined;

  useEffect(() => {
    if (!visible) return;
    const refresh = () => setRevision(value => value + 1);
    const off = bridge.on(event => {
      if (event.type === 'intelligence.updated' && event.sessionId === sessionId) refresh();
    });
    window.addEventListener('focus', refresh);
    return () => {
      off();
      window.removeEventListener('focus', refresh);
    };
  }, [visible, sessionId]);

  useEffect(() => {
    if (!visible || operation) return;
    let current = true;
    setChecking(true);
    bridge.call('codebase.status', { sessionId }).then(result => {
      if (!current || mutating.current) return;
      setStatus(result);
      setStatusError('');
    }).catch((error: Error) => {
      if (current && !mutating.current) setStatusError(error.message);
    }).finally(() => {
      if (current) setChecking(false);
    });
    return () => { current = false; };
  }, [visible, operation, sessionId, gitRevision, revision]);

  useEffect(() => {
    if (!visible || !readyCommit || !requested) return;
    let current = true;
    const timer = setTimeout(() => {
      bridge.call('codebase.search', { sessionId, query: requested, limit: SEARCH_LIMIT }).then(result => {
        if (!current || mutating.current) return;
        if (result.index.commit !== readyCommit) {
          setRevision(value => value + 1);
          return;
        }
        setSearch({ commit: readyCommit, query: requested, matches: result.matches });
      }).catch((error: Error) => {
        if (!current || mutating.current) return;
        setSearch({ commit: readyCommit, query: requested, matches: [], error: error.message });
        setRevision(value => value + 1);
      });
    }, 200);
    return () => { current = false; clearTimeout(timer); };
  }, [visible, readyCommit, requested, sessionId]);

  useEffect(() => {
    if (!visible || !readyCommit || !filePath) return;
    let current = true;
    bridge.call('codebase.file', { sessionId, path: filePath }).then(async result => {
      if (!current || mutating.current) return;
      if (result.index.commit !== readyCommit) {
        setRevision(value => value + 1);
        return;
      }
      const view = { commit: readyCommit, path: filePath, file: result.file };
      setDetail(view);
      if (!result.file?.memoryIds.length) return;
      const links = await Promise.allSettled(result.file.memoryIds.slice(0, MEMORY_TITLE_LIMIT).map(async id => {
        const memory = await bridge.call('intelligence.detail', { sessionId, id });
        return [id, memory?.memory.title] as const;
      }));
      if (!current || mutating.current) return;
      const titles: Record<string, string> = {};
      for (const link of links) {
        if (link.status === 'fulfilled' && link.value[1]) titles[link.value[0]] = link.value[1];
      }
      setDetail({ ...view, titles });
    }).catch((error: Error) => {
      if (!current || mutating.current) return;
      setDetail({ commit: readyCommit, path: filePath, error: error.message });
      setRevision(value => value + 1);
    });
    return () => { current = false; };
  }, [visible, readyCommit, selection, filePath, sessionId]);

  async function change(kind: 'build' | 'clear') {
    if (mutating.current) return;
    mutating.current = true;
    setOperation(kind);
    setActionError('');
    setSearch(undefined);
    setSelected(undefined);
    setDetail(undefined);
    try {
      const next = kind === 'build'
        ? await bridge.call('codebase.build', { sessionId })
        : await bridge.call('codebase.clear', { sessionId, confirm: true });
      setStatus(next);
      setStatusError('');
      if (kind === 'clear' && next.state === 'not-indexed') setQuery('');
      setConfirm(false);
    } catch (error) {
      setActionError((error as Error).message);
    } finally {
      mutating.current = false;
      setOperation(undefined);
    }
  }

  function inspect(path: string) {
    if (!readyCommit || mutating.current) return;
    setDetail(undefined);
    setSelected({ commit: readyCommit, path });
  }

  return (
    <section className="cx-sec codebase-graph" aria-label="Codebase graph">
      <h3 className="cg-heading">
        <button type="button" className="cg-toggle" aria-expanded={expanded} aria-controls={expanded ? contentId : undefined} onClick={() => setExpanded(value => !value)}>
          <Icon name="caret-right" size={12} />
          Codebase graph
        </button>
      </h3>
      {expanded && <div className="cg-body" id={contentId} aria-busy={checking || !!operation}>
        {!confirm && actionError && <p className="pm-error" role="alert">{actionError}</p>}
        {!status && !statusError && <p className="cx-note" role="status">Checking codebase graph</p>}
        {statusError && <>
          <p className="pm-error" role="alert">{statusError}</p>
          <button type="button" className="btn btn-sm" disabled={checking} onClick={() => setRevision(value => value + 1)}>Retry</button>
        </>}
        {!statusError && status?.state === 'disabled' && <p className="cx-note">Enable Project memory to build this graph.</p>}
        {!statusError && status?.state === 'unavailable' && <>
          <p className="pm-error" role="alert">{status.error}</p>
          <button type="button" className="btn btn-sm" disabled={checking} onClick={() => setRevision(value => value + 1)}>Retry</button>
        </>}
        {!statusError && status?.state === 'not-indexed' && <p className="cx-note">
          {currentCommit ? <>Index committed TypeScript symbols and file relationships at <code title={currentCommit}>{shortCommit(currentCommit)}</code>.</> : 'Open a project at a Git commit to build the codebase graph.'}
        </p>}
        {!statusError && index && <div className="cg-provenance">
          <p className="cx-note">{index.files} {index.files === 1 ? 'file' : 'files'} · {index.symbols} {index.symbols === 1 ? 'symbol' : 'symbols'}</p>
          <p className="cx-note">Indexed commit <code title={index.commit}>{shortCommit(index.commit)}</code> · <time dateTime={new Date(index.indexedAt).toISOString()}>{new Date(index.indexedAt).toLocaleString()}</time></p>
        </div>}
        {!statusError && status?.state === 'stale' && <p className="cx-note" role="status">
          Current commit <code title={status.currentCommit}>{shortCommit(status.currentCommit)}</code>. Refresh the graph to browse this revision.
        </p>}
        {!statusError && currentCommit && status?.state !== 'disabled' && <div className="pm-actions">
          <button type="button" className="btn btn-sm" disabled={!!operation || checking} onClick={() => void change('build')}>
            {operation === 'build' ? 'Building graph…' : index ? 'Refresh graph' : 'Build graph'}
          </button>
          {index && <button type="button" className="btn btn-sm btn-ghost" disabled={!!operation || checking} onClick={() => { setActionError(''); setConfirm(true); }}>
            Clear graph
          </button>}
        </div>}
        {readyCommit && <>
          <input className="cg-search" aria-label="Search codebase symbols" type="search" maxLength={80} placeholder="Search symbols" value={query} onChange={event => setQuery(event.target.value)} />
          {requested && !searchView && <p className="cx-note" role="status">Searching symbols</p>}
          {searchView?.error && <p className="pm-error" role="alert">{searchView.error}</p>}
          {searchView && !searchView.error && searchView.matches.length === 0 && <p className="cx-note">No matching symbols.</p>}
          {!!searchView?.matches.length && <ul className="cg-list" aria-label="Symbol matches">
            {searchView.matches.map((match, i) => <li key={`${match.path}:${match.line}:${match.name}:${i}`}>
              <button type="button" className="pm-entry" aria-controls={filePath === match.path ? fileId : undefined} onClick={() => inspect(match.path)}>
                <strong>{match.name}</strong>
                <span>{match.kind}{match.exported ? ' · exported' : ''}</span>
                <span className="pm-meta">{match.path}:{match.line}</span>
              </button>
            </li>)}
          </ul>}
          {filePath && <section className="pm-detail" id={fileId} aria-label="Indexed file details">
            <header className="pm-head">
              <strong>{filePath}</strong>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSelected(undefined)}>Close</button>
            </header>
            {!fileView && <p className="cx-note" role="status">Reading file relationships</p>}
            {fileView?.error && <p className="pm-error" role="alert">{fileView.error}</p>}
            {fileView?.file === null && <p className="cx-note">This file is outside the indexed graph.</p>}
            {fileView?.file && <>
              <FileLinks label="Dependencies" files={fileView.file.dependencies} inspect={inspect} />
              <FileLinks label="Importers" files={fileView.file.importers} inspect={inspect} />
              {!!fileView.file.symbols.length && <details className="cg-links">
                <summary>Symbols · {fileView.file.symbols.length}</summary>
                <ul className="cg-list">{fileView.file.symbols.map((symbol, i) => <li key={`${symbol.line}:${symbol.name}:${i}`}>
                  {symbol.name} <span className="pm-meta">· {symbol.kind} · line {symbol.line}</span>
                </li>)}</ul>
              </details>}
              <div className="cg-links">
                <h4>Linked memories</h4>
                {!fileView.file.memoryIds.length && <p className="cx-note">No linked memories.</p>}
                {!!fileView.file.memoryIds.length && <ul className="cg-list">{fileView.file.memoryIds.map(id => <li key={id}>
                  {fileView.titles?.[id] && <strong>{fileView.titles[id]}</strong>}
                  <code className="cg-memory-id">{id}</code>
                </li>)}</ul>}
              </div>
            </>}
          </section>}
        </>}
      </div>}
      <Modal open={visible && confirm} onOpenChange={open => { if (!open && !operation) setConfirm(false); }}
        title="Clear codebase graph?"
        description="This removes indexed symbols and file relationships for this branch and worktree."
        width={400}
        footer={<>
          <button type="button" className="btn btn-ghost" disabled={!!operation} onClick={() => setConfirm(false)}>Cancel</button>
          <button type="button" className="btn btn-danger" disabled={!!operation} onClick={() => void change('clear')}>
            {operation === 'clear' ? 'Clearing graph…' : 'Clear graph'}
          </button>
        </>}>
        {confirm && actionError && <p className="pm-error" role="alert">{actionError}</p>}
      </Modal>
    </section>
  );
}

function FileLinks({ label, files, inspect }: { label: string; files: string[]; inspect: (path: string) => void }) {
  if (!files.length) return <div className="cg-links">
    <h4>{label}</h4>
    <p className="cx-note">None in this revision.</p>
  </div>;
  return <details className="cg-links">
    <summary>{label} · {files.length}</summary>
    <ul className="cg-list">{files.map(path => <li key={path}>
      <button type="button" className="pm-entry" onClick={() => inspect(path)}>{path}</button>
    </li>)}</ul>
  </details>;
}
