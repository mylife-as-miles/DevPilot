import { useRef } from 'react';
import type { ScheduleOp, ScheduleView, ScheduleItem } from '@shared/scheduler';
import { scheduledTask } from '@shared/brigade';
import { bridge } from '@/lib/bridge';
import { LessonPanel } from './LessonPanel';
import { SchedulePanel } from './SchedulePanel';
import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { ModelInfo, ProviderId, SessionMeta } from '@shared/protocol';
import { brigadeReady, type BrigadeAction } from '@shared/brigade';
import { PROVIDER_NAME } from '@/art/Logo';
import { Icon } from '@/icons';
import { baseName } from '@/lib/format';
import { modelNameById } from '@/lib/models';
import { openSession } from '@/state/actions';
import { capsKey, useStore } from '@/state/store';
import { Modal, Tip } from '@/ui';
import { lastResponse } from '@/features/timeline/turns';
import { focusComposer } from '@/state/hooks';
import { startWorker, workerAction, workerModels, working } from './calls';
import { brigadePlan, proposedUnits, type Proposal } from './plan';
import { RemoteBrigade } from './RemoteBrigade';
import './brigade.css';

const message = (err: unknown) => err instanceof Error ? err.message : String(err);
const reviewerFor = (provider: ProviderId) => ({ claude: 'Codex', codex: 'Claude', demo: 'Demo', opencode: '' })[provider];

export function Brigade({ sessionId, goal, onChange }: {
  sessionId: string; goal?: string; onChange: (goal?: string) => void;
}) {
  const session = useStore(s => s.sessions[sessionId]);
  const coordinatorId = session?.brigade?.coordinatorId ?? sessionId;
  const coordinator = useStore(s => s.sessions[coordinatorId]);
  const supported = coordinator && !coordinator.lane && !coordinator.chat && !coordinator.archived && !coordinator.brigade;
  return <>
    {(supported || session?.brigade) && <Tip label="Brigade" side="top">
      <button className="tb-chip bg-trigger" aria-label="Brigade" aria-haspopup="dialog" onClick={() => onChange('')}>
        <Icon name="tree" size={16} />
      </button>
    </Tip>}
    <Modal open={goal !== undefined} onOpenChange={open => onChange(open ? '' : undefined)} width="min(660px, calc(100vw - 28px))" title="Brigade"
      description={supported ? baseName(coordinator.cwd) + ' · ' + coordinator.title : undefined}>
      {supported ? <Board key={coordinatorId} coordinator={coordinator} sessionId={sessionId} goal={goal ?? ''} close={() => onChange()} />
        : <p>Open a project chat outside a worktree to coordinate workers.</p>}
    </Modal>
  </>;
}

function Board({ coordinator, sessionId, goal, close }: { coordinator: SessionMeta; sessionId: string; goal: string; close: () => void }) {
  const workers = useStore(useShallow(s => Object.values(s.sessions).filter(m => m.brigade?.coordinatorId === coordinator.id)));
  const queue = useStore(useShallow(s => Object.values(s.sessions).filter(m => m.lane && m.brigade?.queuedAt && !m.brigade.outcome)
    .sort((a, b) => a.brigade!.queuedAt! - b.brigade!.queuedAt!)));
  const [tab, setTab] = useState<'workers' | 'new' | 'plan' | 'linked' | 'schedule' | 'memory'>(goal ? 'plan' : workers.length ? 'workers' : 'new');
  const [proposal, setProposal] = useState<Proposal>();
  const enter = (id: string) => { close(); openSession(id); };
  return <div className="bg-board">
    <nav aria-label="Brigade views" className="bg-row bg-tabs">
      <button className="btn btn-sm" aria-pressed={tab === 'workers'} onClick={() => setTab('workers')}>
        Workers · {workers.length}
      </button>
      <button className="btn btn-sm" aria-pressed={tab === 'new'} onClick={() => { setProposal(undefined); setTab('new'); }}>
        <Icon name="plus" size={13} /> New unit
      </button>
      {coordinator.id === sessionId && <button className="btn btn-sm" aria-pressed={tab === 'plan'} onClick={() => setTab('plan')}>Plan units</button>}
      <button className="btn btn-sm" aria-pressed={tab === 'schedule'} onClick={() => setTab('schedule')}>Backlog</button>
      <button className="btn btn-sm" aria-pressed={tab === 'memory'} onClick={() => setTab('memory')}>Memory</button>
      <button className="btn btn-sm" aria-pressed={tab === 'linked'} onClick={() => setTab('linked')}>Linked computers</button>
      {coordinator.id !== sessionId && <button className="btn btn-sm bg-end" onClick={() => enter(coordinator.id)}>Open coordinator</button>}
    </nav>
    {tab === 'new' && <Launch key={proposal?.name} proposal={proposal} coordinator={coordinator} started={() => setTab('workers')} />}
    {tab === 'plan' && (coordinator.id === sessionId
      ? <Plan goal={goal} coordinator={coordinator} close={close} choose={p => { setProposal(p); setTab('new'); }} />
      : <p>Open the coordinator chat to plan new units.</p>)}
    {tab === 'memory' && <LessonPanel key={coordinator.cwd} chat={coordinator.id} />}
    {tab === 'schedule' && <Backlog coordinatorId={coordinator.id} key={coordinator.cwd} choose={job => {
      setProposal({ name: job.name, paths: job.paths, task: scheduledTask(job), scheduleKey: job.key });
      setTab('new');
    }} />}
    {tab === 'linked' && <RemoteBrigade coordinatorId={coordinator.id} />}
    {tab === 'workers' && <div>
      {!workers.length && <p className="bg-muted">Add a unit for each independent task. Each worker gets a separate Git worktree and chat.</p>}
      {[...workers].sort((a, b) => (a.brigade?.queuedAt ?? Infinity) - (b.brigade?.queuedAt ?? Infinity) ||
        Number(!!a.brigade?.outcome) - Number(!!b.brigade?.outcome) || a.createdAt - b.createdAt).map(m =>
        <Worker key={m.id} worker={m} queue={queue.filter(w => w.lane?.root === m.lane?.root)} enter={enter} />)}
    </div>}
  </div>;
}

function Backlog({ coordinatorId, choose }: { coordinatorId: string; choose: (job: ScheduleItem) => void }) {
  const [view, setView] = useState<ScheduleView>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const version = useRef(0);
  const run = async (op?: ScheduleOp) => {
    if (inFlight.current) return false;
    const current = ++version.current;
    if (op) { inFlight.current = true; setBusy(true); setError(''); }
    try {
      const board = await bridge.call('brigade.schedule', { coordinatorId, op });
      if (version.current !== current) return false;
      setView(board);
      return true;
    } catch (error) {
      if (version.current === current) setError(message(error));
      return false;
    } finally {
      if (op) { inFlight.current = false; setBusy(false); }
    }
  };
  useEffect(() => {
    void run();
    const poll = setInterval(() => { if (!document.hidden) void run(); }, 5000);
    return () => { clearInterval(poll); ++version.current; };
  }, [coordinatorId]);
  return <>
    {error && <p role="alert">{error}</p>}
    {!view && !error && <p>Loading backlog…</p>}
    {view && <SchedulePanel view={view} busy={busy} maximum={4} run={run} choose={choose} />}
  </>;
}

function Plan({ goal, coordinator, close, choose }: {
  goal: string; coordinator: SessionMeta; close: () => void; choose: (proposal: Proposal) => void;
}) {
  const [objective, setObjective] = useState(goal);
  const [error, setError] = useState('');
  const data = useStore(s => s.data[coordinator.id]);
  const proposals = proposedUnits(data && !working(coordinator) ? lastResponse(data.items, data.roots, false) : null);
  const draft = () => {
    const store = useStore.getState();
    const existing = store.drafts[coordinator.id];
    if (existing && (existing.text || existing.attachments.length || existing.recovery)) {
      return setError('Finish the existing coordinator draft before preparing a plan.');
    }
    store.setDraft(coordinator.id, { text: brigadePlan(objective) });
    close();
    requestAnimationFrame(() => focusComposer());
  };
  return <div className="bg-form">
    {proposals.map(p => <section className="bg-worker" key={p.name}>
      <div className="bg-row">
        <strong>{p.name}</strong>
        <button className="btn btn-sm bg-end" onClick={() => choose(p)}>Edit unit</button>
      </div>
      <div>{p.task}</div>
      {!!p.paths.length && <div className="bg-muted">{p.paths.join(', ')}</div>}
    </section>)}
    <label>Project goal<textarea className="field" rows={3} maxLength={4000} value={objective}
      placeholder="What should the team accomplish?" onChange={e => setObjective(e.target.value)} /></label>
    <div className="bg-muted">
      Review and send the planning prompt in the coordinator chat. Return here after the reply to edit up to four suggested units.
      If the reply has no usable proposals, create units manually. Each launch needs your approval.
    </div>
    {error && <div role="alert">{error}</div>}
    <div><button className="btn btn-primary" disabled={!objective.trim() || objective.length > 4000} onClick={draft}>Draft planning prompt</button></div>
  </div>;
}

function Launch({ coordinator, started, proposal }: { coordinator: SessionMeta; started: () => void; proposal?: Proposal }) {
  const providers = useStore(s => s.providers);
  const [provider, setProvider] = useState(coordinator.provider);
  const [models, setModels] = useState<ModelInfo[]>();
  const [model, setModel] = useState('');
  const [name, setName] = useState(proposal?.name ?? '');
  const [task, setTask] = useState(proposal?.task ?? '');
  const [paths, setPaths] = useState(proposal?.paths.join(', ') ?? '');
  const [autoReview, setAutoReview] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    void workerModels(provider, coordinator.cwd).then(options => {
      if (!current) return;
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
      await startWorker(coordinator.id, { name, task, paths: paths.split(',').map(p => p.trim()).filter(Boolean), provider, model, autoReview, ...(proposal?.scheduleKey && { scheduleKey: proposal.scheduleKey }) });
      started();
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); }
  };
  const reviewer = reviewerFor(provider);
  return <div className="bg-form">
    <label>Unit name<input className="field" value={name} readOnly={!!proposal?.scheduleKey} maxLength={100} placeholder="Session expiry" onChange={e => setName(e.target.value)} /></label>
    <label>Assignment<textarea className="field" rows={3} value={task} readOnly={!!proposal?.scheduleKey} maxLength={12000}
      placeholder="Describe the change and what the worker should verify." onChange={e => setTask(e.target.value)} /></label>
    <label>Reserved paths <span className="bg-muted">· Optional, relative to the repository</span>
      <input className="field" value={paths} readOnly={!!proposal?.scheduleKey} placeholder="src/session, tests/session.test.ts" onChange={e => setPaths(e.target.value)} />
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
  const models = useStore(s => (s.data[m.id]?.caps ?? s.providerCaps[capsKey(m.provider, null, m.accountId)])?.models);
  const reviewer = reviewerFor(task.provider);
  const position = queue.indexOf(m);
  const verifying = task.check?.state === 'running' || task.review?.state === 'running';
  const status = task.outcome || (position >= 0 ? 'Queue #' + (position + 1) : verifying ? 'Verifying' :
    m.status === 'awaiting' ? 'Needs input' : m.status !== 'idle' ? m.status : m.checking ? 'Project checks' :
    task.review?.state === 'failed' || task.check?.state === 'failed' ? 'Needs attention' : brigadeReady(task) ? 'Verified' : 'Idle');
  const act = async (action: BrigadeAction) => {
    setError('');
    setConfirm(undefined);
    setBusy(true);
    try {
      setError(await workerAction(m.id, action, command) ?? '');
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); }
  };
  return <section className="bg-worker" aria-label={task.name}>
    <div className="bg-row">
      <strong>{task.name}</strong>
      <span className="bg-status" data-active={working(m) || verifying || undefined}>{status[0].toUpperCase() + status.slice(1)}</span>
      <button className="btn btn-sm bg-end" onClick={() => enter(m.id)}>{m.status === 'awaiting' ? 'Respond in chat' : 'Open chat'}</button>
    </div>
    <div className="bg-row bg-muted">
      <span>{[PROVIDER_NAME[m.provider], modelNameById(m.model, models)].filter(Boolean).join(' · ')}</span>
      {m.lane && <span><Icon name="branch" size={14} /> {m.lane.branch}</span>}
      {m.provider !== 'demo' && m.usage.costUsd !== undefined && <span>${m.usage.costUsd.toFixed(2)}</span>}
    </div>
    {!!task.paths.length && <div className="bg-muted">Scope · {task.paths.join(', ')}</div>}
    {task.autoReview && <span className="bg-muted">First-turn review requested · {reviewer}</span>}
    {task.check && <div className="bg-muted">Check · {task.check.detail}</div>}
    {task.review && <div className="bg-muted">{reviewer} review · {task.review.detail}</div>}
    {m.lane && !task.outcome && (verifying
      ? <div><button className="btn btn-sm" onClick={() => void act('cancel')}>Stop verification</button></div>
      : working(m) ? null : position >= 0 ? <div className="bg-row">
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
    {confirm && !working(m) && <div className="bg-row bg-muted">
      {confirm === 'land' ? 'Apply verified changes to the current local branch?' :
        reviewer === 'Demo' ? 'Run a simulated review?' : 'Send this lane to ' + reviewer + ' for one read-only review? Usage charges may apply.'}
      <button className="btn btn-sm" onClick={() => setConfirm(undefined)}>Cancel</button>
      <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => void act(confirm)}>Confirm {confirm}</button>
    </div>}
    {error && <div role="alert">{error}</div>}
  </section>;
}
