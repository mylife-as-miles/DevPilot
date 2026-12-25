import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { CHECK_BOUNDS, checkId, type CheckTrial, type ProjectCheck } from '@shared/project-checks';
import { Icon } from '@/icons';
import { quietFocus } from '@/lib/quiet-focus';
import { Segmented, Spinner } from '@/ui';
import { testCheck } from './checks-store';
import { checkOf, draftOf, existingWords, lacks, lacksForTrial, type CheckDraft } from './words';
import './checks.css';

/** Typing rests this long before the check is tried (ms). */
const TRY_AFTER_MS = 350;

/** What the bridge said about a draft, kept with the draft it is about. */
interface Verdict {
  of: string;
  trial: CheckTrial;
}

/**
 * One check as a form, both kinds: Settings adds and edits with it, and "Edit" on a proposed check
 * opens it. A pattern is tried on its own two lines and on the project while it is typed, by the bridge
 * (never here: a bad pattern would hang the window). A command is not tried: that would run it.
 */
export function CheckForm({
  cwd,
  check,
  saved,
  taken = [],
  submit,
  aside,
  onSubmit,
  onCancel,
}: {
  cwd: string;
  /** The check to change; absent, a new one, whose kind can be chosen. */
  check?: ProjectCheck;
  /** `check` is in the project's file already: its command runs as it was allowed, until it is changed here. */
  saved?: boolean;
  /** Ids in use, for a new check's own. */
  taken?: string[];
  submit: string;
  /** A quiet act of the check itself, under its fields. */
  aside?: ReactNode;
  /** Saves it; answers why it could not, or null. */
  onSubmit: (check: ProjectCheck) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [d, setDraft] = useState<CheckDraft>(() => draftOf(check));
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const status = useId();
  const set = (patch: Partial<CheckDraft>) => {
    setError('');
    setDraft((cur) => ({ ...cur, ...patch }));
  };

  // What the trial depends on: words typed in "what to do instead" ask nothing again.
  const tried = d.kind === 'ban' && !lacksForTrial(d) ? JSON.stringify([d.pattern, d.ignoreCase, d.bad, d.good, d.files, d.except]) : '';
  useEffect(() => {
    if (!tried) return;
    let live = true;
    const t = window.setTimeout(() => {
      testCheck(cwd, checkOf({ ...d, say: d.say.trim() || 'Check' }, check?.id ?? 'new-check')).then(
        (trial) => live && setVerdict({ of: tried, trial }),
        (err: Error) => live && setVerdict({ of: tried, trial: { ok: false, error: err.message } }),
      );
    }, TRY_AFTER_MS);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [tried, cwd]); // eslint-disable-line react-hooks/exhaustive-deps

  const trial = tried && verdict?.of === tried ? verdict.trial : null;
  const missing = lacks(d);
  const refused = error || (trial && !trial.ok ? (trial.error ?? 'This pattern cannot be used.') : '');
  const ready = !missing && !refused && !busy;
  // One line says where it stands: what is still missing, that it is being tried, why not, or what it found.
  const line = refused
    ? { tone: 'error', text: refused }
    : tried && !trial
      ? { tone: 'wait', text: 'Trying it' }
      : trial
        ? { tone: 'ok', text: missing ?? existingWords(trial) }
        : // Saved by the person's own hand, a command may run: the words say so before the button does it.
          { tone: undefined, text: missing ?? (d.kind === 'command' && !(saved && check?.kind === 'command' && d.run.trim() === check.run) ? 'This command will run on this computer.' : '') };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!ready) return;
    setBusy(true);
    const why = await onSubmit(checkOf(d, check?.id ?? checkId(d.say, taken), check?.off));
    setBusy(false);
    if (why) setError(why);
  };

  return (
    <form
      className="chk-form"
      aria-label={check ? 'Edit check' : 'New check'}
      data-escape-scope=""
      onSubmit={save}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing) return;
        e.stopPropagation();
        onCancel();
      }}
    >
      {!check && (
        <Segmented
          id="check-kind"
          className="chk-kind"
          value={d.kind}
          onChange={(kind) => set({ kind })}
          options={[
            { value: 'ban', label: 'Pattern' },
            { value: 'command', label: 'Command' },
          ]}
        />
      )}
      <label className="chk-field chk-wide">
        <span className="chk-label">What to do instead</span>
        <input ref={quietFocus} className="field" value={d.say} maxLength={CHECK_BOUNDS.say} placeholder="Focus the field when it mounts, not on a timer" onChange={(e) => set({ say: e.target.value })} />
      </label>
      {d.kind === 'ban' ? (
        <>
          <div className="chk-field chk-wide">
            <span className="chk-label-row">
              <label className="chk-label" htmlFor={`${status}-p`}>
                Pattern
              </label>
              <button type="button" role="checkbox" aria-checked={d.ignoreCase} className="chk-case" onClick={() => set({ ignoreCase: !d.ignoreCase })}>
                <span className="chk-tick" aria-hidden>
                  <Icon name="check" size={10} />
                </span>
                Ignore case
              </button>
            </span>
            <Code id={`${status}-p`} value={d.pattern} max={CHECK_BOUNDS.pattern} placeholder="setTimeout\(.*\.focus\(" invalid={!!trial && !trial.ok} describedBy={status} onChange={(pattern) => set({ pattern })} />
          </div>
          <label className="chk-field">
            <span className="chk-label">Must catch</span>
            <Code value={d.bad} max={CHECK_BOUNDS.example} placeholder="setTimeout(() => input.focus(), 0)" onChange={(bad) => set({ bad })} />
          </label>
          <label className="chk-field">
            <span className="chk-label">Must allow</span>
            <Code value={d.good} max={CHECK_BOUNDS.example} placeholder="input.focus()" onChange={(good) => set({ good })} />
          </label>
          <label className="chk-field">
            <span className="chk-label">Files</span>
            <input className="field" value={d.files} spellCheck={false} autoComplete="off" placeholder="Every text file" onChange={(e) => set({ files: e.target.value })} />
          </label>
          <label className="chk-field">
            <span className="chk-label">Except</span>
            <input className="field" value={d.except} spellCheck={false} autoComplete="off" placeholder="None" onChange={(e) => set({ except: e.target.value })} />
          </label>
        </>
      ) : (
        <>
          <label className="chk-field chk-wide">
            <span className="chk-label">Command</span>
            <Code value={d.run} max={CHECK_BOUNDS.run} placeholder="pnpm lint" onChange={(run) => set({ run })} />
          </label>
          <label className="chk-field chk-wide">
            <span className="chk-label">Runs after changes to</span>
            <input className="field" value={d.files} spellCheck={false} autoComplete="off" placeholder="Any file" onChange={(e) => set({ files: e.target.value })} />
          </label>
        </>
      )}
      {aside && <div className="chk-wide">{aside}</div>}
      <div className="chk-form-foot">
        <span id={status} className="chk-status" data-tone={line.tone} role="status">
          {line.tone === 'ok' && !missing && <Icon name="check" size={13} />}
          {line.text}
        </span>
        <span className="chk-form-acts">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={!ready}>
            {busy && <Spinner size={12} />}
            {submit}
          </button>
        </span>
      </div>
    </form>
  );
}

/** One line of code, shown whole however long it is: it wraps, and Enter sends the form as in any field. */
function Code({ id, value, max, placeholder, invalid, describedBy, onChange }: { id?: string; value: string; max: number; placeholder: string; invalid?: boolean; describedBy?: string; onChange: (v: string) => void }) {
  return (
    <textarea
      id={id}
      className="field chk-code"
      rows={1}
      value={value}
      maxLength={max}
      spellCheck={false}
      autoComplete="off"
      placeholder={placeholder}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      onChange={(e) => onChange(e.target.value.replace(/[\r\n]+/g, ' '))}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
        e.preventDefault();
        e.currentTarget.form?.requestSubmit();
      }}
    />
  );
}
