import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { ModelInfo, ProviderId } from '@shared/protocol';
import type { RemoteInbox, RemoteOperation, RemoteTask } from '@shared/remote-brigade';
import { bridge } from '@/lib/bridge';
import { useStore } from '@/state/store';
import { openSession } from '@/state/actions';

const stack: CSSProperties = { display: 'grid', gap: 10, minWidth: 0, overflowWrap: 'anywhere' };
const row: CSSProperties = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' };
const hint: CSSProperties = { color: 'var(--text-2)', fontSize: 'var(--t-small)', lineHeight: 1.55 };
type Run = (op: RemoteOperation) => Promise<boolean>;

export function RemoteBrigade({ coordinatorId }: { coordinatorId: string }) {
  const [inbox, setInbox] = useState<RemoteInbox | null>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [task, setTask] = useState('');
  const [role, setRole] = useState('');
  const [model, setModel] = useState('');
  const sending = useRef(false);
  const version = useRef(0);
  const draft = useRef<{ id: string; key: string } | undefined>(undefined);
  const cwd = useStore(s => s.sessions[coordinatorId]?.cwd);

  const run: Run = useCallback(async (op: RemoteOperation) => {
    if (sending.current) return false;
    const request = ++version.current;
    if (op.action !== 'list') {
      sending.current = true;
      setBusy(true);
      setError('');
    }
    try {
      const next = await bridge.call('brigade.link', { ...op, coordinatorId });
      if (version.current === request) setInbox(next);
      return true;
    } catch (e) {
      if (version.current === request) setError(e instanceof Error ? e.message : 'Could not read the private link.');
      return false;
    } finally {
      if (op.action !== 'list') {
        sending.current = false;
        setBusy(false);
      }
    }
  }, [coordinatorId]);

  useEffect(() => {
    setInbox(undefined);
    void run({ action: 'list' });
    return () => { version.current++; };
  }, [run]);
  useEffect(() => {
    if (!inbox || busy) return;
    let reading = false;
    const refresh = async () => {
      if (document.hidden || reading) return;
      reading = true;
      try { await run({ action: 'list' }); } finally { reading = false; }
    };
    const timer = setInterval(refresh, 10000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [inbox, busy, run]);

  async function send() {
    const key = JSON.stringify([task, role, model]);
    if (draft.current?.key !== key) draft.current = { id: crypto.randomUUID(), key };
    if (await run({ action: 'send', id: draft.current.id, task: task.trim(),
      role: role.trim() || undefined, model: model.trim() || undefined })) {
      draft.current = undefined;
      setTask('');
      setRole('');
      setModel('');
    }
  }

  if (inbox === null) return <div style={stack}>
    <strong>Connect two computers</strong>
    <p style={hint}>On each desktop, set BRIGADE_LINK_DIR to a private shared folder. Give each computer a BRIGADE_MACHINE name and set BRIGADE_PEER to the other name.</p>
    <p style={hint}>Set BRIGADE_KEY_FILE to an absolute local file outside the share. Use the same random secret of at least 32 characters on both computers. Restart both apps. The share must protect the contents of requests and reports.</p>
  </div>;

  return <div style={stack}>
    <div style={row}>
      <strong style={{ flex: 1 }}>{inbox ? inbox.machine + ' ↔ ' + inbox.peer : 'Checking link…'}</strong>
      <button className="btn btn-sm" disabled={busy} onClick={() => { setError(''); void run({ action: 'list' }); }}>Refresh</button>
    </div>
    {error && <div role="alert" style={{ color: 'var(--red)' }}>{error}</div>}
    {inbox && <>
      <textarea aria-label="Task for linked computer" className="field" rows={3} disabled={busy} maxLength={8000}
        value={task} onChange={e => setTask(e.target.value)} placeholder="Describe the task for the other computer" />
      <div style={row}>
        <input aria-label="Specialist role" className="field" style={{ flex: '1 1 125px' }} placeholder="Role (optional)"
          value={role} maxLength={100} disabled={busy} onChange={e => setRole(e.target.value)} />
        <input aria-label="Suggested remote model" className="field" style={{ flex: '1 1 125px' }} placeholder="Suggested model"
          value={model} maxLength={128} disabled={busy} onChange={e => setModel(e.target.value)} />
        <button className="btn btn-sm btn-primary" disabled={busy || !task.trim() || task.trimStart().startsWith('/')} onClick={() => void send()}>Send to {inbox.peer}</button>
      </div>
      <div style={hint}>Only the entered details are shared. Omit secrets. The receiver chooses a local project and model before work starts.</div>
      {!inbox.tasks.length && <p style={hint}>No requests on this link yet.</p>}
      {inbox.tasks.map(item => <RemoteRow key={coordinatorId + item.id} item={item} cwd={cwd}
        incoming={item.to === inbox.machine} busy={busy} run={run} />)}
    </>}
  </div>;
}

export function RemoteRow({ item, incoming, cwd, busy, run }: {
  item: RemoteTask; incoming: boolean; cwd?: string; busy: boolean; run: Run;
}) {
  const providers = useStore(s => s.providers);
  const [provider, setProvider] = useState<ProviderId | ''>('');
  const [model, setModel] = useState('');
  const [models, setModels] = useState<ModelInfo[]>();
  const [approved, setApproved] = useState(false);
  const [result, setResult] = useState('');
  const [status, setStatus] = useState<'running' | 'completed' | 'failed' | 'stopped'>('running');
  const { id, worker, stopRequested } = item;
  const pending = item.status === 'pending';
  const running = item.status === 'running';
  const active = worker?.busy || worker?.queued;
  const label = pending ? (item.receivedAt ? 'Awaiting approval' : 'Sent') : item.status;
  useEffect(() => { setApproved(false); }, [cwd, item.task, item.role, item.provider, item.model]);
  useEffect(() => {
    if (!provider || !pending || stopRequested) return;
    let current = true;
    void bridge.call('provider.caps', { provider, cwd })
      .then(caps => { if (current) setModels(caps.models.filter(m => m.picker !== false)); })
      .catch(() => { if (current) setModels([]); });
    return () => { current = false; };
  }, [provider, cwd, pending, stopRequested]);
  return <article style={{ ...stack, borderTop: '1px solid var(--line-2)', paddingTop: 14, marginTop: 6 }}>
    <div style={row}>
      <strong>{incoming ? 'From ' + item.from : 'To ' + item.to}</strong>
      <span style={hint}>{[item.role, item.provider, item.model].filter(Boolean).join(' · ')}</span>
      <span style={{ ...hint, marginLeft: 'auto' }}>{label} · {new Date(item.updatedAt).toLocaleTimeString()}</span>
    </div>
    <div style={{ whiteSpace: 'pre-wrap', userSelect: 'text' }}>{item.task}</div>
    {item.result && <div style={{ ...hint, whiteSpace: 'pre-wrap', userSelect: 'text' }}>Report · {item.result}</div>}
    {stopRequested && (pending || running) && <strong role="status">Stop requested · awaiting confirmation</strong>}
    {!incoming && (pending || running) && !stopRequested && <div><button className="btn btn-sm" disabled={busy}
      onClick={() => void run({ action: 'stop', id })}>Request stop</button></div>}
    {item.starting && <div role="status" style={hint}>Starting local worker…</div>}
    {incoming && !item.starting && pending && !stopRequested && <>
      <div style={hint}>Local project · {cwd}</div>
      <div style={row}>
        <select aria-label="Local provider" className="field" style={{ flex: '1 1 125px' }} value={provider}
          onChange={e => { setProvider(e.target.value as ProviderId); setModel(''); setModels(undefined); setApproved(false); }}>
          <option value="">Choose a provider</option>
          {Object.values(providers).map(p => p && <option key={p.id} value={p.id} disabled={p.id !== 'demo' && (!p.installed || !p.auth.loggedIn)}>{p.name}</option>)}
        </select>
        <select aria-label="Local model" className="field" style={{ flex: '1 1 125px' }} value={model} disabled={!models?.length}
          onChange={e => { setModel(e.target.value); setApproved(false); }}>
          <option value="">{provider && !models ? 'Reading models…' : models && !models.length ? 'No models available' : 'Choose a local model'}</option>
          {models?.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </div>
      <label style={hint}><input type="checkbox" checked={approved} onChange={e => setApproved(e.target.checked)} /> I approve this task in an isolated worktree and any usage charges for the selected model.</label>
      <div style={row}>
        <button className="btn btn-sm btn-primary" disabled={busy || !approved || !provider || !model.trim() || item.task.trimStart().startsWith('/')}
          onClick={() => provider && void run({ action: 'approve', id, provider, model, task: item.task, approved: true })}>Start local worker</button>
        <button className="btn btn-sm" disabled={busy} onClick={() => void run({ action: 'decline', id })}>Decline</button>
      </div>
    </>}
    {incoming && !item.starting && pending && stopRequested && <div><button className="btn btn-sm" disabled={busy}
      onClick={() => void run({ action: 'confirmCancellation', id })}>Confirm cancellation</button></div>}
    {item.otherProject && <div style={hint}>Managed by another local coordinator.</div>}
    {worker && <div style={row}>
      <button className="btn btn-sm" onClick={() => openSession(worker.id)}>Open worker · {worker.status}</button>
      {running && worker.busy && <button className="btn btn-sm btn-danger" disabled={busy}
        onClick={() => void run({ action: 'interrupt', id })}>Stop local work</button>}
    </div>}
    {incoming && !item.starting && running && !item.otherProject && <>
      {worker?.queued && <div style={hint}>Open the worker to send or remove queued messages before sharing a final report.</div>}
      {!worker && <div style={hint}>No local worker found. Check existing sessions before reporting an interruption.</div>}
      <textarea aria-label="Report for sender" className="field" rows={2} maxLength={4000} placeholder="Share a brief report without secrets. Chat and files stay local."
        value={result} disabled={busy} onChange={e => setResult(e.target.value)} />
      <div style={row}>
        <select aria-label="Result status" className="field" style={{ flex: '1 1 125px' }} value={status} onChange={e => setStatus(e.target.value as typeof status)}>
          <option value="running" disabled={!worker}>In progress</option><option value="completed" disabled={!worker || worker.status === 'error' || !!active}>Completed</option>
          <option value="failed" disabled={!!active}>Failed</option><option value="stopped" disabled={!!active}>Stopped</option>
        </select>
        <button className="btn btn-sm" disabled={busy || (!worker && ['running', 'completed'].includes(status)) || (!!active && status !== 'running') || (worker?.status === 'error' && status === 'completed')}
          onClick={async () => { if (await run({ action: 'report', id, status, result })) setResult(''); }}>Share status and report</button>
      </div>
    </>}
  </article>;
}
