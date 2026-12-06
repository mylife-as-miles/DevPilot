import { useCallback, useEffect, useState } from 'react';
import type { CodeContextDelivery, CodeProductionStatus } from '@shared/code-intelligence';
import { codebase, useGraphRequest } from './codebase-client';

function GitRevision({ value }: { value: string }) {
  return <code title={value}>{value.slice(0, 12)}</code>;
}

export function CodeFileHistory({ sessionId, path, active, head, onUpdate }: {
  sessionId: string; path: string; active: boolean; head: string; onUpdate: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const request = useCallback(async () => {
    const history = await codebase.history(sessionId, path, 12);
    if (history.head !== head) throw new Error('The Git revision changed. Refresh the codebase graph to inspect its history.');
    return history;
  }, [sessionId, path, head]);
  const result = useGraphRequest(active && expanded ? request : undefined, 0, onUpdate);
  const history = result?.value;
  return <details className="cg-links" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>Git history</summary>
    {expanded && !result && <p className="cx-note" role="status">Reading committed history</p>}
    {result?.error && <p className="pm-error" role="alert">{result.error}</p>}
    {history && <>
      <p className="cx-note">History at <GitRevision value={history.head} />{history.shallow && ' · shallow checkout'}</p>
      {!history.items.length && <p className="cx-note">No committed changes found for this path.</p>}
      {!!history.items.length && <ul className="cg-list">
        {history.items.map(item => {
          const date = new Date(item.timestamp);
          return <li key={item.commit}>
            <GitRevision value={item.commit} /> <span className="pm-meta">· {item.change} · <time dateTime={date.toISOString()}>{date.toLocaleDateString()}</time></span>
            {item.previousPath && <div className="pm-meta">{item.previousPath} → {item.path}</div>}
          </li>;
        })}
      </ul>}
      {history.items.length === history.limit && <p className="cx-note">Showing the most recent {history.limit} changes.</p>}
    </>}
  </details>;
}

export function CodeMemoryFreshness({ sessionId, id, active }: { sessionId: string; id: string; active: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const request = useCallback(() => codebase.freshness(sessionId, id), [sessionId, id]);
  const result = useGraphRequest(active && expanded ? request : undefined);
  const comparison = result?.value?.comparison;
  return <details className="cg-links" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>Compare evidence with Git</summary>
    {expanded && !result && <p className="cx-note" role="status">Comparing evidence files</p>}
    {result?.error && <p className="pm-error" role="alert">{result.error}</p>}
    {result?.value && !comparison && <p className="cx-note">No Git comparison is available for this evidence.</p>}
    {comparison && <>
      <p className="pm-meta">Evidence <GitRevision value={comparison.basis} /> · Current commit <GitRevision value={comparison.head} /></p>
      <ul className="cg-list">{comparison.files.map(file => <li key={file.path}>
        {file.path} <span className="pm-meta">· {file.state}</span>
      </li>)}</ul>
    </>}
  </details>;
}

export function CodeContextIndicator({ sessionId, status, active }: { sessionId: string; status: CodeProductionStatus; active: boolean }) {
  const [delivery, setDelivery] = useState<CodeContextDelivery | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!active || !status.policy.context) return;
    let current = true;
    codebase.contextDelivery(sessionId).then(result => {
      if (!current) return;
      setDelivery(result);
      setError('');
    }).catch((failure: Error) => { if (current) setError(failure.message); });
    return () => { current = false; };
  }, [sessionId, status, active]);

  if (error) return <p className="pm-error" role="alert">{error}</p>;
  if (!delivery) return null;
  const time = new Date(delivery.at);
  return <details className="cg-links">
    <summary>Code graph context · {delivery.paths.length} {delivery.paths.length === 1 ? 'file' : 'files'}</summary>
    <p className="pm-meta">Commit <GitRevision value={delivery.commit} /> · <time dateTime={time.toISOString()}>{time.toLocaleString()}</time></p>
    <ul className="cg-list">{delivery.paths.map(path => <li key={path}>{path}</li>)}</ul>
    <pre className="cg-delivery" aria-label="Code graph context sent to the agent">{delivery.text}</pre>
  </details>;
}
