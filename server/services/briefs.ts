import { randomUUID } from 'node:crypto';
import { lstat, mkdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { BRIEF_BOUNDS, BRIEFS_DIR, briefText, readTaskBrief, type BriefCard, type BriefMemory, type TaskBrief } from '../../shared/brief';
import { checkId, hitText } from '../../shared/project-checks';
import { DEFAULT_ACCOUNT, type ToolItem } from '../../shared/protocol';
import { NotNow, type App } from '../app';
import { within } from '../core/contain';
import type { SessionRuntime } from '../core/runtime';
import { writeDurable } from '../util/durable';
import { withDeadline } from '../util/deadline';
import { projectChecksOf } from './project-checks';

/**
 * Task briefs (`shared/brief.ts`): what `propose_brief` shows, and what the person's click does with it.
 *
 * Rules it keeps: a proposal reads no file's content, writes nothing and starts nothing. Only the
 * person's click starts it (`brief.decide`, never open to a phone or a browser), and that click allows
 * the one command the card shows in full, as `/until` would run it. A brief starts once.
 */

/** Looking into the project's memory never holds the agent's call for longer. */
const MEMORY_MS = 2500;

type Answer = { ok: boolean; error?: string; sessionId?: string };

export class TaskBriefs {
  private deciding = new Map<string, Promise<Answer>>();
  /** Briefs at work in this run of Devpilot, by chat: what goes into the project's memory once the check passes. */
  private running = new WeakMap<SessionRuntime, { brief: TaskBrief; id: string }>();

  constructor(private app: App) {}

  /** The agent's call. Its answer says what to change, or that the card is up. */
  async propose(rt: SessionRuntime, input: unknown, itemId: string | undefined, signal?: AbortSignal): Promise<{ ok: boolean; text: string }> {
    const no = (text: string) => ({ ok: false, text });
    const step = itemId ? rt.get(itemId) : undefined;
    if (step?.type !== 'tool') return no('Devpilot could not find this call in the conversation. Try once more.');
    const got = readTaskBrief(input);
    if ('problem' in got) return no(`Not shown: the brief ${got.problem}.`);
    const { brief } = got;
    const missing = await this.lookUp(brief, rt.meta.cwd);
    if (missing.length) return no(`Not shown: ${missing.length === 1 ? 'this is' : 'these are'} not in the project: ${missing.join(', ')}. Name what exists, from the project's root; what the task creates belongs in the steps.`);
    const known = await this.known(rt, brief);
    // The turn was stopped, or its step cut by a rewind, meanwhile.
    if (signal?.aborted || rt.get(step.id)?.type !== 'tool') return no('Stopped.');
    for (const it of rt.items) if (it.type === 'tool' && it.brief?.state === 'waiting' && it.id !== step.id) rt.patch<ToolItem>(it.id, { brief: { ...it.brief, state: 'replaced' } });
    rt.patch<ToolItem>(step.id, { brief: { state: 'waiting', brief, ...(known.length ? { known } : {}) } });
    return { ok: true, text: 'Shown to the user, who starts the task from it. Do not start on it and do not repeat the brief: say in one sentence what is still open, or nothing.' };
  }

  /** Looks every named file up in the project of `cwd`, noting what is there; answers what is not. */
  private async lookUp(brief: TaskBrief, cwd: string): Promise<string[]> {
    const root = await projectChecksOf(this.app).rootOf(cwd);
    const missing: string[] = [];
    for (const f of brief.read) {
      const found = await this.look(root, cwd, f.path);
      if (!found) missing.push(f.path);
      else Object.assign(f, found);
    }
    return missing;
  }

  /** A named file or folder inside the project: its path as it is, and its size. Never its content, never through a link out of it. */
  private async look(root: string, cwd: string, rel: string): Promise<{ path: string; bytes?: number } | null> {
    // From the project's root, or from the chat's own folder when that lies deeper.
    for (const from of new Set([root, await realpath(cwd).catch(() => root)])) {
      const real = await realpath(path.join(from, rel)).catch(() => null);
      if (!real || !within(root, real)) continue;
      const st = await stat(real).catch(() => null);
      const shown = path.relative(root, path.join(from, rel)).replace(/\\/g, '/');
      if (st?.isFile()) return { path: shown, bytes: st.size };
      if (st?.isDirectory() && shown) return { path: `${shown}/` };
    }
    return null;
  }

  /** What the project's memory holds about it: only where the person switched it on, and only what an agent may read. */
  private async known(rt: SessionRuntime, brief: TaskBrief): Promise<BriefMemory[]> {
    const { intelligence } = this.app;
    const files = brief.read.filter((f) => f.bytes !== undefined).map((f) => f.path);
    const cut = (s: string) => hitText(s.replace(/\s+/g, ' '), BRIEF_BOUNDS.knownText);
    const quiet = async <T>(run: () => Promise<T[]>): Promise<T[]> => {
      try {
        return await withDeadline(run(), MEMORY_MS, 'Reading the project memory');
      } catch (err) {
        this.app.log('brief: the project memory was not read:', (err as Error).message);
        return [];
      }
    };
    const [memories, failures] = await Promise.all([
      intelligence.possible ? quiet(() => intelligence.search(rt, { query: `${brief.title}. ${brief.goal}`.slice(0, 600), files: files.slice(0, 8), limit: BRIEF_BOUNDS.known }, true)) : [],
      intelligence.failures.possible && files.length ? quiet(() => intelligence.failures.search(rt, { files: files.slice(0, 8), limit: 2 }, true)) : [],
    ]);
    // What only happens to be recent says nothing about this task.
    const about = memories.filter((m) => m.via !== 'recent' && m.verification !== 'disputed').map((m): BriefMemory => ({ id: m.id, kind: 'memory', text: cut(`${m.title}: ${m.content}`) }));
    const failed = failures.filter((f) => f.via !== 'recent').map(({ episode: e }): BriefMemory => ({ id: e.id, kind: 'failure', text: cut([e.signature.diagnostic, e.lesson ?? e.hypothesis].filter(Boolean).join('. ')) }));
    return [...about.slice(0, BRIEF_BOUNDS.known - failed.length), ...failed];
  }

  /** The person's answer: here, in a new chat, or not now. A brief answered already stays as it is. */
  decide(rt: SessionRuntime, itemId: string, start: unknown): Promise<Answer> {
    const key = `${rt.id}:${itemId}`;
    const under = this.deciding.get(key);
    if (under) return under;
    const run = this.decideNow(rt, itemId, start === 'here' || start === 'new' ? start : null)
      .catch((err): Answer => ({ ok: false, error: (err as Error).message }))
      .finally(() => this.deciding.delete(key));
    this.deciding.set(key, run);
    return run;
  }

  private async decideNow(rt: SessionRuntime, itemId: string, start: 'here' | 'new' | null): Promise<Answer> {
    const item = rt.get(itemId);
    const card = item?.type === 'tool' ? item.brief : undefined;
    if (!card) return { ok: false, error: 'This brief is not in the chat any more.' };
    if (card.state !== 'waiting') return { ok: true, ...(card.chat ? { sessionId: card.chat } : {}) };
    const answer = (over: Partial<BriefCard>) => {
      // Its step may have gone meanwhile (a rewind): what was started goes on all the same.
      if (rt.get(itemId)) rt.patch<ToolItem>(itemId, { brief: { ...card, ...over } });
    };
    if (!start) {
      answer({ state: 'declined' });
      return { ok: true };
    }
    if (rt.meta.custom || rt.meta.options?.readOnly) return { ok: false, error: 'No task can be started from this chat.' };
    // A chat with a folder of its own: a second one there would list that folder among the projects.
    if (start === 'new' && rt.meta.chat) return { ok: false, error: 'This chat has a folder of its own. Start the brief here.' };
    // Read again: the step is saved with the chat, and this sends a message and allows a command.
    const got = readTaskBrief(card.brief);
    if ('problem' in got) return { ok: false, error: `The brief ${got.problem}.` };
    const { brief } = got;
    const known = (card.known ?? []).slice(0, BRIEF_BOUNDS.known).map((k): BriefMemory => ({ id: String(k.id), kind: k.kind === 'failure' ? 'failure' : 'memory', text: hitText(String(k.text), BRIEF_BOUNDS.knownText) }));
    const text = briefText(brief, known);

    if (start === 'here') {
      const file = await this.keep(rt.meta.cwd, brief, text);
      // Before the message goes: it is saved with the chat from then on, and would go by itself after a restart.
      answer({ state: 'started', chat: rt.id, ...(file ? { file } : {}) });
      try {
        await this.begin(rt, brief, text);
      } catch (err) {
        answer({});
        // Its words are about a message that was typed.
        throw err instanceof NotNow ? new Error('The chat was stopped before the brief went out.') : err;
      }
      return { ok: true, sessionId: rt.id };
    }
    const { meta } = rt;
    const cwd = meta.lane?.folder ?? meta.cwd;
    // The brief was written in this chat's lane: the project's own folder may not have those files yet.
    const missing = meta.lane ? await this.lookUp(structuredClone(brief), cwd) : [];
    if (missing.length) return { ok: false, error: `Only this chat's lane has ${missing.join(', ')}. Start the brief here.` };
    const made = await this.app.call('session.create', {
      provider: meta.provider, cwd, title: brief.title, early: true,
      ...(meta.model ? { model: meta.model } : {}), ...(meta.effort ? { effort: meta.effort } : {}), ...(meta.speed ? { speed: meta.speed } : {}),
      // Named even when it is the built-in one: without it a new chat starts on the preferred account.
      accountId: meta.accountId ?? DEFAULT_ACCOUNT,
      ...(meta.options ? { options: meta.options } : {}), ...(meta.ultracode ? { ultracode: true } : {}),
      // A chat that only plans would plan again: the new one starts as new chats do.
      ...(meta.mode && meta.mode !== 'plan' ? { mode: meta.mode } : {}),
    });
    const next = this.app.runtime(made.session.id);
    // The chat opens at once; its agent may take seconds to start, and the message waits for it there.
    void (async () => {
      const file = await this.keep(cwd, brief, text);
      if (file) answer({ state: 'started', chat: next.id, file });
      await this.begin(next, brief, text);
    })().catch((err) => {
      this.app.log('brief: not sent:', (err as Error).message);
      if (this.app.sessions.get(next.id) === next) next.notice('error', 'The brief was not sent', `${(err as Error).message}\n\n${text}`);
    });
    answer({ state: 'started', chat: next.id });
    return { ok: true, sessionId: next.id };
  }

  /**
   * Sends the brief as the person's message and has `/until` run its check: for that message, so
   * nothing is checked while it waits (a turn running, a limit, an agent that does not start) and the
   * check goes with it when the person takes it back. Armed first, so a restart in between says so.
   */
  private async begin(rt: SessionRuntime, brief: TaskBrief, text: string) {
    const id = randomUUID();
    let sending = true;
    if (brief.check) {
      this.app.armUntil(rt, brief.check, () => {
        const at = this.app.messageAt(rt, id);
        return at === 'gone' && sending ? 'waiting' : at;
      });
      this.running.set(rt, { brief, id });
    }
    try {
      const sent = await this.app.call('session.send', { sessionId: rt.id, text, submitId: id });
      if (!sent.ok) throw new Error('The agent did not take it.');
    } finally {
      sending = false;
      this.app.untilSent(rt);
    }
  }

  /** `<project>/.devpilot/briefs/<day>-<title>.md`. A project that cannot be written to keeps none, and the work starts all the same. */
  private async keep(cwd: string, brief: TaskBrief, text: string): Promise<string | undefined> {
    try {
      const root = await projectChecksOf(this.app).rootOf(cwd);
      // One folder at a time, and each a real one: nothing is made where a link leads.
      let dir = root;
      for (const name of BRIEFS_DIR.split('/')) {
        dir = path.join(dir, name);
        await mkdir(dir).catch((err: NodeJS.ErrnoException) => {
          if (err.code !== 'EEXIST') throw err;
        });
        if (!(await lstat(dir)).isDirectory()) throw new Error(`${name} is not a folder of the project`);
      }
      const now = new Date();
      const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
      const base = `${day}-${checkId(brief.title)}`;
      for (let n = 1; n < 100; n++) {
        const name = `${base}${n > 1 ? `-${n}` : ''}.md`;
        if (await lstat(path.join(dir, name)).catch(() => null)) continue;
        await writeDurable(path.join(dir, name), text);
        return `${BRIEFS_DIR}/${name}`;
      }
      throw new Error('too many briefs of this name');
    } catch (err) {
      this.app.log('brief: no file was kept:', (err as Error).message);
      return undefined;
    }
  }

  /** The chat's `/until` ended. Passed: the project's memory gets what was done and that its check passes, where the person switched it on. */
  async ended(rt: SessionRuntime, passed: boolean, check: string) {
    const was = this.running.get(rt);
    if (!was || was.brief.check !== check) return;
    this.running.delete(rt);
    // Passed by itself, before anybody worked on it, is nothing to remember.
    if (!passed || this.app.messageAt(rt, was.id) !== 'sent' || !this.app.intelligence.possible) return;
    const files = new Set<string>();
    for (let i = rt.items.length - 1; i >= 0; i--) {
      const it = rt.items[i];
      if (it.id === was.id) break;
      if (it.type === 'tool') for (const d of it.result?.diff ?? []) files.add(d.path);
    }
    const root = await realpath(rt.meta.cwd).catch(() => rt.meta.cwd);
    const own = [...files].map((f) => path.relative(root, path.resolve(root, f)).replace(/\\/g, '/')).filter((f) => f && !f.startsWith('..') && !path.isAbsolute(f)).slice(0, 12);
    await this.app.intelligence
      .remember(rt, { kind: 'implementation_summary', title: was.brief.title, content: `${was.brief.goal} Its check passes: ${check}`.slice(0, 1000), ...(own.length ? { relatedFiles: own } : {}) })
      .catch((err: Error) => this.app.log('brief: the project memory did not take the result:', err.message));
  }
}

const services = new WeakMap<App, TaskBriefs>();

export function taskBriefsOf(app: App): TaskBriefs {
  let s = services.get(app);
  if (!s) services.set(app, (s = new TaskBriefs(app)));
  return s;
}

export function registerBriefs(app: App) {
  app.register('brief.decide', ({ sessionId, itemId, start }) => taskBriefsOf(app).decide(app.runtime(sessionId), String(itemId ?? ''), start));
  app.handleOwnTool('propose_brief', (rt, input, itemId, signal) => taskBriefsOf(app).propose(rt, input, itemId, signal));
  app.onUntilEnd((rt, passed, check) => void taskBriefsOf(app).ended(rt, passed, check));
}
