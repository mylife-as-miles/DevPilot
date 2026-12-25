import { Fragment, memo, useRef, useState } from 'react';
import type { ToolItem } from '@shared/protocol';
import type { CheckProposal, ProjectCheck } from '@shared/project-checks';
import { Collapse } from '@/components/Collapse';
import { useTimeline } from '@/features/timeline/ctx';
import { Icon } from '@/icons';
import { useMayCall } from '@/lib/remote';
import { focusComposer } from '@/state/hooks';
import { useStore } from '@/state/store';
import { cx } from '@/ui';
import { decideCheck } from './checks-store';
import { CheckForm } from './CheckForm';
import { Command } from './Command';
import { Places } from './Places';
import { existingWords, whereWords } from './words';
import './checks.css';

/**
 * A check the agent proposes (`propose_check`), where it proposed it. The agent has gone on: the card
 * waits for the person without holding anything, and one left unanswered saves nothing. Answered, it is
 * one line that opens to what it was.
 */
export const ProposalCard = memo(function ProposalCard({ item, sessionId }: { item: ToolItem; sessionId: string }) {
  const proposal = item.proposal!;
  const { check } = proposal;
  const { cwd } = useTimeline();
  const decides = useMayCall('checks.decide');
  // The answer stands from the press: the bridge writes the file meanwhile, and a refusal brings the card back.
  const [given, setGiven] = useState<'added' | 'declined'>();
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const edit = useRef<HTMLButtonElement>(null);
  const state = proposal.state === 'waiting' ? given : proposal.state;

  const answer = async (accept: boolean, changed?: ProjectCheck) => {
    // An edited check stays in its form until it is saved: its words are the person's, and a refusal stands beside them.
    if (!changed) setGiven(accept ? 'added' : 'declined');
    const why = await decideCheck(sessionId, item.id, accept, changed);
    if (!why) {
      setGiven(accept ? 'added' : 'declined');
      setEditing(false);
      focusComposer();
      return null;
    }
    if (!changed) {
      setGiven(undefined);
      useStore.getState().toast(why, 'error');
    }
    return why;
  };

  // Back on the card, "Edit" has the focus again: it is there from the next frame.
  const stopEditing = () => {
    setEditing(false);
    requestAnimationFrame(() => edit.current?.focus({ preventScroll: true }));
  };

  return (
    <div className="chk-proposal">
      <Collapse open={!!state}>
        <div className="tool" data-status={state === 'declined' ? 'cancelled' : 'done'}>
          <button type="button" className="row-btn tool-row" aria-expanded={open} onClick={() => setOpen(!open)}>
            <span className="tool-icon">
              <Icon name="check-square" size={14} />
            </span>
            <span className="tool-title">{state === 'declined' ? 'Not added' : 'Check added'}</span>
            <span className="tool-sub truncate">{check.say}</span>
            <Icon name="caret-right" size={10} className="row-caret" />
          </button>
          <Collapse open={open}>
            <div className="tool-details">
              <CheckFacts proposal={proposal} cwd={cwd} />
            </div>
          </Collapse>
        </div>
      </Collapse>
      <Collapse open={!state}>
        <section className="chk-card" data-spot aria-label={`Proposed check: ${check.say}`}>
          <Collapse open={editing}>
            <CheckForm cwd={cwd} check={check} submit="Add check" onSubmit={(changed) => answer(true, changed)} onCancel={stopEditing} />
          </Collapse>
          <Collapse open={!editing}>
            <h3 className="chk-card-title">
              <Icon name="check-square" size={16} className="chk-card-mark" />
              <span>{check.say}</span>
            </h3>
            <CheckFacts proposal={proposal} cwd={cwd} fresh />
            {decides ? (
              <div className="chk-card-foot">
                <button type="button" className="btn btn-ghost chk-card-no" onClick={() => void answer(false)}>
                  Not now
                </button>
                <button type="button" ref={edit} className="btn btn-ghost" onClick={() => setEditing(true)}>
                  Edit
                </button>
                {/* A plain key, not the view's ivory one: nothing waits for this answer. */}
                <button type="button" className="btn" onClick={() => void answer(true)}>
                  Add check
                </button>
              </div>
            ) : (
              <p className="chk-card-note">Add it at the desktop.</p>
            )}
          </Collapse>
        </section>
      </Collapse>
    </div>
  );
});

/** What a proposed check does: what it bans or runs, the lines it was tried on, where, and what breaks it today. */
function CheckFacts({ proposal, cwd, fresh }: { proposal: CheckProposal; cwd: string; fresh?: boolean }) {
  const { check, trial } = proposal;
  const [open, setOpen] = useState(false);
  const sample = trial.sample ?? [];
  const n = trial.existing ?? 0;
  return (
    <div className="chk-facts">
      {check.kind === 'ban' ? (
        <dl className="chk-try">
          <Fact label="Catches" code={check.bad} />
          {check.good && <Fact label="Allows" code={check.good} />}
        </dl>
      ) : (
        <Command run={check.run} />
      )}
      <dl className="chk-more-facts">
        {check.kind === 'ban' && <Fact label="Pattern" code={check.pattern + (check.ignoreCase ? '  (ignores case)' : '')} />}
        <Fact label={check.kind === 'ban' ? 'Files' : 'Runs'} text={whereWords(check)} />
      </dl>
      {fresh && check.kind === 'ban' && trial.error && <p className="chk-card-note">{trial.error}</p>}
      {/* As it was when it was proposed: once answered, the settings know better. */}
      {fresh &&
        check.kind === 'ban' &&
        !trial.error &&
        (n && sample.length ? (
          <div>
            <button type="button" className="chk-today" aria-expanded={open} onClick={() => setOpen(!open)}>
              {existingWords(trial)}
              <Icon name="caret-right" size={10} className="row-caret" />
            </button>
            <Collapse open={open}>
              <div className="chk-today-list vscroll">
                <Places hits={sample} cwd={cwd} more={Math.max(0, n - sample.length)} />
              </div>
            </Collapse>
          </div>
        ) : (
          <p className="chk-card-note">{existingWords(trial)}</p>
        ))}
      {check.kind === 'command' && fresh && <p className="chk-card-note">Adding it lets this command run on this computer.</p>}
    </div>
  );
}

function Fact({ label, code, text }: { label: string; code?: string; text?: string }) {
  return (
    <div className="chk-fact">
      <dt>{label}</dt>
      <dd className={cx(code !== undefined && 'chk-fact-code')}>
        {code ??
          text!.split(/(?<=,) /).map((part, i) => (
            <Fragment key={i}>
              {i > 0 && ' '}
              <span className="chk-glob">{part}</span>
            </Fragment>
          ))}
      </dd>
    </div>
  );
}
