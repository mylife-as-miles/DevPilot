import { useEffect, useRef, useState } from 'react';
import { sameCheck, type CheckTrial, type CheckView } from '@shared/project-checks';
import { Collapse } from '@/components/Collapse';
import { Card, Empty, Row, Skeleton, useContextTarget } from '@/features/settings/parts';
import { Icon } from '@/icons';
import { tildePath } from '@/lib/format';
import { quietFocus } from '@/lib/quiet-focus';
import { setSettings } from '@/state/actions';
import { useStore } from '@/state/store';
import { IconButton, PathLabel, Spinner, Switch } from '@/ui';
import { allowCheck, refreshChecks, removeCheck, saveCheck, setCheckOff, useChecks, useTrials } from './checks-store';
import { CheckForm } from './CheckForm';
import { Command } from './Command';
import { STARTERS, type Starter } from './starters';
import { checkCode, places, whereWords } from './words';
import './checks.css';

/**
 * Settings › Checks: whether Devpilot looks at what agents write, and the checks of the project in use
 * (`.devpilot/checks.json`). A row says what the check says, what it looks for and how many places break
 * it today; it opens in place to be changed.
 */
export function Checks() {
  const { cwd } = useContextTarget();
  const on = useStore((s) => s.settings.projectChecks !== false);
  const proof = useStore((s) => !!s.settings.proofAlways);
  return (
    <div className="set-stack">
      <Card>
        <Row label="Check what agents write">
          <Switch checked={on} onChange={(v) => void setSettings({ projectChecks: v })} label="Check what agents write" />
        </Row>
        <Row label="Ask for proof with every change" help="Uses more tokens.">
          <Switch checked={proof} onChange={(v) => void setSettings({ proofAlways: v })} label="Ask for proof with every change" />
        </Row>
      </Card>
      {cwd ? <ProjectList key={cwd} cwd={cwd} /> : <NoFolder />}
    </div>
  );
}

function NoFolder() {
  const setUi = useStore((s) => s.setUi);
  return (
    <div className="card set-card">
      <Empty>
        Choose a project folder to see its checks.
        <button type="button" className="btn btn-sm" style={{ marginTop: 12 }} onClick={() => setUi({ settings: null, projectPicker: true })}>
          <Icon name="folder-plus" size={14} />
          Open a folder
        </button>
      </Empty>
    </div>
  );
}

/** The ready ones the project does not have yet, under their own id or another. */
const left = (views: CheckView[]) => STARTERS.filter((s) => !views.some(({ check }) => check.id === s.check.id || sameCheck(check, s.check)));

function ProjectList({ cwd }: { cwd: string }) {
  const { state, error } = useChecks(cwd);
  const home = useStore((s) => s.home);
  const trialOf = useTrials(cwd, state);
  /** The check being changed, `''` for a new one. */
  const [editing, setEditing] = useState<string | null>(null);
  // The ready ones stand for a project that has none, and stay while the page is open: several can be added.
  const [ready, setReady] = useState(false);
  const add = useRef<HTMLButtonElement>(null);
  const back = useRef(false);
  const closeNew = () => {
    back.current = true;
    setEditing(null);
  };
  // What had the focus is gone (the form, a deleted check): the key above the list takes it, once it can.
  useEffect(() => {
    if (editing === null && back.current) add.current?.focus({ preventScroll: true });
    back.current = false;
  }, [editing]);
  const empty = !!state && state.checks.length === 0;
  // Not where the file itself is broken: nothing can be added to it until it is mended.
  const bare = empty && !state.problems.length;
  useEffect(() => {
    if (bare) setReady(true);
  }, [bare]);

  if (!state)
    return (
      <div className="card set-card">
        {error ? (
          <Empty>
            {error}
            <button type="button" className="btn btn-sm" style={{ marginTop: 12 }} onClick={() => void refreshChecks(cwd)}>
              Try again
            </button>
          </Empty>
        ) : (
          <Skeleton rows={2} />
        )}
      </div>
    );

  const taken = state.checks.map((v) => v.check.id);
  const starters = left(state.checks);
  return (
    <>
      <section className="set-group">
        <header className="set-group-head">
          <h3 className="set-group-title chk-project">
            <PathLabel fit path={tildePath(state.root, home)} title={state.root} />
            {!empty && <span className="set-group-count num">{state.checks.length}</span>}
          </h3>
          <div className="set-group-aside chk-asides">
            {!ready && starters.length > 0 && (
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setReady(true)}>
                Ready checks
              </button>
            )}
            <button type="button" ref={add} className="btn btn-sm" disabled={editing === ''} onClick={() => setEditing('')}>
              <Icon name="plus" size={14} />
              Add check
            </button>
          </div>
        </header>
        {bare && editing !== '' && <p className="chk-none">This project has no checks yet.</p>}
        <div className="card set-card chk-list-card" data-spot hidden={empty && editing !== ''}>
          <Collapse open={editing === ''}>
            <div className="chk-new">
              <CheckForm
                cwd={cwd}
                taken={taken}
                submit="Add check"
                onSubmit={async (check) => {
                  const why = await saveCheck(cwd, check);
                  if (!why) closeNew();
                  return why;
                }}
                onCancel={closeNew}
              />
            </div>
          </Collapse>
          {!empty && (
            <ul className="chk-list" aria-label="Checks">
              {state.checks.map((v) => (
                <CheckRow key={v.check.id} cwd={cwd} view={v} trial={trialOf(v.check)} open={editing === v.check.id} onOpen={() => setEditing(v.check.id)} onClose={() => setEditing(null)} onGone={() => add.current?.focus({ preventScroll: true })} />
              ))}
            </ul>
          )}
        </div>
        {state.problems.length > 0 && (
          <ul className="chk-problems">
            {state.problems.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        )}
      </section>
      {ready && starters.length > 0 && (
        <Card title="Ready to add">
          <ul className="chk-list">
            {starters.map((s) => (
              <StarterRow key={s.check.id} cwd={cwd} starter={s} />
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

function CheckRow({ cwd, view, trial, open, onOpen, onClose, onGone }: { cwd: string; view: CheckView; trial?: CheckTrial; open: boolean; onOpen: () => void; onClose: () => void; onGone: () => void }) {
  const { check, allowed } = view;
  const [asking, setAsking] = useState(false);
  const pencil = useRef<HTMLSpanElement>(null);
  // A command that came with the repository: until it is allowed here there is nothing to switch.
  const waits = check.kind === 'command' && !allowed;
  // Closed again, the row's own button has the focus back.
  const back = useRef(false);
  const close = () => {
    back.current = true;
    onClose();
  };
  useEffect(() => {
    if (!open && back.current) pencil.current?.querySelector('button')?.focus({ preventScroll: true });
    back.current = false;
  }, [open]);
  return (
    <li className="chk-item" data-off={check.off || undefined}>
      <Collapse open={!open}>
        <div className="chk-row" data-waits={waits || undefined}>
          <div className="chk-row-text">
            <div className="chk-row-say" title={check.say}>
              {check.say}
            </div>
            {!waits && (
              <div className="chk-row-what">
                <code className="chk-row-code truncate" title={checkCode(check)}>
                  {checkCode(check)}
                </code>
                <span className="chk-row-where truncate" title={whereWords(check)}>
                  {whereWords(check)}
                </span>
              </div>
            )}
          </div>
          {asking ? (
            <span
              className="chk-row-ask"
              role="group"
              aria-label="Delete this check"
              data-escape-scope=""
              onKeyDown={(e) => {
                if (e.key !== 'Escape') return;
                e.stopPropagation();
                setAsking(false);
              }}
            >
              <button type="button" className="btn btn-sm" ref={quietFocus} onClick={() => setAsking(false)}>
                Cancel
              </button>
              <button type="button" className="btn btn-sm btn-danger" onClick={() => void removeCheck(cwd, check.id).then((ok) => (ok ? onGone() : setAsking(false)))}>
                Delete
              </button>
            </span>
          ) : (
            <>
              <span className="chk-row-end">
                {check.kind === 'ban' && !check.off && <Today trial={trial} />}
                <span className="chk-row-acts" ref={pencil}>
                  <IconButton icon="pencil" label="Edit" size={14} onClick={onOpen} />
                  <IconButton icon="trash" label="Delete" size={14} onClick={() => setAsking(true)} />
                </span>
              </span>
              {!waits && <Switch checked={!check.off} onChange={(v) => void setCheckOff(cwd, check, !v)} label={check.say} />}
            </>
          )}
        </div>
        {waits && check.kind === 'command' && <Allow cwd={cwd} id={check.id} run={check.run} />}
      </Collapse>
      <Collapse open={open}>
        <div className="chk-row-form">
          <CheckForm
            cwd={cwd}
            check={check}
            saved
            submit="Save"
            aside={
              check.kind === 'command' && allowed ? (
                <button type="button" className="chk-open" onClick={() => void allowCheck(cwd, check.id, check.run, false)}>
                  Stop allowing it on this computer
                </button>
              ) : undefined
            }
            onSubmit={async (next) => {
              const why = await saveCheck(cwd, next, check.id);
              if (!why) close();
              return why;
            }}
            onCancel={close}
          />
        </div>
      </Collapse>
    </li>
  );
}

/** How many places break a check today: a figure, or that its pattern no longer works. */
function Today({ trial }: { trial?: CheckTrial }) {
  if (!trial) return null;
  if (trial.error || !trial.ok)
    return (
      <span className="chk-row-today" title={trial.error}>
        Does not work
      </span>
    );
  const n = trial.existing ?? 0;
  return n ? <span className="chk-row-today num">{places(n, trial.more)}</span> : null;
}

/** A command from the project's file: it runs only once the person allowed exactly these words on this computer. */
function Allow({ cwd, id, run }: { cwd: string; id: string; run: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="chk-allow">
      <Command run={run} />
      <div className="chk-allow-foot">
        <span className="chk-allow-word">Does not run yet</span>
        <button
          type="button"
          className="btn btn-sm"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void allowCheck(cwd, id, run, true).finally(() => setBusy(false));
          }}
        >
          Allow on this computer
        </button>
      </div>
    </div>
  );
}

function StarterRow({ cwd, starter }: { cwd: string; starter: Starter }) {
  const [busy, setBusy] = useState(false);
  const row = useRef<HTMLLIElement>(null);
  const add = async () => {
    setBusy(true);
    const next = row.current?.nextElementSibling ?? row.current?.previousElementSibling;
    const why = await saveCheck(cwd, starter.check);
    setBusy(false);
    if (why) useStore.getState().toast(why, 'error');
    // An added one leaves the list: its neighbour's key takes the focus.
    else next?.querySelector('button')?.focus({ preventScroll: true });
  };
  return (
    <li className="chk-item" ref={row}>
      <div className="chk-row">
        <div className="chk-row-text">
          <div className="chk-row-say">{starter.name}</div>
          <div className="chk-row-what">
            <code className="chk-row-code truncate" title={starter.check.bad}>
              {starter.check.bad}
            </code>
          </div>
        </div>
        <button type="button" className="btn btn-sm" disabled={busy} aria-label={`Add: ${starter.name}`} onClick={() => void add()}>
          {busy && <Spinner size={12} />}
          Add
        </button>
      </div>
    </li>
  );
}
