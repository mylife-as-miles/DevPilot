import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { ModelInfo, ProviderId, SessionMeta } from '@shared/protocol';
import { brigadeReady, type BrigadeAction } from '@shared/brigade';
import { PROVIDER_NAME } from '@/art/Logo';
import { Icon } from '@/icons';
import { bridge } from '@/lib/bridge';
import { baseName } from '@/lib/format';
import { openSession } from '@/state/actions';
import { useStore } from '@/state/store';
import { Modal, Tip } from '@/ui';
import { RemoteBrigade } from './RemoteBrigade';
import './brigade.css';

const message = (err: unknown) => err instanceof Error ? err.message : String(err);
const reviewerFor = (provider: ProviderId) => ({ claude: 'Codex', codex: 'Claude', demo: 'Demo', opencode: '' })[provider];
const running = (m: SessionMeta) => ['awaiting', 'running', 'starting'].includes(m.status);

export function Brigade({ sessionId, open, onChange }: {
  sessionId: string; open: boolean; onChange: (open: boolean) => void;
}) {
  const session = useStore(s => s.sessions[sessionId]);
  const coordinatorId = session?.brigade?.coordinatorId ?? sessionId;
  const coordinator = useStore(s => s.sessions[coordinatorId]);
  const supported = coordinator && !coordinator.lane && !coordinator.chat && !coordinator.archived && !coordinator.brigade;
  return <>
    {(supported || session?.brigade) && <Tip label="Brigade" side="top">
      <button className="tb-chip bg-trigger" aria-label="Brigade" aria-haspopup="dialog" onClick={() => onChange(true)}>
        <Icon name="tree" size={16} />
      </button>
    </Tip>}
    <Modal open={open} onOpenChange={onChange} width={660} title="Brigade"
      description={supported ? baseName(coordinator.cwd) + ' · ' + coordinator.title : undefined}>
      {supported ? <Board key={coordinatorId} coordinator={coordinator} sessionId={sessionId} close={() => onChange(false)} />
        : <p>Open a project chat outside a worktree to coordinate workers.</p>}
    </Modal>
  </>;
}

function Board({ coordinator, sessionId, close }: { coordinator: SessionMeta; sessionId: string; close: () => void }) {
  const workers = useStore(useShallow(s => Object.values(s.sessions).filter(m => m.brigade?.coordinatorId === coordinator.id)));
  const queue = useStore(useShallow(s => Object.values(s.sessions).filter(m => m.lane && m.brigade?.queuedAt && !m.brigade.outcome)
    .sort((a, b) => a.brigade!.queuedAt! - b.brigade!.queuedAt!)));
  const [tab, setTab] = useState<'workers' | 'new' | 'linked'>(workers.length ? 'workers' : 'new');
  const enter = (id: string) => { close(); openSession(id); };
  return <div className="bg-board">
    <nav aria-label="Brigade views" className="bg-row bg-tabs">
      <button className="btn btn-sm" aria-pressed={tab === 'workers'} onClick={() => setTab('workers')}>
        Workers · {workers.length}
      </button>
      <button className="btn btn-sm" aria-pressed={tab === 'new'} onClick={() => setTab('new')}>
        <Icon name="plus" size={13} /> New unit
      </button>
      <button className="btn btn-sm" aria-pressed={tab === 'linked'} onClick={() => setTab('linked')}>Linked computers</button>
      {coordinator.id !== sessionId && <button className="btn btn-sm bg-end" onClick={() => enter(coordinator.id)}>Open coordinator</button>}
    </nav>
    {tab === 'new' && <Launch coordinator={coordinator} started={() => setTab('workers')} />}
    {tab === 'linked' && <RemoteBrigade coordinatorId={coordinator.id} />}
    {tab === 'workers' && <div>
      {!workers.length && <p className="bg-muted">Add a unit for each independent task. Each worker gets a separate Git worktree and chat.</p>}
      {[...workers].sort((a, b) => (a.brigade?.queuedAt ?? Infinity) - (b.brigade?.queuedAt ?? Infinity) ||
        Number(!!a.brigade?.outcome) - Number(!!b.brigade?.outcome) || a.createdAt - b.createdAt).map(m =>
        <Worker key={m.id} worker={m} queue={queue.filter(w => w.lane?.root === m.lane?.root)} enter={enter} />)}
    </div>}
  </div>;
}

function Launch({ coordinator, started }: { coordinator: SessionMeta; started: () => void }) {
  const providers = useStore(s => s.providers);
  const [provider, setProvider] = useState(coordinator.provider);
  const [models, setModels] = useState<ModelInfo[]>();
  const [model, setModel] = useState('');
  const [name, setName] = useState('');
  const [task, setTask] = useState('');
  const [paths, setPaths] = useState('');
  const [autoReview, setAutoReview] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    void bridge.call('provider.caps', { provider, cwd: coordinator.cwd }).then(caps => {
      if (!current) return;
      const options = caps.models.filter(m => m.picker !== false);
      setModels(options);
      const selected = provider === coordinator.provider && options.find(m => m.id === coordinator.model);
      setModel((selected || options.find(m => m.isDefault) || options[0])?.id ?? '');
    }).catch(err => { if (current) { setModels([]); setError(message(err)); } });
    return () => { current = false; };
  }, [provider, coordinator.cwd, coordinator.model, coordinator.provider]);

  const launch = async () => {
    setBusy(true);
    setError('');
    try {
      await bridge.call('brigade.start', { coordinatorId: coordinator.id, unit: {
        name, task, paths: paths.split(',').map(p => p.trim()).filter(Boolean), provider, model, autoReview,
      } });
      started();
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); }
  };
  const reviewer = reviewerFor(provider);
  return <div className="bg-form">
    <label>Unit name<input className="field" value={name} maxLength={100} placeholder="Session expiry" onChange={e => setName(e.target.value)} /></label>
    <label>Assignment<textarea className="field" rows={3} value={task} maxLength={12000}
      placeholder="Describe the change and what the worker should verify." onChange={e => setTask(e.target.value)} /></label>
    <label>Reserved paths <span className="bg-muted">· Optional, relative to the repository</span>
      <input className="field" value={paths} placeholder="src/session, tests/session.test.ts" onChange={e => setPaths(e.target.value)} />
    </label>
    <div className="bg-row">
      <label>Agent<select className="field" value={provider}
        onChange={e => { setModel(''); setModels(undefined); setProvider(e.target.value as ProviderId); setAutoReview(false); setError(''); }}>
        {Object.values(providers).map(p => p && <option value={p.id} key={p.id}
          disabled={p.id !== 'demo' && (!p.installed || !p.auth.loggedIn)}>{p.name}</option>)}
      </select></label>
      <label>Worker model<select className="field" disabled={!models?.length} value={model} onChange={e => setModel(e.target.value)}>
        {!models?.length && <option value="">{models ? 'No models available' : 'Reading models…'}</option>}
        {models?.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select></label>
    </div>
    {reviewer && <label className="bg-row">
      <input type="checkbox" checked={autoReview} onChange={e => setAutoReview(e.target.checked)} />
      Request one read-only {reviewer} review after the first successful turn
    </label>}
    <div className="bg-muted">{provider === 'demo' ? 'Demo runs locally. A simulated review cannot authorize landing.'
      : 'Starting a worker and any requested review use your provider accounts and may incur charges.'}
      {!reviewer && ' This agent has no independent reviewer. Queueing is unavailable.'}</div>
    {error && <div role="alert">{error}</div>}
    <div className="bg-row">
      <span className="bg-muted"><Icon name="branch" size={14} /> Separate Git worktree · Rigorous workflow</span>
      <button className="btn btn-primary bg-end" disabled={busy || !name.trim() || !task.trim() || !model} onClick={() => void launch()}>
        {busy ? 'Starting…' : 'Start worker'}
      </button>
    </div>
  </div>;
}

function Worker({ worker: m, enter, queue }: { worker: SessionMeta; enter: (id: string) => void; queue: SessionMeta[] }) {
  const [command, setCommand] = useState('');
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<'review' | 'land'>();
  const [busy, setBusy] = useState(false);
  const task = m.brigade!;
  const reviewer = reviewerFor(task.provider);
  const position = queue.indexOf(m);
  const verifying = task.check?.state === 'running' || task.review?.state === 'running';
  const status = task.outcome || (position >= 0 ? 'Queue #' + (position + 1) : verifying ? 'Verifying' :
    m.status === 'awaiting' ? 'Needs input' : m.status === 'idle' ? 'Ready' : m.status);
  const act = async (action: BrigadeAction) => {
    setError('');
    setConfirm(undefined);
    setBusy(true);
    try {
      const r = await bridge.call('brigade.action', { action, sessionId: m.id, ...(action === 'check' && { command }) });
      if (!r.ok) setError(r.error ?? 'Could not complete this action.');
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); }
  };
  return <section className="bg-worker" aria-label={task.name}>
    <div className="bg-row">
      <strong>{task.name}</strong>
      <span className="bg-status" data-active={running(m) || verifying || undefined}>{status}</span>
      <button className="btn btn-sm bg-end" onClick={() => enter(m.id)}>{m.status === 'awaiting' ? 'Respond in chat' : 'Open chat'}</button>
    </div>
    <div className="bg-row bg-muted">
      <span>{PROVIDER_NAME[m.provider]} · {m.model}</span>
      {m.lane && <span><Icon name="branch" size={14} /> {m.lane.branch}</span>}
      {m.usage.costUsd !== undefined && <span>${m.usage.costUsd.toFixed(2)}</span>}
    </div>
    {!!task.paths.length && <div className="bg-muted">Scope · {task.paths.join(', ')}</div>}
    {task.autoReview && <span className="bg-muted">First-turn review requested · {reviewer}</span>}
    {task.check && <div className="bg-muted">Check · {task.check.detail}</div>}
    {task.review && <div className="bg-muted">{reviewer} review · {task.review.detail}</div>}
    {m.lane && !task.outcome && !running(m) && (verifying
      ? <div><button className="btn btn-sm" onClick={() => void act('cancel')}>Stop verification</button></div>
      : position >= 0 ? <div className="bg-row">
        <button className="btn btn-sm" disabled={busy} onClick={() => void act('withdraw')}>Withdraw</button>
        {position === 0 ? <button className="btn btn-sm" disabled={busy} onClick={() => setConfirm('land')}>Land locally</button>
          : <button className="btn btn-sm" onClick={() => enter(queue[0].id)}>First in queue · {queue[0].brigade?.name}</button>}
      </div> : <div className="bg-row">
        <input className="field bg-command" aria-label={'Trusted test command for ' + task.name} value={command}
          placeholder="Trusted local test command" onChange={e => setCommand(e.target.value)} />
        <button className="btn btn-sm" disabled={busy || !command.trim()} onClick={() => void act('check')}>Run check</button>
        {reviewer && <button className="btn btn-sm" disabled={busy} onClick={() => setConfirm('review')}>Review</button>}
        <button className="btn btn-sm" disabled={busy || !brigadeReady(task)} onClick={() => void act('queue')}>Queue</button>
      </div>)}
    {confirm && !running(m) && <div className="bg-row bg-muted">
      {confirm === 'land' ? 'Apply verified changes to the current local branch?' :
        reviewer === 'Demo' ? 'Run a simulated review?' : 'Send this lane to ' + reviewer + ' for one read-only review? Usage charges may apply.'}
      <button className="btn btn-sm" onClick={() => setConfirm(undefined)}>Cancel</button>
      <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => void act(confirm)}>Confirm {confirm}</button>
    </div>}
    {error && <div role="alert">{error}</div>}
  </section>;
}
