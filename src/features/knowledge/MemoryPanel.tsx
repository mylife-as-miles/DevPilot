import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  MEMORY_KINDS, type MemoryDetail, type MemoryKind, type MemoryMatch, type MemoryPolicy,
  type MemoryScope, type MemoryStatus, type ProjectMemory,
} from '@shared/intelligence';
import { bridge } from '@/lib/bridge';
import { Modal } from '@/ui';
import { CodeMemoryFreshness } from './CodeGraphProvenance';
import './memory.css';

const label = (value: string) => value.replaceAll('_', ' ');
const when = (time: number) => new Date(time).toLocaleString();
const agent = (id: string) => ({ claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode', user: 'You', demo: 'Demo' }[id] ?? id);

type Edit = { id?: string; kind: MemoryKind; scope: MemoryScope; title: string; content: string; files: string };
type Confirm = { action: 'clear' } | { action: 'forget'; id: string };

export function MemoryPanel({ sessionId, active, settled, requestedMemory }: {
  sessionId: string; active: boolean; settled?: number; requestedMemory?: { id: string };
}) {
  const [status, setStatus] = useState<MemoryStatus>();
  const [rows, setRows] = useState<MemoryMatch[]>();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<MemoryKind | ''>('');
  const [provider, setProvider] = useState('');
  const [inactive, setInactive] = useState(false);
  const [detail, setDetail] = useState<MemoryDetail | null>(null);
  const [edit, setEdit] = useState<Edit>();
  const [confirm, setConfirm] = useState<Confirm>();
  const [settings, setSettings] = useState(false);
  const [deliveredOnly, setDeliveredOnly] = useState(false);
  const [error, setError] = useState('');
  const [listError, setListError] = useState('');
  const [statusError, setStatusError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const mutating = useRef(false);
  const openedRequest = useRef<typeof requestedMemory>(undefined);
  const detailRef = useRef<HTMLElement>(null);
  const detailId = useId();
  const loaded = status?.status === 'ready' && !statusError;
  const deliveryIds = status?.delivery?.ids;
  const showDelivered = deliveredOnly && !!deliveryIds?.length;
  const selectedDelivery = showDelivered ? deliveryIds : undefined;
  const selectedProvider = status?.providers.includes(provider) ? provider : '';

  const refresh = useCallback(() => setRevision(i => i + 1), []);
  useEffect(() => {
    if (!active) return;
    return bridge.on(event => {
      if (event.type === 'intelligence.updated' && event.sessionId === sessionId) refresh();
    });
  }, [active, refresh, sessionId]);

  useEffect(() => {
    if (!active || busy) return;
    let live = true;
    bridge.call('intelligence.status', { sessionId })
      .then(value => {
        if (!live || mutating.current) return;
        setStatus(value);
        setStatusError('');
      })
      .catch(err => { if (live && !mutating.current) setStatusError(String(err.message ?? err)); });
    return () => { live = false; };
  }, [sessionId, active, busy, revision, settled]);

  useEffect(() => {
    if (!active || busy || !loaded) return;
    let live = true;
    const timer = setTimeout(() => {
      const request = selectedDelivery ? Promise.all(selectedDelivery.map(id => bridge.call('intelligence.detail', { sessionId, id })))
        .then(details => details.flatMap(entry => entry ? [{ ...entry.memory, relevance: 0, via: 'recent' as const }] : []))
        : bridge.call('intelligence.search', {
          sessionId, search: { query: search, kinds: category ? [category] : undefined, provider: selectedProvider || undefined, includeInactive: inactive },
        });
      request.then(value => {
        if (!live || mutating.current) return;
        setRows(value);
        setListError('');
      }).catch(err => {
        if (!live || mutating.current) return;
        setRows(undefined);
        setListError(String(err.message ?? err));
      });
    }, search ? 220 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [active, busy, loaded, sessionId, search, category, selectedProvider, inactive, revision, settled, selectedDelivery]);

  const selectedId = detail?.memory.id;
  useEffect(() => {
    if (active && loaded && selectedId) detailRef.current?.scrollIntoView({ block: 'nearest' });
  }, [active, loaded, selectedId]);

  const action = useCallback(async (run: () => Promise<unknown>, reload = true) => {
    if (mutating.current) return;
    mutating.current = true;
    setBusy(true);
    setError('');
    try { await run(); if (reload) refresh(); }
    catch (err) { setError((err as Error).message); }
    finally {
      mutating.current = false;
      setBusy(false);
    }
  }, [refresh]);

  function configure(policy: Partial<MemoryPolicy>) {
    return action(async () => {
      const next = await bridge.call('intelligence.policy', { sessionId, policy });
      setStatus(next);
      setStatusError('');
      if (!next.policy.enabled) {
        setRows(undefined);
        setDetail(null);
        setEdit(undefined);
        setDeliveredOnly(false);
        setListError('');
      }
    });
  }

  const open = useCallback((id: string) => action(async () => {
    const value = await bridge.call('intelligence.detail', { sessionId, id });
    setDetail(value);
    if (!value) throw new Error('This memory is no longer available.');
  }, false), [action, sessionId]);

  useEffect(() => {
    if (!active || !loaded || busy || !requestedMemory || openedRequest.current === requestedMemory) return;
    openedRequest.current = requestedMemory;
    if (selectedId === requestedMemory.id) detailRef.current?.scrollIntoView({ block: 'nearest' });
    else void open(requestedMemory.id);
  }, [active, loaded, busy, requestedMemory, selectedId, open]);

  function editOf(memory?: ProjectMemory) {
    setEdit(memory
      ? { id: memory.id, title: memory.title, content: memory.content, kind: memory.kind, scope: memory.scope, files: memory.files.join(', ') }
      : { title: '', content: '', kind: 'technical_constraint', scope: 'project', files: '' });
  }

  return (
    <section className="cx-sec project-memory" aria-label="Project memory">
      <header className="pm-head">
        <h3>Project memory</h3>
        {status?.policy.enabled && <button className="btn btn-sm btn-ghost" onClick={() => setSettings(value => !value)} aria-expanded={settings}>Settings</button>}
      </header>
      {error && <p className="pm-error" role="alert">{error}</p>}
      {!status && !statusError && <p role="status" className="cx-note">Checking project memory</p>}
      {statusError && <>
        <p className="pm-error" role="alert">{statusError}</p>
        <button className="btn btn-sm" onClick={refresh}>Retry</button>
      </>}
      {!statusError && status?.status === 'disabled' && (
        status.project ? <>
          <p className="cx-note">Save local project knowledge and share it across coding agents and accounts in {status.project}.</p>
          <button className="btn btn-sm" disabled={busy} onClick={() => void configure({ enabled: true })}>Enable project memory</button>
        </> : <p className="cx-note">Open a session in a project folder to use memory.</p>
      )}
      {!statusError && status?.status === 'unavailable' && <>
        <p className="pm-error" role="status">{status.error ?? 'Project memory is unavailable.'}</p>
        <button className="btn btn-sm" onClick={refresh}>Retry</button>
      </>}
      {settings && status?.policy.enabled && <div className="pm-settings">
        <label><input type="checkbox" checked={status.policy.capture} disabled={busy} onChange={e => void configure({ capture: e.target.checked })} /> Save structured turn observations</label>
        <label><input type="checkbox" checked={status.policy.context} disabled={busy} onChange={e => void configure({ context: e.target.checked })} /> Retrieve memory for new tasks</label>
        <label>Maximum memories <select value={status.policy.maxMemories} disabled={busy} onChange={e => void configure({ maxMemories: Number(e.target.value) })}>
          {[4, 8, 12].map(n => <option key={n}>{n}</option>)}
        </select></label>
        <label>Context byte limit <select value={status.policy.contextChars} disabled={busy} onChange={e => void configure({ contextChars: Number(e.target.value) })}>
          {[3000, 6500, 8000].map(n => <option key={n}>{n}</option>)}
        </select></label>
        <div className="pm-actions">
          <button className="btn btn-sm" disabled={busy} onClick={() => void configure({ enabled: false })}>Disable</button>
          <button className="btn btn-sm btn-ghost" disabled={!loaded || busy} onClick={() => setConfirm({ action: 'clear' })}>Clear project memory</button>
        </div>
      </div>}
      {loaded && status && <>
        <p className="cx-note" role="status">
          {status.total} saved · RelateDB {status.version}
          {status.lastOperation && <><br />Last database operation <time dateTime={new Date(status.lastOperation).toISOString()}>{when(status.lastOperation)}</time></>}
        </p>
        {status.delivery?.unavailable && <p className="cx-note">Memory was unavailable for the last task.</p>}
        {!!deliveryIds?.length && <button className="btn btn-sm btn-ghost" aria-pressed={showDelivered} onClick={() => setDeliveredOnly(value => !value)}>
          {showDelivered ? 'Show all memories' : `Project memory · ${deliveryIds.length} relevant ${deliveryIds.length === 1 ? 'memory' : 'memories'}`}
        </button>}
        {!showDelivered && <div className="pm-filter">
          <input aria-label="Search project memory" type="search" placeholder="Search project memory" maxLength={600} value={search} onChange={e => setSearch(e.target.value)} />
          <div className="pm-actions">
            <select aria-label="Memory category" value={category} onChange={e => setCategory(e.target.value as MemoryKind | '')}>
              <option value="">All categories</option>
              {MEMORY_KINDS.map(kind => <option value={kind} key={kind}>{label(kind)}</option>)}
            </select>
            <select aria-label="Contributing agent" value={selectedProvider} onChange={e => setProvider(e.target.value)}>
              <option value="">All contributors</option>
              {status.providers.map(id => <option value={id} key={id}>{agent(id)}</option>)}
            </select>
          </div>
          <label><input type="checkbox" checked={inactive} onChange={e => setInactive(e.target.checked)} /> Include archived and superseded</label>
        </div>}
        <button className="btn btn-sm" disabled={busy} onClick={() => editOf()}>Add memory</button>
        {listError && <>
          <p className="pm-error" role="alert">{listError}</p>
          <button className="btn btn-sm" onClick={refresh}>Retry search</button>
        </>}
        {!rows && !listError && <p className="cx-note" role="status">Reading memories</p>}
        {rows?.length === 0 && <p className="cx-note">{search || category || selectedProvider || showDelivered ? 'No matching memories.' : 'This project has no saved memories.'}</p>}
        {!!rows?.length && <ul className="pm-list">
          {rows.map(row => <li key={row.id}>
            <button className="pm-entry" disabled={busy} aria-controls={selectedId === row.id ? detailId : undefined} aria-expanded={selectedId === row.id}
              onClick={() => selectedId === row.id ? setDetail(null) : void open(row.id)}>
              <strong>{row.title}</strong>
              <span>{row.content.slice(0, 160)}</span>
              <span className="pm-meta">{label(row.kind)} · {agent(row.provider)} · {label(row.verification)}</span>
              <span className="pm-meta">{row.scope === 'project' ? 'Project-wide' : `${row.scope} · ${row.branch}`} · {new Date(row.createdAt).toLocaleDateString()}</span>
              {!!row.files.length && <span className="pm-meta">{row.files.slice(0, 3).join(', ')}</span>}
            </button>
          </li>)}
        </ul>}
      </>}
      {loaded && detail && <section className="pm-detail" ref={detailRef} id={detailId} aria-label="Memory details">
        <header className="pm-head"><strong>{detail.memory.title}</strong><button className="btn btn-sm btn-ghost" onClick={() => setDetail(null)}>Close</button></header>
        <p className="pm-content">{detail.memory.content}</p>
        <p className="pm-meta">{label(detail.memory.verification)} · {detail.memory.lifecycle} · {detail.memory.scope}</p>
        {!!detail.memory.files.length && <p className="pm-meta">{detail.memory.files.join(', ')}</p>}
        <h4>Evidence</h4>
        <ul className="pm-evidence">
          {detail.evidence.map(item => <li key={item.id}>
            <strong>{agent(item.provider)}{item.model ? ' · ' + item.model : ''}</strong>
            <span>{when(item.timestamp)} · {label(item.verification)}</span>
            <span>Session {item.sessionId} {item.parentSessionId && `· Delegated by ${item.parentSessionId}`}</span>
            {item.taskId && <span>Task {item.taskId}</span>}
            {item.itemId && <span>Timeline item {item.itemId}</span>}
            {item.branch && <span>{item.branch} {item.commitSha && `· ${item.commitSha.slice(0, 12)}`}</span>}
          </li>)}
        </ul>
        {!!detail.memory.files.length && detail.evidence.some(item => item.commitSha) && <CodeMemoryFreshness key={detail.memory.id} sessionId={sessionId} id={detail.memory.id} active={active} />}
        {!!detail.related.length && <div className="pm-actions">{detail.related.map(related => <button key={related.relation + related.id} className="btn btn-sm btn-ghost" onClick={() => void open(related.id)}>{related.relation} · {related.title}</button>)}</div>}
        <div className="pm-actions">
          {detail.memory.lifecycle === 'active' && <>
            {(['confirm', 'dispute', 'archive'] as const).map(change => <button className="btn btn-sm" key={change} disabled={busy} onClick={() => void action(async () => {
              await bridge.call('intelligence.change', { sessionId, id: detail.memory.id, action: change });
              setDetail(await bridge.call('intelligence.detail', { sessionId, id: detail.memory.id }));
            })}>{change[0].toUpperCase() + change.slice(1)}</button>)}
            <button className="btn btn-sm" disabled={busy} onClick={() => editOf(detail.memory)}>Correct</button>
          </>}
          <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => setConfirm({ action: 'forget', id: detail.memory.id })}>Delete</button>
        </div>
      </section>}
      {loaded && edit && <form className="pm-detail" aria-label={edit.id ? 'Correct memory' : 'Add memory'} onSubmit={event => {
        event.preventDefault();
        void action(async () => {
          const { id, files, ...memory } = edit;
          const result = await bridge.call('intelligence.save', { sessionId, replaces: id, memory: {
            ...memory, relatedFiles: files.split(',').map(v => v.trim()).filter(Boolean),
          } });
          setEdit(undefined);
          setDetail(await bridge.call('intelligence.detail', { sessionId, id: result.id }));
        });
      }}>
        <label>Title <input value={edit.title} required maxLength={160} onChange={e => setEdit({ ...edit, title: e.target.value })} /></label>
        <label>Memory <textarea value={edit.content} required maxLength={1600} onChange={e => setEdit({ ...edit, content: e.target.value })} /></label>
        <label>Category <select value={edit.kind} onChange={e => setEdit({ ...edit, kind: e.target.value as MemoryKind })}>
          {MEMORY_KINDS.map(kind => <option key={kind} value={kind}>{label(kind)}</option>)}
        </select></label>
        <label>Applicability <select value={edit.scope} disabled={!!edit.id} onChange={e => setEdit({ ...edit, scope: e.target.value as MemoryScope })}>
          <option value="project">Project-wide</option><option value="branch">This branch</option><option value="worktree">This worktree</option>
        </select></label>
        <label>Files, separated by commas <input value={edit.files} onChange={e => setEdit({ ...edit, files: e.target.value })} /></label>
        <div className="pm-actions">
          <button className="btn btn-sm" disabled={busy}>Save memory</button>
          <button className="btn btn-sm btn-ghost" type="button" onClick={() => setEdit(undefined)}>Cancel</button>
        </div>
      </form>}
      <Modal open={active && !!confirm} onOpenChange={open => { if (!open && !busy) setConfirm(undefined); }}
        title={confirm?.action === 'clear' ? 'Clear project memory?' : 'Delete this memory?'}
        description={confirm?.action === 'clear' ? 'This removes saved project memories across every branch and worktree.' : 'This removes the selected fact and its evidence from project memory.'}
        width={400}
        footer={<>
          <button className="btn btn-ghost" disabled={busy} onClick={() => setConfirm(undefined)}>Cancel</button>
          <button className="btn btn-danger" disabled={busy || !confirm} onClick={() => {
            if (!confirm) return;
            void action(async () => {
              if (confirm.action === 'clear') await bridge.call('intelligence.clear', { sessionId, confirm: true });
              else await bridge.call('intelligence.change', { sessionId, id: confirm.id, action: 'forget' });
              setConfirm(undefined);
              setDetail(null);
              setRows(undefined);
              setDeliveredOnly(false);
            });
          }}>{confirm?.action === 'clear' ? 'Clear saved memories' : 'Delete memory'}</button>
        </>}>
        {error && confirm && <p className="pm-error" role="alert">{error}</p>}
      </Modal>
    </section>
  );
}
