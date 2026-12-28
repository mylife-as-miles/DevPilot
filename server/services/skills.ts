import { lstat, mkdir, rm, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { chatTitle, readSkill, shownSkill, SKILL_FOLDERS, skillFile, skillText, type SkillCard } from '../../shared/skill';
import type { SessionMeta, ToolItem } from '../../shared/protocol';
import type { App } from '../app';
import type { SessionRuntime } from '../core/runtime';
import { visibleText } from '../intelligence/scope';
import { writeDurable } from '../util/durable';
import { projectChecksOf } from './project-checks';
import { pastChatsOf } from './recall';

/**
 * Skills an agent proposes (`shared/skill.ts`): what `propose_skill` shows, and what the person's click
 * writes.
 *
 * Rules it keeps: a proposal writes nothing. Only `skill.decide` does (closed to phones and browsers),
 * exactly the text and the files the card shows, and never over anything that is there: a skill that
 * exists is changed by editing its file.
 */

/** Cards that may wait at once in a chat. */
const WAITING_MAX = 3;
type Answer = { ok: boolean; error?: string };

export class ProjectSkills {
  private deciding = new Map<string, Promise<Answer>>();

  constructor(private app: App) {}

  /** The agent's call. Its answer says what to change, or that the card is up. */
  async propose(rt: SessionRuntime, input: unknown, itemId: string | undefined, signal?: AbortSignal): Promise<{ ok: boolean; text: string }> {
    const no = (text: string) => ({ ok: false, text });
    const step = itemId ? rt.get(itemId) : undefined;
    if (step?.type !== 'tool') return no('Devpilot could not find this call in the conversation. Try once more.');
    const got = readSkill(input);
    if ('problem' in got) return no(`Not proposed: the skill ${got.problem}.`);
    const { skill } = got;
    if ([skill.description, skill.why ?? '', ...skill.body.split('\n')].some((l) => visibleText(l) !== l)) return no('Not proposed: the skill holds what looks like a key or a password. The file may be committed: leave it out.');
    const root = await this.rootFor(rt);
    if (!root) return no('Not proposed: this chat has no project folder a skill could go into.');
    const chats = await pastChatsOf(this.app).chatsOf(rt);
    const files = this.foldersFor([rt.meta, ...chats]).map((f) => skillFile(f, skill.name));
    if ((await this.taken(root, skill.name)) || this.known(rt, skill.name)) return no(`Not proposed: there is a skill named ${skill.name} already. To change it, edit its file; for another one, take another name.`);
    // The chats it says it comes from, by what Devpilot knows of them.
    const said = (input as { from?: unknown }).from;
    const from: { id: string; title: string }[] = [];
    for (const id of Array.isArray(said) ? said : []) {
      const c = typeof id === 'string' && id.length >= 8 ? chats.filter((x) => x.id.startsWith(id)) : [];
      if (c.length !== 1) return no(`Not proposed: no earlier chat of this project has the id ${String(id).slice(0, 40)}.`);
      if (!from.some((x) => x.id === c[0].id)) from.push({ id: c[0].id, title: chatTitle(c[0].title) });
    }
    // The turn was stopped, or its step cut by a rewind, meanwhile.
    if (signal?.aborted || rt.get(step.id)?.type !== 'tool') return no('Stopped.');
    const before = rt.items.flatMap((it) => (it.type === 'tool' && it.skill && it.id !== step.id ? [{ id: it.id, card: it.skill }] : []));
    if (before.some(({ card }) => card.state === 'declined' && card.skill.name === skill.name && card.skill.body === skill.body)) return no('The person declined this skill. Do not propose it again.');
    const waiting = before.filter(({ card }) => card.state === 'waiting');
    for (const { id, card } of waiting) if (card.skill.name === skill.name) rt.patch<ToolItem>(id, { skill: { ...card, state: 'replaced' } });
    if (waiting.filter(({ card }) => card.skill.name !== skill.name).length >= WAITING_MAX) return no(`${WAITING_MAX} proposed skills already wait for the person. Go on without this one.`);
    rt.patch<ToolItem>(step.id, { skill: { state: 'waiting', skill, files, ...(from.length ? { from } : {}) } });
    return { ok: true, text: 'Shown to the person, who decides whether the project gets this skill. Do not wait for the answer, do not write the file yourself and do not repeat the skill.' };
  }

  /** The project a skill goes into. A chat with a folder of its own has none, and in the home folder it would hold for everything the person does. */
  private async rootFor(rt: SessionRuntime): Promise<string | null> {
    if (rt.meta.chat) return null;
    const checks = projectChecksOf(this.app);
    const root = await checks.rootOf(rt.meta.cwd);
    return (await checks.isHome(root)) ? null : root;
  }

  /** Where it goes: to each agent that works in this project. */
  private foldersFor(chats: Pick<SessionMeta, 'provider'>[]): string[] {
    const codex = chats.some((c) => c.provider === 'codex');
    const other = chats.some((c) => c.provider !== 'codex');
    return [...(other ? [SKILL_FOLDERS.claude] : []), ...(codex ? [SKILL_FOLDERS.codex] : [])];
  }

  private async taken(root: string, name: string): Promise<boolean> {
    for (const f of Object.values(SKILL_FOLDERS)) if (await lstat(path.join(root, f, name)).catch((err: NodeJS.ErrnoException) => (err.code === 'ENOENT' || err.code === 'ENOTDIR' ? null : true))) return true;
    return false;
  }

  /** One of the person's own, or a command of the agent's: the project's would stand in its way. */
  private known(rt: SessionRuntime, name: string) {
    return !!rt.caps && [...rt.caps.skills, ...rt.caps.commands].some((s) => s.name.replace(/^\//, '').toLowerCase() === name);
  }

  decide(rt: SessionRuntime, itemId: string, accept: boolean): Promise<Answer> {
    const key = `${rt.id}:${itemId}`;
    const under = this.deciding.get(key);
    if (under) return under;
    const run = this.decideNow(rt, itemId, accept)
      .catch((err): Answer => ({ ok: false, error: (err as Error).message }))
      .finally(() => this.deciding.delete(key));
    this.deciding.set(key, run);
    return run;
  }

  private async decideNow(rt: SessionRuntime, itemId: string, accept: boolean): Promise<Answer> {
    const item = rt.get(itemId);
    const card = item?.type === 'tool' ? item.skill : undefined;
    if (!card) return { ok: false, error: 'This skill is not in the chat any more.' };
    if (card.state !== 'waiting') return { ok: true };
    const answer = (over: Partial<SkillCard>) => rt.get(itemId) && rt.patch<ToolItem>(itemId, { skill: { ...card, ...over } });
    if (!accept) {
      answer({ state: 'declined' });
      return { ok: true };
    }
    // Read again: the step is saved with the chat, and this writes what later chats follow.
    const skill = shownSkill(card);
    const folders = skill ? Object.values(SKILL_FOLDERS).filter((f) => card.files.includes(skillFile(f, skill.name))) : [];
    if (!skill || !folders.length || folders.length !== card.files.length) return { ok: false, error: 'This skill cannot be added as it stands here. Ask for it again.' };
    const root = await this.rootFor(rt);
    if (!root) return { ok: false, error: 'This chat has no project folder.' };
    if (await this.taken(root, skill.name)) return { ok: false, error: `There is a skill named ${skill.name} already.` };
    const made: string[] = [];
    try {
      for (const f of folders) made.push(await this.write(root, f, skill.name, skillText(skill)));
    } catch (err) {
      // All of it or none: half a skill would be one agent's only, and in the way of the next try.
      for (const dir of made) await rm(path.join(dir, 'SKILL.md'), { force: true }).then(() => rmdir(dir)).catch(() => {});
      this.app.log('skill: not written:', (err as Error).message);
      return { ok: false, error: `The skill could not be written: ${(err as Error).message}` };
    }
    answer({ state: 'added', files: folders.map((f) => skillFile(f, skill.name)) });
    return { ok: true };
  }

  /** Makes `<root>/<folder>/<name>/SKILL.md`, one folder at a time and each a real one: nothing is made where a link leads. Answers the skill's own folder. */
  private async write(root: string, folder: string, name: string, text: string): Promise<string> {
    let dir = root;
    for (const part of folder.split('/')) {
      dir = path.join(dir, part);
      await mkdir(dir).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== 'EEXIST') throw err;
      });
      if (!(await lstat(dir)).isDirectory()) throw new Error(`${folder} is not a folder of the project`);
    }
    dir = path.join(dir, name);
    // A new folder, so nothing in it is anybody else's.
    await mkdir(dir);
    try {
      await writeDurable(path.join(dir, 'SKILL.md'), text);
    } catch (err) {
      await rmdir(dir).catch(() => {});
      throw err;
    }
    return dir;
  }
}

const services = new WeakMap<App, ProjectSkills>();

export function projectSkillsOf(app: App): ProjectSkills {
  let s = services.get(app);
  if (!s) services.set(app, (s = new ProjectSkills(app)));
  return s;
}

export function registerSkills(app: App) {
  app.register('skill.decide', ({ sessionId, itemId, accept }) => projectSkillsOf(app).decide(app.runtime(sessionId), String(itemId ?? ''), accept === true));
  app.handleOwnTool('propose_skill', (rt, input, itemId, signal) => projectSkillsOf(app).propose(rt, input, itemId, signal));
}
