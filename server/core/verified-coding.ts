import type { UserItem } from '../../shared/protocol';
import type { CodingEvidence } from '../../shared/workflows';
import { acceptEvidence, captureLaws, checkProof, type CapturedLaws, type ProofResult } from '../verification';
import type { SessionRuntime } from './runtime';

export class VerificationBlocked extends Error {}

interface Run {
  card: UserItem;
  cwd: string;
  provider: string;
  controller: AbortController;
  phase: 'capturing' | 'ready' | 'running' | 'ended' | 'checking';
  initial?: CapturedLaws;
  before?: string;
  completedSteps?: Set<string>;
}

// A background agent or process can still change the code that the commands checked.
function settledChecks(rt: SessionRuntime, checks: CodingEvidence['checks']) {
  const { background, commands, serving, tracked } = rt.meta;
  return checks === 'passed' && (background || commands || serving || tracked) ? 'unverified' : checks;
}

function eligible(rt: SessionRuntime) {
  return !rt.meta.archived && !rt.meta.chat && !rt.meta.custom && !rt.meta.options?.readOnly &&
    rt.workMode !== 'plan' && rt.workMode !== 'read-only';
}

/** One desktop request owns the snapshot and evidence. A provider, a replay of its output
 * or a later check round cannot supply a digest, a command result or an acceptance verdict. */
export class VerifiedCoding {
  private runs = new Map<SessionRuntime, Run>();

  async prepare(rt: SessionRuntime, card: UserItem) {
    this.cancel(rt);
    const evidence: CodingEvidence = {
      status: 'pending', detail: 'Reading the original LAWS.bend.', checks: 'unverified', commands: 0, accepted: false,
    };
    if (!card.authored || card.remote || card.phoneSender || card.steered || rt.turnActive || rt.meta.archived) {
      throw new VerificationBlocked('Choose Verified Coding in its own turn in an active desktop chat.');
    }
    if (!eligible(rt)) {
      rt.patch<UserItem>(card.id, { verification: { ...evidence, status: 'unavailable', detail: 'Choose a local coding session outside plan or read-only mode.' } });
      return;
    }
    const previous = card.verification?.lawsDigest ?? rt.queue.find(q => q.id === card.id)?.lawsDigest;
    const run: Run = { card, cwd: rt.meta.cwd, provider: rt.meta.provider, controller: new AbortController(), phase: 'capturing' };
    this.runs.set(rt, run);
    rt.patch<UserItem>(card.id, { verification: { ...evidence, lawsDigest: previous } });
    try {
      const initial = await captureLaws(run.cwd, run.controller.signal);
      if (previous && previous !== initial.digest) throw new Error('LAWS.bend changed since the first attempt. Start a new request to use different laws.');
      run.initial = initial;
    } catch (err) {
      if (this.runs.get(rt) === run) {
        this.runs.delete(rt);
        const detail = (err instanceof Error ? err.message : 'Could not read the original LAWS.bend.') + ' Use Standard to draft laws before Verified Coding.';
        rt.patch<UserItem>(card.id, { verification: { ...evidence, lawsDigest: previous, status: 'unavailable', detail } });
        throw new VerificationBlocked(detail);
      }
    }
    if (this.runs.get(rt) !== run || !this.current(rt, run) || rt.turnActive) {
      this.cancel(rt, card);
      throw new VerificationBlocked('The chat stopped or changed before Verified Coding could start.');
    }
    run.phase = 'ready';
    rt.patch<UserItem>(card.id, { verification: {
      ...evidence, lawsDigest: run.initial?.digest,
      detail: 'Waiting for this turn and any approved project checks to finish.',
    } });
  }

  private current(rt: SessionRuntime, run: Run) {
    return rt.get(run.card.id) === run.card && rt.meta.cwd === run.cwd && rt.meta.provider === run.provider && eligible(rt);
  }

  turnStarted(rt: SessionRuntime) {
    const run = this.runs.get(rt);
    if (!run) return;
    if (run.phase !== 'ready' || !this.current(rt, run)) return this.cancel(rt);
    run.before = rt.items.findLast(i => i.type !== 'user')?.id;
    run.phase = 'running';
  }

  turnEnded(rt: SessionRuntime, consumed: string[]) {
    const run = this.runs.get(rt);
    if (!run) return;
    if (run.phase !== 'running' || consumed.length !== 1 || consumed[0] !== run.card.id || !this.current(rt, run)) return this.cancel(rt);
    run.completedSteps = new Set();
    for (let i = rt.items.length - 1; i >= 0; i--) {
      const step = rt.items[i];
      if (step.id === run.before) break;
      if (step.type === 'tool' && step.status === 'done') run.completedSteps.add(step.id);
    }
    run.phase = 'ended';
  }

  /** Only the project's own check loop can supply command results. Never start checks here. */
  complete(rt: SessionRuntime, commands = 0, checks: CodingEvidence['checks'] = 'unverified', changes: readonly string[] = []) {
    const run = this.runs.get(rt);
    if (run?.phase !== 'ended') return;
    if (!this.current(rt, run) || rt.stopRequested || rt.turnActive) return this.cancel(rt);
    run.phase = 'checking';
    // A queued turn can inherit a batch of edits from earlier turns. File filters may
    // have selected commands solely for those edits. Only credit a batch owned in full.
    if (commands && (!changes.length || !changes.every(id => run.completedSteps?.has(id)))) {
      commands = 0;
      checks = 'unverified';
    }
    const evidence = { ...run.card.verification!, checks: settledChecks(rt, checks), commands };
    const finish = (result: ProofResult) => {
      if (this.runs.get(rt) !== run) return;
      if (!this.current(rt, run) || rt.stopRequested || rt.turnActive) return this.cancel(rt);
      this.runs.delete(rt);
      const passed = result.status === 'passed';
      const finalChecks = settledChecks(rt, evidence.checks);
      const accepted = acceptEvidence({
        completed: true, rulesIntact: passed, evidenceComplete: passed && commands > 0, checksPassed: finalChecks === 'passed',
      });
      rt.patch<UserItem>(run.card.id, { verification: { ...evidence, ...result, checks: finalChecks, accepted } });
    };
    if (!run.initial) return finish({ status: 'unavailable', detail: 'Original laws unavailable.' });
    rt.patch<UserItem>(run.card.id, { verification: { ...evidence, detail: 'Checking the Bend proof locally.' } });
    void checkProof(run.initial, run.controller.signal).then(finish, () => finish({ status: 'unavailable', detail: 'The local Bend check could not finish.' }));
  }

  cancel(rt: SessionRuntime, card?: UserItem) {
    const run = this.runs.get(rt);
    if (!run || (card && card !== run.card)) return;
    this.runs.delete(rt);
    run.controller.abort();
    if (rt.get(run.card.id) === run.card) {
      rt.patch<UserItem>(run.card.id, { verification: {
        ...run.card.verification!, status: 'interrupted', accepted: false, detail: 'The turn stopped or changed before verification finished.',
      } });
    }
  }

  dispose() {
    for (const rt of this.runs.keys()) this.cancel(rt);
  }
}
