import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { CodeIndexSummary } from '@shared/codebase';
import type { CodeIndexPolicy, CodeMode, CodeProductionStatus, CodeProgress } from '@shared/code-intelligence';
import { Icon } from '@/icons';
import { bridge } from '@/lib/bridge';
import { Modal } from '@/ui';
import { codebase, hasGeneration, indexIdentity } from './codebase-client';
import { CodeGraphExplorer } from './CodeGraphExplorer';
import { CodeContextIndicator } from './CodeGraphProvenance';
import './codebase.css';

const modeNames: Record<CodeMode, string> = { committed: 'Committed', effective: 'Working tree' };
const shortCommit = (commit: string) => commit.slice(0, 12);
const stageNames: Record<CodeProgress['stage'], string> = {
  discovering: 'Discovering source files', analyzing: 'Analyzing source files', publishing: 'Publishing graph',
};

type StatusView = { mode: CodeMode; status?: CodeProductionStatus; error?: string };
type GraphOperation = 'build' | 'clear' | 'configure';

function useCodeStatus(sessionId: string, mode: CodeMode, visible: boolean, gitRevision?: number) {
  const [view, setView] = useState<StatusView>();
  const [checking, setChecking] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const reload = useCallback(() => setRefresh(value => value + 1), []);

  useEffect(() => {
    if (!visible) return;
    let disposed = false;
    let pending = false;
    let queued = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function load() {
      timer = undefined;
      if (pending) { queued = true; return; }
      pending = true;
      setChecking(true);
      try {
        const status = await codebase.status(sessionId, mode);
        if (!disposed) setView({ mode, status });
      } catch (error) {
        if (!disposed) setView({ mode, error: (error as Error).message });
      } finally {
        pending = false;
        if (!disposed) {
          setChecking(false);
          if (queued) { queued = false; schedule(); }
        }
      }
    }

    function schedule() {
      timer ??= setTimeout(() => void load(), 140);
    }

    const off = bridge.on(event => {
      if (event.type === 'intelligence.updated' && event.sessionId === sessionId) schedule();
    });
    const offStatus = bridge.onStatus(state => { if (state === 'open') schedule(); });
    window.addEventListener('focus', schedule);
    void load();
    return () => {
      disposed = true;
      clearTimeout(timer);
      off();
      offStatus();
      window.removeEventListener('focus', schedule);
    };
  }, [sessionId, mode, visible, gitRevision, refresh]);

  return { view: view?.mode === mode ? view : undefined, checking, reload };
}

export function CodebasePanel({ sessionId, active, gitRevision, onMemory }: {
  sessionId: string;
  active: boolean;
  gitRevision?: number;
  onMemory: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [mode, setMode] = useState<CodeMode>('committed');
  const [operation, setOperation] = useState<GraphOperation>();
  const [cancelPending, setCancelPending] = useState(false);
  const [actionError, setActionError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const operationRef = useRef<GraphOperation>(undefined);
  const cancellingRef = useRef(false);
  const contentId = useId();
  const visible = active && expanded;
  const { view, checking, reload } = useCodeStatus(sessionId, mode, visible, gitRevision);
  const status = view?.status;
  const index = status?.state === 'ready' || status?.state === 'stale' ? status.index : undefined;
  const currentCommit = status && 'currentCommit' in status ? status.currentCommit : undefined;
  const scanRunning = operation === 'build' || !!status?.progress;
  const readyIndex = status?.state === 'ready' && operation !== 'clear' && operation !== 'configure' ? status.index : undefined;
  const clearBusy = operation === 'clear';

  async function change(kind: GraphOperation, policy?: CodeIndexPolicy) {
    if (operationRef.current || cancellingRef.current) return;
    operationRef.current = kind;
    setOperation(kind);
    setActionError('');
    try {
      switch (kind) {
        case 'build': await codebase.build(sessionId, mode); break;
        case 'clear':
          await codebase.clear(sessionId, mode);
          setConfirm(false);
          break;
        case 'configure':
          if (policy) await codebase.configure(sessionId, policy);
          break;
      }
    } catch (error) {
      setActionError((error as Error).message);
    } finally {
      operationRef.current = undefined;
      setOperation(undefined);
      reload();
    }
  }

  async function cancel() {
    if (cancellingRef.current) return;
    cancellingRef.current = true;
    setCancelPending(true);
    setActionError('');
    try {
      await codebase.cancel(sessionId);
    } catch (error) {
      setActionError((error as Error).message);
    } finally {
      cancellingRef.current = false;
      setCancelPending(false);
      reload();
    }
  }

  return (
    <section className="cx-sec codebase-graph" aria-label="Codebase graph">
      <h3 className="cg-heading">
        <button type="button" className="cg-toggle" aria-expanded={expanded} aria-controls={expanded ? contentId : undefined} onClick={() => setExpanded(value => !value)}>
          <Icon name="caret-right" size={12} />
          Codebase graph
        </button>
      </h3>
      {expanded && <div className="cg-body" id={contentId}>
        <div className="cg-controls">
          <label>Graph view <select className="cg-input" value={mode} disabled={!!operation || scanRunning || cancelPending} onChange={e => { setActionError(''); setMode(e.target.value as CodeMode); }}>
            <option value="committed">Committed</option>
            <option value="effective">Working tree</option>
          </select></label>
        </div>
        {!confirm && actionError && <p className="pm-error" role="alert">{actionError}</p>}
        {!view && <p className="cx-note" role="status">Checking codebase graph</p>}
        {view?.error && <>
          <p className="pm-error" role="alert">{view.error}</p>
          <button type="button" className="btn btn-sm" disabled={checking} onClick={reload}>Retry</button>
        </>}
        {status && <>
          {status.state === 'disabled' && <p className="cx-note">Code indexing is disabled for this project.</p>}
          {status.state === 'unavailable' && <>
            <p className="pm-error" role="alert">{status.error}</p>
            <button type="button" className="btn btn-sm" disabled={checking} onClick={reload}>Retry</button>
          </>}
          {status.state === 'not-indexed' && <p className="cx-note">
            {status.lastError ? 'No complete index is available.' : 'No graph for this view yet.'}
            {currentCommit && <> Git revision <code title={currentCommit}>{shortCommit(currentCommit)}</code>.</>}
          </p>}
          {index && <IndexProvenance index={index} />}
          {status.policy.context && mode === 'committed' && index && hasGeneration(index) && !index.complete && <p className="cx-note">Prompt context requires a complete committed graph.</p>}
          {status.state === 'stale' && <p className="cx-note" role="status">
            {index?.commit !== status.currentCommit
              ? <>Current commit <code title={status.currentCommit}>{shortCommit(status.currentCommit)}</code>.</>
              : 'Indexed sources or settings have changed.'} Refresh the graph to browse this view.
          </p>}
          {status.lastError && status.lastError !== actionError && <p className="pm-error" role="alert">{status.lastError}</p>}
          {scanRunning && <ScanProgress progress={status.progress} cancelling={cancelPending} />}
          {status.policy.paused && status.policy.automatic && status.policy.enabled && <p className="cx-note">Automatic indexing is paused.</p>}
          <div className="pm-actions">
            {currentCommit && status.policy.enabled && <button type="button" className="btn btn-sm" disabled={!!operation || scanRunning || cancelPending} onClick={() => void change('build')}>
              {scanRunning ? 'Building graph…' : index ? 'Refresh graph' : 'Build graph'}
            </button>}
            {scanRunning && <button type="button" className="btn btn-sm btn-ghost" disabled={cancelPending || !status.progress || status.progress.stage === 'publishing'} onClick={() => void cancel()}>
              Cancel indexing
            </button>}
            {index && <button type="button" className="btn btn-sm btn-ghost" disabled={!!operation || scanRunning} onClick={() => { setActionError(''); setConfirm(true); }}>
              Clear graph
            </button>}
          </div>
          <details className="cg-links">
            <summary>Index settings</summary>
            <CodeIndexSettings key={JSON.stringify(status.policy)} policy={status.policy} busy={!!operation || cancelPending} save={policy => void change('configure', policy)} />
          </details>
          {status.policy.enabled && status.policy.context && !scanRunning && <CodeContextIndicator sessionId={sessionId} status={status} active={visible} />}
        </>}
        {readyIndex && <CodeGraphExplorer key={`${mode}:${indexIdentity(readyIndex)}`} sessionId={sessionId} mode={mode} active={visible}
          index={readyIndex} onUpdate={reload} onMemory={onMemory} />}
      </div>}
      <Modal open={visible && confirm} onOpenChange={open => { if (!open && !clearBusy) setConfirm(false); }}
        title="Clear codebase graph?"
        description={`This clears the ${modeNames[mode].toLowerCase()} index for this branch and worktree. Saved project memories are retained.`}
        width={400}
        footer={<>
          <button type="button" className="btn btn-ghost" disabled={clearBusy} onClick={() => setConfirm(false)}>Cancel</button>
          <button type="button" className="btn btn-danger" disabled={clearBusy || scanRunning} onClick={() => void change('clear')}>
            {clearBusy ? 'Clearing graph…' : 'Clear graph'}
          </button>
        </>}>
        {confirm && actionError && <p className="pm-error" role="alert">{actionError}</p>}
      </Modal>
    </section>
  );
}

function IndexProvenance({ index }: { index: CodeIndexSummary }) {
  const generation = hasGeneration(index) ? index : undefined;
  const excluded = Object.entries(generation?.excluded ?? {}).filter(([, count]) => count > 0);
  const date = new Date(index.indexedAt);
  return <div className="cg-provenance">
    <p className="cx-note">{index.files} {index.files === 1 ? 'file' : 'files'} · {index.symbols} {index.symbols === 1 ? 'symbol' : 'symbols'}
      {generation && ` · ${generation.edges} ${generation.edges === 1 ? 'relationship' : 'relationships'}`}</p>
    <p className="cx-note">Indexed commit <code title={index.commit}>{shortCommit(index.commit)}</code> · <time dateTime={date.toISOString()}>{date.toLocaleString()}</time></p>
    {generation?.mode === 'effective' && <p className="cx-note">
      {generation.changes} changed {generation.changes === 1 ? 'path' : 'paths'} · <span title={generation.fingerprint}>Captured snapshot {generation.fingerprint.slice(0, 12)}</span>
    </p>}
    {generation && !generation.complete && <p className="cx-note" role="status">Partial coverage. Some sources or relationships could not be indexed.</p>}
    {!!generation?.unresolved && <p className="cx-note">{generation.unresolved} unresolved {generation.unresolved === 1 ? 'reference' : 'references'}</p>}
    {!!excluded.length && <details className="cg-links">
      <summary>Excluded paths · {excluded.reduce((total, [, count]) => total + count, 0)}</summary>
      <ul className="cg-list">{excluded.map(([reason, count]) => <li key={reason}>{reason.replace(/[_-]/g, ' ')} · {count}</li>)}</ul>
    </details>}
  </div>;
}

function ScanProgress({ progress, cancelling }: { progress?: CodeProgress; cancelling: boolean }) {
  const stage = progress ? stageNames[progress.stage] : 'Starting indexing';
  const total = progress?.total || undefined;
  return <div className="cg-progress">
    <p className="cx-note" role="status">{cancelling ? 'Cancelling indexing' : stage}{total && ` · ${progress?.completed} of ${total}`}</p>
    <progress aria-label="Code indexing progress" max={total} value={total ? progress?.completed : undefined} />
  </div>;
}

function CodeIndexSettings({ policy, busy, save }: { policy: CodeIndexPolicy; busy: boolean; save: (policy: CodeIndexPolicy) => void }) {
  const [enabled, setEnabled] = useState(policy.enabled);
  const [automatic, setAutomatic] = useState(policy.automatic);
  const [paused, setPaused] = useState(policy.paused);
  const [untracked, setUntracked] = useState(policy.untracked);
  const [context, setContext] = useState(policy.context === true);
  const [include, setInclude] = useState(policy.include.join('\n'));
  const [exclude, setExclude] = useState(policy.exclude.join('\n'));
  const helpId = useId();
  const changed = enabled !== policy.enabled || automatic !== policy.automatic || paused !== policy.paused ||
    untracked !== policy.untracked || context !== (policy.context === true) || include !== policy.include.join('\n') || exclude !== policy.exclude.join('\n');
  const paths = (text: string) => [...new Set(text.split('\n').map(path => path.trim()).filter(Boolean))];

  function submit(event: FormEvent) {
    event.preventDefault();
    if (changed && !busy) save({ enabled, automatic, paused, untracked, context, include: paths(include), exclude: paths(exclude) });
  }

  return <form className="cg-settings" aria-label="Code indexing settings" onSubmit={submit}>
    <fieldset disabled={busy}>
      <legend className="sr-only">Code indexing settings</legend>
      <label><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} /> Enable code indexing</label>
      <label><input type="checkbox" checked={automatic} disabled={!enabled} onChange={e => setAutomatic(e.target.checked)} /> Update automatically</label>
      <label><input type="checkbox" checked={paused} disabled={!enabled || !automatic} onChange={e => setPaused(e.target.checked)} /> Pause automatic updates</label>
      <label><input type="checkbox" checked={untracked} disabled={!enabled} onChange={e => setUntracked(e.target.checked)} /> Include untracked files in the working tree view</label>
      <label><input type="checkbox" checked={context} disabled={!enabled} onChange={e => setContext(e.target.checked)} /> Send relevant code graph context with agent prompts</label>
      <p className="cx-note" id={helpId}>Use a project-relative file or directory prefix per line. Leave Include paths blank to use the whole project.</p>
      <label className="cg-field">Include paths <textarea className="cg-input" disabled={!enabled} value={include} rows={2} maxLength={9631} aria-describedby={helpId} onChange={e => setInclude(e.target.value)} /></label>
      <label className="cg-field">Exclude paths <textarea className="cg-input" disabled={!enabled} value={exclude} rows={2} maxLength={9631} aria-describedby={helpId} onChange={e => setExclude(e.target.value)} /></label>
      <button className="btn btn-sm" disabled={!changed}>Save index settings</button>
    </fieldset>
  </form>;
}
