import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ChecksState, CheckTrial, ProjectCheck } from '@shared/project-checks';
import { bridge } from '@/lib/bridge';
import { mayCall } from '@/lib/remote';
import { useStore } from '@/state/store';

/**
 * The checks of a project as the bridge reads them (`checks.*`, `server/services/project-checks.ts`), for
 * Settings › Checks, the proposal card and the rows of what the checks found. Kept per project root: several
 * folders (a chat in a subfolder) share one project. Read when Settings opens and again on `checks.updated`.
 */

const states = new Map<string, ChecksState>();
/** Folder asked for → its project's root. */
const roots = new Map<string, string>();
const errors = new Map<string, string>();
/** What trying a check found, by project and by what was tried. */
const trials = new Map<string, CheckTrial>();
const TRIALS_MAX = 400;
const listeners = new Set<() => void>();
let rev = 0;

function changed() {
  rev++;
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

function put(cwd: string, state: ChecksState): ChecksState {
  roots.set(cwd, state.root);
  states.set(state.root, state);
  errors.delete(cwd);
  changed();
  return state;
}

const words = (err: unknown) => (err as Error)?.message ?? String(err);
const fail = (err: unknown) => useStore.getState().toast(words(err), 'error');

const stateOf = (cwd: string | null): ChecksState | null => (cwd ? (states.get(roots.get(cwd) ?? '') ?? null) : null);

/** The checks of the project `cwd` belongs to: null until the bridge answered, `error` when it could not read them. */
export function useChecks(cwd: string | null): { state: ChecksState | null; error: string | null } {
  useSyncExternalStore(subscribe, () => rev);
  useEffect(() => {
    if (cwd) void refreshChecks(cwd);
  }, [cwd]);
  return { state: stateOf(cwd), error: (cwd && errors.get(cwd)) || null };
}

export async function refreshChecks(cwd: string): Promise<ChecksState | null> {
  try {
    return put(cwd, await bridge.call('checks.list', { cwd }));
  } catch (err) {
    errors.set(cwd, words(err));
    changed();
    return null;
  }
}

// The file changed (here, by an agent, or by hand): read again only where it is shown.
bridge.on((e) => {
  if (e.type !== 'checks.updated') return;
  const cwd = [...roots].find(([, root]) => root === e.root)?.[0];
  if (!cwd) return;
  if (listeners.size) void refreshChecks(cwd);
  else states.delete(e.root);
});
bridge.onStatus((s) => {
  if (s !== 'open' || !listeners.size) return;
  for (const cwd of new Set(roots.keys())) void refreshChecks(cwd);
});

/** The project's root, for a path a report names from there. A paired browser is not told it: the folder itself then. */
export async function projectRoot(cwd: string): Promise<string> {
  const known = roots.get(cwd);
  if (known || !mayCall('checks.list')) return known ?? cwd;
  return (await refreshChecks(cwd))?.root ?? cwd;
}

// ───────────────────────────── trying a check ─────────────────────────────

/** Tries a check on the project as it is now; writes nothing. Throws the bridge's words. */
export const testCheck = (cwd: string, check: ProjectCheck): Promise<CheckTrial> => bridge.call('checks.test', { cwd, check });

/** What a trial depends on: the project and the pattern with its files, never the words. */
const trialKey = (root: string, c: ProjectCheck) => JSON.stringify([root, c.kind, c.kind === 'ban' ? [c.pattern, !!c.ignoreCase, c.files, c.except, c.bad, c.good] : [c.run, c.files]]);

/**
 * How many places break each check today, asked one check after another while the page is open (each time
 * it opens: the code moves on). The last figure stands until the new one is here. Commands are never
 * tried: that would run them.
 */
export function useTrials(cwd: string | null, state: ChecksState | null): (check: ProjectCheck) => CheckTrial | undefined {
  useSyncExternalStore(subscribe, () => rev);
  const [asked] = useState(() => new Set<string>());
  useEffect(() => {
    if (!cwd || !state) return;
    let live = true;
    void (async () => {
      for (const { check } of state.checks) {
        const key = trialKey(state.root, check);
        if (check.kind !== 'ban' || check.off || asked.has(key)) continue;
        const trial = await testCheck(cwd, check).catch(() => null);
        if (!live) return;
        asked.add(key);
        if (!trial) continue;
        trials.delete(key);
        trials.set(key, trial);
        if (trials.size > TRIALS_MAX) trials.delete(trials.keys().next().value!);
        changed();
      }
    })();
    return () => {
      live = false;
    };
  }, [cwd, state, asked]);
  return (check) => (state ? trials.get(trialKey(state.root, check)) : undefined);
}

// ───────────────────────────── changing them ─────────────────────────────

/** Adds a check, or replaces the one with the id `replaces`; answers why not for the form to say. */
export async function saveCheck(cwd: string, check: ProjectCheck, replaces?: string): Promise<string | null> {
  try {
    const r = await bridge.call('checks.save', { cwd, check, ...(replaces !== undefined && { replaces }) });
    put(cwd, r.state);
    return r.ok ? null : (r.error ?? 'Could not save the check.');
  } catch (err) {
    return words(err);
  }
}

/** Switches a check on or off; the row shows it at once and goes back when it could not be saved. */
export async function setCheckOff(cwd: string, check: ProjectCheck, off: boolean): Promise<void> {
  const before = stateOf(cwd);
  const next: ProjectCheck = { ...check };
  if (off) next.off = true;
  else delete next.off;
  if (before) put(cwd, { ...before, checks: before.checks.map((v) => (v.check === check ? { ...v, check: next } : v)) });
  const error = await saveCheck(cwd, next, check.id);
  if (!error) return;
  if (before) put(cwd, before);
  fail(error);
}

export async function removeCheck(cwd: string, id: string): Promise<boolean> {
  try {
    put(cwd, await bridge.call('checks.remove', { cwd, id }));
    return true;
  } catch (err) {
    fail(err);
    return false;
  }
}

/** Allows exactly the command that was shown to run here, or takes that back. */
export async function allowCheck(cwd: string, id: string, run: string, allow: boolean): Promise<void> {
  try {
    put(cwd, await bridge.call('checks.allow', { cwd, id, run, allow }));
  } catch (err) {
    fail(err);
  }
}

// ───────────────────────────── in a chat ─────────────────────────────

/** Answers a proposed check; `check` when the person changed it first. Answers why it did not go through. */
export async function decideCheck(sessionId: string, itemId: string, accept: boolean, check?: ProjectCheck): Promise<string | null> {
  try {
    const r = await bridge.call('checks.decide', { sessionId, itemId, accept, ...(check && { check }) });
    return r.ok ? null : (r.error ?? 'Could not save the check.');
  } catch (err) {
    return words(err);
  }
}

/** "Send again": the checks look at the chat's last turn once more, their rounds counted anew. */
export async function runChecks(sessionId: string): Promise<boolean> {
  try {
    const r = await bridge.call('checks.run', { sessionId });
    if (!r.ok) useStore.getState().toast(r.error ?? 'The checks could not run.');
    return r.ok;
  } catch (err) {
    fail(err);
    return false;
  }
}
