import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { HandoverOverview, HandoverPolicy, HandoverTaskEdit, HandoverTransfer, TaskStatus } from '@shared/handover';
import type { ProviderId } from '@shared/protocol';
import { PROVIDER_NAME } from '@/art/Logo';
import { Icon } from '@/icons';
import { bridge } from '@/lib/bridge';
import { switchAgent } from '@/state/actions';
import { focusComposer } from '@/state/hooks';
import { Modal } from '@/ui';
import { useGraphRequest } from './codebase-client';
import { asLabel, canCancelTransfer, CheckpointDetails, DeliveryReceipt, HandoverPreview, Timestamp, transferState } from './HandoverDetails';
import './handover.css';

const statuses: Record<TaskStatus, string> = {
  active: 'Active', paused: 'Paused', blocked: 'Blocked', awaiting_verification: 'Awaiting verification', completed: 'Completed', abandoned: 'Abandoned',
};
const fallbackProviders = ['claude', 'codex', 'opencode'] as const;

type PanelProps = {
  sessionId: string;
  active: boolean;
  provider: ProviderId;
  settled: number;
  working: boolean;
  workspaceRevision?: number;
  pendingId?: string;
  requested?: { id: string };
  onMemory(id: string): void;
};

function numberOptions(selected: number, options: number[]) {
  return [...new Set([...options, selected])].sort((a, b) => a - b);
}

export function HandoverPanel({ sessionId, active, provider, settled, working, workspaceRevision, pendingId, requested, onMemory }: PanelProps) {
  const [expanded, setExpanded] = useState(!!requested || !!pendingId);
  const [overview, setOverview] = useState<HandoverOverview>();
  const [selection, setSelection] = useState<string>();
  const [change, setChange] = useState<{ kind: 'task' | 'requirement'; candidate?: string }>();
  const [cancelling, setCancelling] = useState<HandoverTransfer>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [readError, setReadError] = useState('');
  const [revision, setRevision] = useState(0);
  const mutating = useRef(false);
  const lastRequest = useRef<typeof requested>(undefined);
  const section = useRef<HTMLElement>(null);
  const detail = useRef<HTMLElement>(null);
  const bodyId = useId();
  const visible = active && expanded;

  useEffect(() => { if (pendingId) setExpanded(true); }, [pendingId]);

  useEffect(() => {
    if (!active || !requested || requested === lastRequest.current) return;
    lastRequest.current = requested;
    setExpanded(true);
    setSelection(requested.id);
    section.current?.scrollIntoView({ block: 'nearest' });
  }, [active, requested]);

  useEffect(() => {
    if (!visible) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = bridge.on(event => {
      if (event.type !== 'intelligence.updated' || event.sessionId !== sessionId) return;
      clearTimeout(timer);
      timer = setTimeout(() => setRevision(value => value + 1), 120);
    });
    return () => { clearTimeout(timer); stop(); };
  }, [sessionId, visible]);

  useEffect(() => {
    if (!visible || busy) return;
    let current = true;
    bridge.call('handover.overview', { sessionId }).then(value => {
      if (!current || mutating.current) return;
      setOverview(value);
      setReadError('');
    }).catch((err: Error) => { if (current && !mutating.current) setReadError(err.message); });
    return () => { current = false; };
  }, [sessionId, visible, busy, settled, revision, provider]);

  const transfer = overview?.transfers.find(item => item.id === selection);
  const pending = overview?.transfers.find(item => item.to === provider && canCancelTransfer(item.state));
  const previewId = transfer?.state === 'prepared' ? transfer.id : undefined;
  const requestPreview = useCallback(() => bridge.call('handover.preview', { sessionId, id: previewId }), [sessionId, previewId, revision, workspaceRevision]);
  const preview = useGraphRequest(visible && overview?.policy.enabled && !readError && previewId ? requestPreview : undefined, 100);
  const selectionReady = !!transfer;

  useEffect(() => {
    if (visible && selectionReady) detail.current?.scrollIntoView({ block: 'nearest' });
  }, [visible, selectionReady, selection]);

  async function mutate(run: () => Promise<HandoverOverview>, onDone?: () => void) {
    if (mutating.current) return;
    mutating.current = true;
    setBusy(true);
    setError('');
    try {
      setOverview(await run());
      setReadError('');
      onDone?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      mutating.current = false;
      setBusy(false);
    }
  }

  function configure(policy: Partial<HandoverPolicy>) {
    return mutate(() => bridge.call('handover.configure', { sessionId, policy }), () => {
      if (policy.enabled !== false) return;
      setSelection(undefined);
      setChange(undefined);
    });
  }

  const edit = (taskEdit: HandoverTaskEdit) => mutate(() => bridge.call('handover.editTask', { sessionId, edit: taskEdit }), () => setChange(undefined));
  const available = overview?.policy.enabled && !readError;

  return <section ref={section} className="cx-sec intelligent-handover" aria-label="Intelligent handover">
    <h3 className="ho-heading">
      <button type="button" className="ho-toggle" aria-expanded={expanded} aria-controls={expanded ? bodyId : undefined} onClick={() => setExpanded(value => !value)}>
        <Icon name="caret-right" size={12} />
        Intelligent handover
      </button>
    </h3>
    {expanded && <div className="ho-body" id={bodyId}>
      {error && !cancelling && <p className="pm-error" role="alert">{error}</p>}
      {!overview && !readError && <p className="cx-note" role="status">Checking handover</p>}
      {readError && <>
        <p className="pm-error" role="alert">{readError}</p>
        <button type="button" className="btn btn-sm ho-fit" onClick={() => setRevision(value => value + 1)}>Retry</button>
      </>}
      {overview && !readError && !overview.policy.enabled && <>
        <p className="cx-note">Save task checkpoints and prepare context when switching agents in this project.</p>
        <button type="button" className="btn btn-sm ho-fit" disabled={busy} onClick={() => void configure({ enabled: true })}>Enable intelligent handover</button>
      </>}
      {available && overview && <>
        {pending && <div className="ho-pending">
          <p className="ho-emphasis" data-state={pending.state}>{transferState[pending.state]} · {PROVIDER_NAME[pending.to]}</p>
          <p className="cx-note">{pending.state === 'prepared'
            ? 'Send your next message to continue with this checkpoint.'
            : 'The provider has no confirmed receipt. Check the conversation before continuing.'}</p>
          <div className="pm-actions">
            <button type="button" className="btn btn-sm" onClick={() => setSelection(pending.id)}>Inspect transfer</button>
            {pending.state === 'prepared' && <button type="button" className="btn btn-sm btn-ghost" onClick={() => focusComposer()}>Go to composer</button>}
          </div>
        </div>}
        <section className="ho-body" aria-label="Active task">
          <h4>Active task</h4>
          {overview.task ? <>
            <p className="ho-objective">{overview.task.objective.text}</p>
            <p className="cx-note">{PROVIDER_NAME[overview.task.owner]} · revision {overview.task.revision}</p>
            <label className="ho-row">Task status <select className="ho-input" value={overview.task.status} disabled={busy || working}
              onChange={event => void edit({ action: 'status', status: event.target.value as TaskStatus })}>
              {(Object.keys(statuses) as TaskStatus[]).map(status => <option key={status} value={status}>{statuses[status]}</option>)}
            </select></label>
            {!!overview.task.requirements.length && <details className="ho-group">
              <summary>Requirements · {overview.task.requirements.length}</summary>
              <ul className="ho-list">
                {overview.task.requirements.map(requirement => <li key={requirement.itemId}>
                  <span>{requirement.text}</span><span className="pm-meta">{requirement.source === 'user' ? 'User requirement' : 'Specified in DevPilot'}</span>
                </li>)}
              </ul>
            </details>}
          </> : <p className="cx-note">No task has been recorded for this conversation.</p>}
          {overview.checkpoint?.candidateRequirement && <div className="ho-pending">
            <p className="cx-note">The latest message has no confirmed relationship to this task.</p>
            <p className="ho-objective">{overview.checkpoint.candidateRequirement.text}</p>
            <div className="pm-actions">
              <button type="button" className="btn btn-sm btn-ghost" disabled={busy || working} onClick={() => setChange({ kind: 'requirement', candidate: overview.checkpoint?.candidateRequirement?.text })}>Review as requirement</button>
              <button type="button" className="btn btn-sm btn-ghost" disabled={busy || working} onClick={() => setChange({ kind: 'task', candidate: overview.checkpoint?.candidateRequirement?.text })}>Review as new task</button>
            </div>
          </div>}
          <div className="pm-actions">
            {overview.task && <button type="button" className="btn btn-sm" disabled={busy || working} onClick={() => void mutate(() => bridge.call('handover.checkpoint', { sessionId }))}>Save checkpoint</button>}
            <button type="button" className="btn btn-sm btn-ghost" disabled={busy || working} onClick={() => setChange({ kind: 'task' })}>Start {overview.task ? 'a new task' : 'task'}</button>
            {overview.task && <button type="button" className="btn btn-sm btn-ghost" disabled={busy || working} onClick={() => setChange({ kind: 'requirement' })}>Add requirement</button>}
          </div>
          {change && <TaskForm key={`${change.kind}:${change.candidate ?? ''}`} kind={change.kind} busy={busy || working} candidate={change.candidate}
            onSave={taskEdit => void edit(taskEdit)} onCancel={() => { setError(''); setChange(undefined); }} />}
        </section>
        {overview.checkpoint && <section className="ho-body" aria-label="Latest checkpoint">
          <h4>Latest checkpoint</h4>
          <CheckpointDetails checkpoint={overview.checkpoint} />
        </section>}
        {overview.transfers.length > 0 && <section className="ho-body" aria-label="Handover history">
          <h4>Handover history</h4>
          <ul className="pm-list">
            {overview.transfers.map(item => <li key={item.id}>
              <button type="button" className="pm-entry" aria-expanded={selection === item.id} onClick={() => setSelection(selection === item.id ? undefined : item.id)}>
                <strong>{PROVIDER_NAME[item.from]} → {PROVIDER_NAME[item.to]}</strong>
                <span className="ho-emphasis" data-state={item.state}>{transferState[item.state]} · <Timestamp value={item.updatedAt} /></span>
              </button>
            </li>)}
          </ul>
        </section>}
        {selection && (transfer ? <section ref={detail} className="ho-body ho-transfer" aria-label="Selected handover">
          <h4>{PROVIDER_NAME[transfer.from]} → {PROVIDER_NAME[transfer.to]}</h4>
          <p className="cx-note">{transferState[transfer.state]} · {asLabel(transfer.reason)} · <code title={transfer.id}>{transfer.id.slice(0, 12)}</code></p>
          {previewId && !preview && <p className="cx-note" role="status">Preparing current context preview</p>}
          {preview?.error && <p className="pm-error" role="alert">{preview.error}</p>}
          {preview?.value === null && <p className="cx-note">A current preview is unavailable.</p>}
          {preview?.value && <HandoverPreview manifest={preview.value} onMemory={onMemory} />}
          {transfer.state === 'delivered' && <DeliveryReceipt transfer={transfer} onMemory={onMemory} />}
          <div className="pm-actions">
            {canCancelTransfer(transfer.state) && <button type="button" className="btn btn-sm" disabled={busy} onClick={() => { setError(''); setCancelling(transfer); }}>Cancel handover</button>}
            {transfer.id === pending?.id && transfer.from !== provider && <button type="button" className="btn btn-sm btn-ghost" disabled={busy || working}
              onClick={() => void switchAgent(sessionId, transfer.from, undefined, true)}>Return to {PROVIDER_NAME[transfer.from]}</button>}
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSelection(undefined)}>Close details</button>
          </div>
        </section> : <p className="cx-note">This transfer is unavailable in this worktree or retention window.</p>)}
        <details className="ho-group">
          <summary>Handover settings</summary>
          <fieldset className="ho-settings" disabled={busy}>
            <label><input type="checkbox" checked={overview.policy.capture} onChange={event => void configure({ capture: event.target.checked })} /> Capture settled turns</label>
            <label><input type="checkbox" checked={overview.policy.graph} onChange={event => void configure({ graph: event.target.checked })} /> Include relevant graph context</label>
            <label className="ho-row">Context byte limit <select className="ho-input" value={overview.policy.maxBytes} onChange={event => void configure({ maxBytes: Number(event.target.value) })}>
              {numberOptions(overview.policy.maxBytes, [8000, 12000, 16384]).map(value => <option key={value} value={value}>{value.toLocaleString()}</option>)}
            </select></label>
            <label className="ho-row">Checkpoint retention <select className="ho-input" value={overview.policy.retention} onChange={event => void configure({ retention: Number(event.target.value) })}>
              {numberOptions(overview.policy.retention, [12, 24, 48]).map(value => <option key={value} value={value}>{value}</option>)}
            </select></label>
            <LimitSettings policy={overview.policy} configure={policy => void configure(policy)} />
            <button type="button" className="btn btn-sm btn-ghost ho-fit" onClick={() => void configure({ enabled: false })}>Disable handover</button>
          </fieldset>
        </details>
      </>}
    </div>}
    <Modal open={visible && !!cancelling} onOpenChange={open => { if (!open && !busy) setCancelling(undefined); }}
      title="Cancel intelligent handover?" description="Withdraw the structured context package. The next message can use the standard conversation handover." width={380}
      footer={<>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setCancelling(undefined)}>Keep handover</button>
        <button type="button" className="btn btn-danger" disabled={busy || !cancelling} onClick={() => {
          if (!cancelling) return;
          void mutate(() => bridge.call('handover.cancel', { sessionId, id: cancelling.id }), () => setCancelling(undefined));
        }}>Cancel handover</button>
      </>}>
      {error && <p className="pm-error" role="alert">{error}</p>}
    </Modal>
  </section>;
}

function LimitSettings({ policy, configure }: { policy: HandoverPolicy; configure(policy: Partial<HandoverPolicy>): void }) {
  const selected = policy.fallbackProviders ?? [];

  function choose(index: number, value: string) {
    const provider = fallbackProviders.find(candidate => candidate === value);
    if (!index && !provider) return configure({ fallbackProviders: [], continueAfterLimit: false });
    const order = [...selected];
    order.splice(index, 1, ...(provider ? [provider] : []));
    configure({ fallbackProviders: order });
  }

  return <details className="ho-group">
    <summary>Usage-limit fallback</summary>
    <p className="cx-note">When a provider reaches its limit, DevPilot tries available accounts on that provider first. It can then switch to the first available fallback below.</p>
    <div className="ho-body">
      {['First fallback', 'Second fallback', 'Third fallback'].map((label, index) => <label className="ho-row" key={label}>
        {label} <select className="ho-input" value={selected[index] ?? ''} disabled={index > selected.length}
          onChange={event => choose(index, event.target.value)}>
          <option value="">{index ? 'None' : 'Off'}</option>
          {fallbackProviders.filter(provider => provider === selected[index] || !selected.includes(provider)).map(provider =>
            <option key={provider} value={provider}>{PROVIDER_NAME[provider]}</option>)}
        </select>
      </label>)}
      <label className="ho-row">Automatic switches per task <select className="ho-input" value={policy.maxAutomaticTransitions ?? 1} disabled={!selected.length}
        onChange={event => configure({ maxAutomaticTransitions: Number(event.target.value) })}>
        {[1, 2, 3].map(value => <option key={value} value={value}>{value}</option>)}
      </select></label>
      <label><input type="checkbox" checked={!!selected.length && !!policy.continueAfterLimit} disabled={!selected.length}
        onChange={event => configure({ continueAfterLimit: event.target.checked })} /> Send the interrupted request automatically after switching</label>
    </div>
  </details>;
}

function TaskForm({ kind, candidate, busy, onSave, onCancel }: {
  kind: 'task' | 'requirement'; candidate?: string; busy: boolean; onSave(edit: HandoverTaskEdit): void; onCancel(): void;
}) {
  const limit = kind === 'task' ? 1000 : 360;
  const [text, setText] = useState(candidate?.slice(0, limit) ?? '');
  const [requirements, setRequirements] = useState('');
  const criteria = requirements.split('\n').map(line => line.trim()).filter(Boolean);
  const valid = !!text.trim() && criteria.length <= 8 && criteria.every(line => line.length <= 360);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || busy) return;
    onSave(kind === 'task' ? { action: 'start', objective: text.trim(), requirements: criteria } : { action: 'requirement', text: text.trim() });
  }

  return <form className="ho-body ho-task-form" aria-label={kind === 'task' ? 'New task' : 'New requirement'} onSubmit={submit}>
    <label>{kind === 'task' ? 'Task objective' : 'Requirement'}
      <textarea className="ho-input" value={text} rows={3} required maxLength={limit} disabled={busy} onChange={event => setText(event.target.value)} />
    </label>
    {kind === 'task' && <label>Acceptance criteria <span className="pm-meta">Optional, one per line</span>
      <textarea className="ho-input" value={requirements} rows={3} maxLength={2880} disabled={busy} onChange={event => setRequirements(event.target.value)} />
    </label>}
    {!valid && criteria.length > 0 && <p className="cx-note">Use up to eight criteria of 360 characters each.</p>}
    <div className="pm-actions">
      <button type="submit" className="btn btn-sm" disabled={busy || !valid}>{kind === 'task' ? 'Save new task' : 'Save requirement'}</button>
      <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}
