import { useEffect, useId, useState, type FormEvent } from 'react';
import type { FailureDetail, FailureEdit, FailureMatch, FailureOverview, FailurePolicy } from '@shared/failures';
import { Icon } from '@/icons';
import { bridge } from '@/lib/bridge';
import './handover.css';
import './failures.css';

const label = (value: string) => value.replaceAll('_', ' ');

export function FailurePanel({ sessionId, active, revision }: { sessionId: string; active: boolean; revision?: number }) {
  const body = useId();
  const [expanded, setExpanded] = useState(false);
  const [overview, setOverview] = useState<FailureOverview>();
  const [selected, setSelected] = useState<string>();
  const [detail, setDetail] = useState<FailureDetail | null>();
  const [results, setResults] = useState<FailureMatch[]>();
  const [diagnostic, setDiagnostic] = useState('');
  const [file, setFile] = useState('');
  const [hypothesis, setHypothesis] = useState<string>();
  const [confirm, setConfirm] = useState<'delete' | 'clear'>();
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const visible = expanded && active;

  useEffect(() => {
    if (!visible) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = bridge.on(event => {
      if (event.type !== 'intelligence.updated' || event.sessionId !== sessionId) return;
      clearTimeout(timer);
      timer = setTimeout(() => setRefresh(value => value + 1), 120);
    });
    return () => { clearTimeout(timer); unsubscribe(); };
  }, [sessionId, visible]);

  useEffect(() => {
    if (!visible || busy) return;
    let current = true;
    bridge.call('failures.overview', { sessionId }).then(value => {
      if (current) { setOverview(value); setError(''); }
    }).catch(err => { if (current) { setOverview(undefined); setError((err as Error).message); } });
    return () => { current = false; };
  }, [sessionId, visible, refresh, revision, busy]);

  useEffect(() => {
    if (!visible || !selected || !overview?.policy.enabled || busy) return;
    let current = true;
    bridge.call('failures.detail', { sessionId, id: selected }).then(value => { if (current) setDetail(value); })
      .catch(err => { if (current) { setDetail(undefined); setError((err as Error).message); } });
    return () => { current = false; };
  }, [sessionId, selected, visible, overview?.policy.enabled, refresh, revision, busy]);

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await work(); } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  function select(id: string) {
    setDetail(undefined);
    setHypothesis(undefined);
    setConfirm(undefined);
    setSelected(id);
  }

  const configure = (policy: Partial<FailurePolicy>) => run(async () => {
    setOverview(await bridge.call('failures.configure', { sessionId, policy }));
    if (policy.enabled === false) { setSelected(undefined); setDetail(undefined); setResults(undefined); }
  });
  const edit = (change: FailureEdit) => selected && run(async () => {
    await bridge.call('failures.edit', { sessionId, id: selected, edit: change });
    if (change.action === 'delete') { setSelected(undefined); setDetail(undefined); }
    setHypothesis(undefined);
    setConfirm(undefined);
    setResults(undefined);
    setRefresh(value => value + 1);
  });
  const search = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (!diagnostic.trim() && !file.trim()) { setResults(undefined); return; }
      setResults(await bridge.call('failures.search', { sessionId, query: {
        ...(diagnostic.trim() ? { diagnostic: diagnostic.trim() } : {}), ...(file.trim() ? { files: [file.trim()] } : {}),
      } }));
    });
  };

  return <section className="cx-sec intelligent-handover failure-panel" aria-label="Engineering experience">
    <h3 className="ho-heading"><button type="button" className="ho-toggle" aria-expanded={expanded} aria-controls={body} onClick={() => setExpanded(value => !value)}>
      <Icon name="caret-right" size={13} /> Engineering experience
    </button></h3>
    {expanded && <div id={body} className="ho-body">
      {error && <div role="alert" className="cx-note">{error} <button type="button" className="ho-reference" onClick={() => setRefresh(value => value + 1)}>Retry</button></div>}
      {!overview && !error && <p className="cx-note" role="status">Loading engineering experience…</p>}
      {overview && !overview.policy.enabled && <><p className="cx-note">Failure learning is off for this project.</p>
        <button type="button" className="ho-reference ho-fit" disabled={busy} onClick={() => void configure({ enabled: true })}>Enable failure learning</button></>}
      {overview?.policy.enabled && <>
        {overview.advisory && <details className="ho-group"><summary>Delivered advisory · {overview.advisory.ids.length}</summary>
          <pre aria-label="Delivered engineering advisory" className="failure-advisory">{overview.advisory.text.trim()}</pre>
          {overview.advisory.ids.map(id => <button key={id} type="button" className="ho-reference" onClick={() => select(id)}>Inspect episode {id.slice(0, 8)}</button>)}
        </details>}
        <form className="ho-body" onSubmit={search}>
          <input type="search" className="ho-input" aria-label="Search failure diagnostics" placeholder="Diagnostic or test name" value={diagnostic} maxLength={260} onChange={event => setDiagnostic(event.target.value)} />
          <input type="text" className="ho-input" aria-label="Filter by project file" placeholder="project/file.ts" value={file} maxLength={300} onChange={event => setFile(event.target.value)} />
          <button className="ho-reference ho-fit" disabled={busy}>Search experience</button>
        </form>
        {!(results ?? overview.matches).length && <p className="cx-note">{results ? 'No matching episodes.' : 'No failure episodes captured yet.'}</p>}
        <ul className="ho-list">{(results ?? overview.matches).map(({ episode, via, applicability }) => <li key={episode.id}>
          <button type="button" className="ho-reference failure-diagnostic" aria-pressed={selected === episode.id} onClick={() => select(episode.id)}>{episode.signature.diagnostic}</button>
          <span className="cx-note">{label(episode.state)} · {episode.count} observation{episode.count === 1 ? '' : 's'} · {label(episode.signature.category)}</span>
          <span className="cx-note">{via !== 'recent' ? `${label(via)} match · ` : ''}{label(applicability)}{episode.recurrenceOf ? ' · recurrence' : ''}</span>
        </li>)}</ul>
        {selected && detail === undefined && <p className="cx-note" role="status">Loading failure evidence…</p>}
        {selected && detail === null && <p className="cx-note">This episode is unavailable in the current workspace.</p>}
        {detail && selected && <div className="ho-transfer" aria-label="Failure episode details">
          <h4>{detail.episode.signature.diagnostic}</h4>
          {detail.episode.hypothesis && <p>Diagnosis under review · {detail.episode.hypothesis}</p>}
          {detail.episode.lesson && !['archived', 'disputed'].includes(detail.episode.state) && <p>Historical approach · {detail.episode.lesson}</p>}
          {detail.episode.verification && <p className="cx-note">Verification {detail.episode.verification.evidenceId.slice(0, 12)} · {detail.episode.verification.commit.slice(0, 12) || 'commit unknown'}</p>}
          <ol className="ho-list" aria-label="Observations and attempts">{[
            ...detail.observations.map(row => ({ id: row.id, at: row.at, view: <><strong>{label(row.outcome)}{row.exitCode === undefined ? '' : ` · exit ${row.exitCode}`}</strong>
              <span className="cx-note">{row.source} · {row.provider} · {row.commit.slice(0, 12) || 'commit unknown'} · {row.environment}</span>
              <span className="cx-note">Session {row.sessionId} · item {row.itemId}</span>{row.files.length > 0 && <span>{row.files.join(', ')}</span>}</> })),
            ...detail.attempts.map(row => ({ id: row.id, at: row.at, view: <><strong>{label(row.outcome)} attempt · {row.description}</strong><span className="cx-note">{row.provider}{row.evidenceId ? ` · evidence ${row.evidenceId.slice(0, 12)}` : ''}</span></> })),
          ].sort((a, b) => a.at - b.at).map(row => <li key={row.id}><time className="cx-note" dateTime={new Date(row.at).toISOString()}>{new Date(row.at).toLocaleString()}</time>{row.view}</li>)}</ol>
          <div className="ho-row">
            <button type="button" className="ho-reference" onClick={() => setHypothesis(detail.episode.hypothesis ?? '')}>Correct diagnosis</button>
            <button type="button" className="ho-reference" onClick={() => void edit({ action: 'confirm' })}>Confirm resolution</button>
            <button type="button" className="ho-reference" onClick={() => void edit({ action: 'dispute' })}>Dispute</button>
            <button type="button" className="ho-reference" onClick={() => void edit({ action: 'archive' })}>Archive</button>
            <button type="button" className="ho-reference" onClick={() => setConfirm('delete')}>Delete episode</button>
          </div>
          {hypothesis !== undefined && <form className="ho-body" onSubmit={event => { event.preventDefault(); void edit({ action: 'correct', hypothesis }); }}>
            <textarea className="ho-input" aria-label="Corrected hypothesis" maxLength={360} required value={hypothesis} onChange={event => setHypothesis(event.target.value)} />
            <button className="ho-reference ho-fit" disabled={busy}>Save correction</button>
          </form>}
        </div>}
        <details className="ho-group"><summary>Failure learning settings</summary><fieldset className="ho-settings" disabled={busy}>
          <label><input type="checkbox" checked={overview.policy.capture} onChange={event => void configure({ capture: event.target.checked })} /> Capture settled command outcomes</label>
          <label><input type="checkbox" checked={overview.policy.advisories} onChange={event => void configure({ advisories: event.target.checked })} /> Add relevant historical advisories to local prompts</label>
          <button type="button" className="ho-reference ho-fit" onClick={() => void configure({ enabled: false })}>Disable failure learning</button>
          <button type="button" className="ho-reference ho-fit" onClick={() => setConfirm('clear')}>Clear project experience</button>
        </fieldset></details>
        {confirm && <div className="ho-transfer" role="alert" aria-label="Confirm failure deletion">
          <p>{confirm === 'clear' ? 'Clear engineering experience for every worktree in this project?' : 'Delete this episode and its observed evidence?'}</p>
          <div className="ho-row"><button type="button" className="ho-reference" disabled={busy} onClick={() => confirm === 'delete' ? void edit({ action: 'delete' }) : void run(async () => {
            await bridge.call('failures.clear', { sessionId, confirm: true });
            setSelected(undefined); setDetail(undefined); setResults(undefined); setConfirm(undefined); setRefresh(value => value + 1);
          })}>Confirm deletion</button><button type="button" className="ho-reference" onClick={() => setConfirm(undefined)}>Cancel</button></div>
        </div>}
      </>}
    </div>}
  </section>;
}
