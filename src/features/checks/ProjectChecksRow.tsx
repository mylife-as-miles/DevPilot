import { memo, useState } from 'react';
import type { UntilEnd } from '@shared/protocol';
import type { ChecksReport } from '@shared/project-checks';
import { Collapse } from '@/components/Collapse';
import { CopyButton } from '@/components/CopyButton';
import { useTimeline } from '@/features/timeline/ctx';
import { Icon } from '@/icons';
import { useMayCall } from '@/lib/remote';
import { openSettings } from '@/state/actions';
import { useStore, type Store } from '@/state/store';
import { Spinner } from '@/ui';
import { runChecks } from './checks-store';
import { Places } from './Places';
import { groupReport, morePlaces, places, reportLine } from './words';
import './checks.css';

/**
 * What the project's checks found after a turn: one step-sized row, on the message Devpilot sent the
 * agent for it (`sent`) or where the rounds ended (`end`), opening to each check with its places.
 */
export const ProjectChecksRow = memo(function ProjectChecksRow({ report, sent, end, sessionId }: { report: ChecksReport; sent?: boolean; end?: UntilEnd; sessionId?: string }) {
  const { cwd } = useTimeline();
  const [open, setOpen] = useState(false);
  const line = reportLine(report, { sent, end });
  const failed = line.state === 'failed';

  return (
    <div className="tool chk-report" data-status={failed ? 'error' : 'done'}>
      <div className="chk-report-line">
        <button type="button" className="row-btn tool-row" aria-expanded={line.opens ? open : undefined} data-static={!line.opens || undefined} tabIndex={line.opens ? undefined : -1} onClick={() => line.opens && setOpen(!open)}>
          <span className="tool-icon">
            <Icon name={failed ? 'x-circle' : line.state === 'passed' ? 'check-circle' : 'check-square'} size={14} />
          </span>
          <span className="tool-title">{line.title}</span>
          {line.sub && <span className="tool-sub truncate">{line.sub}</span>}
          {(line.places > 0 || line.round) && (
            <span className="tool-meta">
              {line.places > 0 && <span className="num tool-fail">{places(line.places)}</span>}
              {line.round && <span className="num">{line.round}</span>}
            </span>
          )}
          {line.opens && <Icon name="caret-right" size={10} className="row-caret" />}
        </button>
        {line.state === 'quiet' && <OpenChecks />}
        {failed && end && sessionId && <SendAgain report={report} sessionId={sessionId} />}
      </div>
      {line.opens && (
        <Collapse open={open}>
          <div className="tool-details">
            <ReportBody report={report} cwd={cwd} quiet={line.state === 'quiet'} />
          </div>
        </Collapse>
      )}
    </div>
  );
});

/** `quiet`: nothing failed, so the row's own title already says what there is but the sentences. */
function ReportBody({ report, cwd, quiet }: { report: ChecksReport; cwd: string; quiet: boolean }) {
  return (
    <div className="chk-found vscroll">
      {groupReport(report).map((g) => (
        <section key={g.id} className="chk-group">
          <h4 className="chk-group-say">{g.say}</h4>
          {g.hits.length > 0 && <Places hits={g.hits} cwd={cwd} />}
          {g.command && (
            <div className="term" data-failed="">
              <div className="term-cmd">
                <span className="term-ps" aria-hidden>
                  $
                </span>
                <code className="term-line">{g.command.command}</code>
                <span className="term-side">
                  <span className="tool-exit">{g.command.timedOut ? 'timed out' : g.command.exitCode != null ? `exit ${g.command.exitCode}` : 'failed'}</span>
                  {g.command.output && <CopyButton text={g.command.output} label="Copy output" size={13} className="cb-btn term-copy" />}
                </span>
              </div>
              {g.command.output && (
                <div className="term-out chk-out vscroll">
                  <pre>{g.command.output}</pre>
                </div>
              )}
            </div>
          )}
        </section>
      ))}
      {!!report.more && <p className="chk-more">{morePlaces(report.more)}</p>}
      {report.noProof && <p className="chk-line">No proof was shown</p>}
      {report.edited && !quiet && (
        <p className="chk-line">
          The agent changed this project's checks
          <OpenChecks />
        </p>
      )}
      {/* For the person alone: the agent is never told of a check that could not be judged. */}
      {!!report.problems?.length && (
        <ul className="chk-unjudged">
          {report.problems.map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Where the person sees what the checks are now. */
function OpenChecks() {
  return (
    <button type="button" className="chk-open" onClick={() => openSettings('checks')}>
      Open checks
    </button>
  );
}

/**
 * The report still stands at the chat's end (the turn's own closing line may follow it): only then does
 * "Send again" mean these findings. A look at the last few roots, never at all of them: it runs on every write.
 */
function atEnd(s: Store, sessionId: string, report: ChecksReport): boolean {
  const d = s.data[sessionId];
  if (!d) return false;
  for (let i = d.roots.length - 1, left = 4; i >= 0 && left > 0; i--, left--) {
    const item = d.items[d.roots[i]];
    if (item?.type === 'notice' && item.until?.project === report) return true;
    if (item?.type !== 'turn' && item?.type !== 'notice') return false;
  }
  return false;
}

function SendAgain({ report, sessionId }: { report: ChecksReport; sessionId: string }) {
  const may = useMayCall('checks.run');
  const stands = useStore((s) => atEnd(s, sessionId, report));
  const rest = useStore((s) => {
    const m = s.sessions[sessionId];
    return !!m && !m.checking && (m.status === 'idle' || m.status === 'error');
  });
  const [busy, setBusy] = useState(false);
  if (!may || !stands) return null;
  return (
    <button
      type="button"
      className="btn btn-sm chk-again"
      disabled={busy || !rest}
      onClick={() => {
        setBusy(true);
        void runChecks(sessionId).finally(() => setBusy(false));
      }}
    >
      {busy && <Spinner size={12} />}
      Send again
    </button>
  );
}
