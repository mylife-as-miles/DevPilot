import { PROVIDER_NAME } from '@/art/Logo';
import type { CheckpointEvidence, HandoverCheckpoint, HandoverManifest, HandoverTransfer, HandoverWorkspace, TaskProgress } from '@shared/handover';

export const transferState: Record<HandoverTransfer['state'], string> = {
  prepared: 'Ready for next message',
  offering: 'Waiting for provider receipt',
  delivered: 'Delivered',
  uncertain: 'Delivery uncertain',
  cancelled: 'Cancelled',
  superseded: 'Superseded',
};

export const canCancelTransfer = (state: HandoverTransfer['state']) => state === 'prepared' || state === 'uncertain';

export const asLabel = (value: string) => value.replaceAll('_', ' ');

export function Timestamp({ value }: { value: number }) {
  const time = new Date(value);
  return <time dateTime={time.toISOString()}>{time.toLocaleString()}</time>;
}

const captureReason: Record<HandoverCheckpoint['reason'], string> = {
  turn: 'Settled turn', interrupted: 'Interrupted turn', failed: 'Failed turn', limit: 'Provider limit',
  manual: 'Manual capture', agent: 'Agent checkpoint', delegate: 'Delegated work',
};

const gitState: Record<string, string> = {
  M: 'modified', A: 'added', D: 'deleted', R: 'renamed', C: 'copied', U: 'unmerged', T: 'type changed', '?': 'untracked',
};

function Workspace({ workspace, observed }: { workspace: HandoverWorkspace; observed: string[] }) {
  return <details className="ho-group">
    <summary>Captured workspace · {workspace.state}</summary>
    <div className="ho-body">
      <div className="ho-fields" aria-label="Workspace revision">
        <div><span>Branch</span><span>{workspace.branch || 'Unavailable'}</span></div>
        <div><span>Commit</span><code title={workspace.commit}>{workspace.commit.slice(0, 12) || 'Unavailable'}</code></div>
        <div><span>Worktree</span><code title={workspace.worktree}>{workspace.worktree.slice(0, 12) || 'Unavailable'}</code></div>
        {workspace.fingerprint && <div><span>Fingerprint</span><code title={workspace.fingerprint}>{workspace.fingerprint.slice(0, 12)}</code></div>}
        {workspace.operation && <div><span>Git operation</span><span>{workspace.operation}</span></div>}
      </div>
      {workspace.completeness !== 'complete' && <p className="cx-note">Workspace capture is {workspace.completeness}.</p>}
      {workspace.changes.length > 0 && <ul className="ho-list">
        {workspace.changes.map(change => <li key={change.path}>
          <code>{change.previousPath ? `${change.previousPath} → ` : ''}{change.path}</code>
          <span className="pm-meta">{[
            change.staged && `Staged ${gitState[change.staged] ?? change.staged}`,
            change.working && `Working tree ${gitState[change.working] ?? change.working}`,
            change.attribution === 'observed' ? 'Agent edit observed' : change.attribution === 'previously_dirty' ? 'Already changed at turn start' : 'Attribution unknown',
          ].filter(Boolean).join(' · ')}</span>
        </li>)}
      </ul>}
      {observed.length > 0 && <div className="ho-body">
        <h5>Observed agent edits</h5>
        <ul className="ho-list">{observed.map(path => <li key={path}><code>{path}</code></li>)}</ul>
      </div>}
    </div>
  </details>;
}

function Verification({ evidence, fingerprint }: { evidence: CheckpointEvidence[]; fingerprint?: string }) {
  if (!evidence.length) return <p className="cx-note">No verification results were captured.</p>;
  return <details className="ho-group">
    <summary>Verification evidence · {evidence.length}</summary>
    <ul className="ho-list">
      {evidence.map(record => <li key={record.id}>
        <span>{`${record.category} ${record.outcome}`}{record.exitCode !== undefined && ` · exit ${record.exitCode}`}</span>
        {record.outcome === 'succeeded' && <span className="pm-meta">
          {record.fingerprint && fingerprint
            ? record.fingerprint === fingerprint ? 'Observed against the captured workspace' : 'Potentially stale · workspace has changed'
            : 'Workspace freshness unknown'}
        </span>}
        <span className="pm-meta">Timeline item <code title={record.itemId}>{record.itemId.slice(0, 12)}</code></span>
      </li>)}
    </ul>
  </details>;
}

function Progress({ progress }: { progress: TaskProgress[] }) {
  const outstanding = progress.filter(item => item.state !== 'implemented');
  const implemented = progress.filter(item => item.state === 'implemented');
  if (!progress.length) return <p className="cx-note">No structured progress was captured.</p>;
  return <>
    {outstanding.length > 0 && <ProgressGroup label="Outstanding work" records={outstanding} />}
    {implemented.length > 0 && <ProgressGroup label="Reported implementation" records={implemented} />}
  </>;
}

function ProgressGroup({ label, records }: { label: string; records: TaskProgress[] }) {
  return <details className="ho-group">
    <summary>{label} · {records.length}</summary>
    <ul className="ho-list">
      {records.map((record, index) => <li key={`${record.source}:${index}`}>
        <span>{record.text}</span>
        <span className="pm-meta">{asLabel(record.state)} · {record.source === 'todo' ? 'todo' : `${record.source} report`}</span>
      </li>)}
    </ul>
  </details>;
}

export function CheckpointDetails({ checkpoint }: { checkpoint: HandoverCheckpoint }) {
  return <div className="ho-body">
    <p className="cx-note">{captureReason[checkpoint.reason]} · {PROVIDER_NAME[checkpoint.provider]} · <Timestamp value={checkpoint.createdAt} /></p>
    <p className="cx-note">Checkpoint <code title={checkpoint.id}>{checkpoint.id.slice(0, 12)}</code> · task revision {checkpoint.taskRevision}</p>
    <Progress progress={checkpoint.progress} />
    <Verification evidence={checkpoint.evidence} fingerprint={checkpoint.workspace.fingerprint} />
    <Workspace workspace={checkpoint.workspace} observed={checkpoint.observedFiles} />
  </div>;
}

const workspaceCompatibility: Record<HandoverManifest['compatibility'], string> = {
  same_worktree: 'Same worktree',
  changed_workspace: 'Workspace changed since the checkpoint',
  different_worktree: 'Different worktree',
  unavailable: 'Workspace compatibility unavailable',
};

export function HandoverPreview({ manifest, onMemory }: { manifest: HandoverManifest; onMemory: (id: string) => void }) {
  return <section className="ho-body" aria-label="Continuation preview">
    <div className="ho-fields">
      <div><span>Objective</span><span>{manifest.task.objective.text}</span></div>
      <div><span>Workspace</span><span>{workspaceCompatibility[manifest.compatibility]}</span></div>
      <div><span>Context</span><span>{manifest.delta ? 'Changes since the last delivery' : 'Initial task context'}</span></div>
    </div>
    {manifest.task.requirements.length > 0 && <details className="ho-group">
      <summary>Authoritative requirements · {manifest.task.requirements.length}</summary>
      <ul className="ho-list">{manifest.task.requirements.map(requirement => <li key={requirement.itemId}>{requirement.text}</li>)}</ul>
    </details>}
    <details className="ho-group">
      <summary>Source checkpoint</summary>
      <CheckpointDetails checkpoint={manifest.checkpoint} />
    </details>
    {!!manifest.memory.length && <details className="ho-group">
      <summary>Relevant memories · {manifest.memory.length}</summary>
      <ul className="ho-list">
        {manifest.memory.map(memory => <li key={memory.id}>
          <button type="button" className="ho-reference" onClick={() => onMemory(memory.id)}>{memory.title}</button>
          <span className="pm-meta">{asLabel(memory.kind)} · {asLabel(memory.verification)} · via {asLabel(memory.path)}</span>
          <span>{memory.content}</span>
        </li>)}
      </ul>
    </details>}
    {manifest.code && <details className="ho-group">
      <summary>Code references · {manifest.code.files.length}</summary>
      <p className="cx-note">Generation <code title={manifest.code.generation}>{manifest.code.generation.slice(0, 12)}</code> · commit <code title={manifest.code.commit}>{manifest.code.commit.slice(0, 12)}</code>{!manifest.code.complete && ' · partial index'}</p>
      <ul className="ho-list">{manifest.code.files.map(file => <li key={file.path}>
        <code>{file.path}</code>
        {!!file.symbols.length && <span className="pm-meta">Symbols · {file.symbols.join(', ')}</span>}
        {!!file.dependencies.length && <span className="pm-meta">Dependencies · {file.dependencies.join(', ')}</span>}
        {!!file.tests.length && <span className="pm-meta">Plausible tests · {file.tests.join(', ')}</span>}
      </li>)}</ul>
    </details>}
    {manifest.omitted.length > 0 && <details className="ho-group">
      <summary>Coverage notes · {manifest.omitted.length}</summary>
      <ul className="ho-list">{manifest.omitted.map(item => <li key={item}>{item}</li>)}</ul>
    </details>}
  </section>;
}

export function DeliveryReceipt({ transfer, onMemory }: { transfer: HandoverTransfer; onMemory: (id: string) => void }) {
  const sent = transfer.manifest;
  if (!sent) return <p className="cx-note">The provider accepted the message. No structured context receipt was recorded.</p>;
  return <section className="ho-body" aria-label="Delivered context receipt">
    <p className="cx-note">{sent.bytes.toLocaleString()} bytes accepted by {PROVIDER_NAME[transfer.to]} · {sent.delta ? 'delta' : 'initial context'}</p>
    <p className="cx-note">Task revision {sent.taskRevision} · checkpoint <code title={sent.checkpointId}>{sent.checkpointId.slice(0, 12)}</code></p>
    {sent.generation && <p className="cx-note">Code generation <code title={sent.generation}>{sent.generation.slice(0, 12)}</code></p>}
    {sent.files.length > 0 && <details className="ho-group">
      <summary>Delivered paths · {sent.files.length}</summary>
      <ul className="ho-list">{sent.files.map(path => <li key={path}><code>{path}</code></li>)}</ul>
    </details>}
    {sent.memory.length > 0 && <details className="ho-group">
      <summary>Delivered memory references · {sent.memory.length}</summary>
      <ul className="ho-list">{sent.memory.map(memory => <li key={memory.id}>
        <button type="button" className="ho-reference" onClick={() => onMemory(memory.id)}><code title={memory.id}>{memory.id.slice(0, 12)}</code></button>
        <span className="pm-meta">Delivery revision <Timestamp value={memory.revision} /></span>
      </li>)}</ul>
      <p className="cx-note">Opening a reference looks up the current project memory.</p>
    </details>}
    {sent.omitted.length > 0 && <details className="ho-group">
      <summary>Delivery coverage notes · {sent.omitted.length}</summary>
      <ul className="ho-list">{sent.omitted.map(item => <li key={item}>{item}</li>)}</ul>
    </details>}
  </section>;
}
