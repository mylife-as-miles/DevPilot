import { hitText } from './project-checks';
import { dropUnseen } from './unseen';

/**
 * A skill for the project, proposed by an agent (`propose_skill`) and added by the person
 * (`server/services/skills.ts`): a way of working written down once, which Claude Code and Codex load
 * by themselves when a task fits its description.
 *
 * A skill is instructions that later chats follow, so the card shows all of it, and what would do more
 * than be read is refused: a line that runs a command as the skill loads, and characters nobody sees.
 */

export const SKILL_BOUNDS = { name: 48, description: 400, body: 8000, why: 240, from: 6 } as const;

/** Where each agent looks for a project's skills. Neither reads the other's folder. */
export const SKILL_FOLDERS = { claude: '.claude/skills', codex: '.agents/skills' } as const;

export interface SkillDraft {
  /** The folder's name, and what the person types to call it. */
  name: string;
  /** What it is for and when to use it: agents choose by this. */
  description: string;
  /** The instructions, markdown, without a header. */
  body: string;
  /** What keeps going wrong without it, for the person. */
  why?: string;
}

/** A proposed skill on its own step (`ToolItem.skill`): the bridge owns it, the person decides. */
export interface SkillCard {
  state: 'waiting' | 'added' | 'declined' | 'replaced';
  skill: SkillDraft;
  /** The files adding it makes, from the project's root. */
  files: string[];
  /** The earlier chats it was drawn from, as Devpilot knows them. */
  from?: { id: string; title: string }[];
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** Claude Code runs these as a skill loads, before anybody is asked: a command in backticks right after an exclamation mark, and a fence whose first word is one. */
const RUNS = /!`|(?:`{3,}|~{3,})[ \t]*!/;

/** Reads a skill as an agent sent it or a chat's file holds it. `problem` ends the sentence "The skill …". */
export function readSkill(raw: unknown): { skill: SkillDraft } | { problem: string } {
  if (!isObject(raw)) return { problem: 'is empty' };
  const B = SKILL_BOUNDS;
  const text = (v: unknown) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim() : '');
  const name = text(raw.name);
  if (name.length > B.name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) return { problem: `needs a name of small letters, digits and single dashes, ${B.name} characters at most` };
  const description = text(raw.description).replace(/\s+/g, ' ');
  if (!description) return { problem: 'needs a description: what it is for and when to use it' };
  const body = text(raw.instructions ?? raw.body).replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n');
  if (!body) return { problem: 'needs instructions' };
  const why = text(raw.why).replace(/\s+/g, ' ');
  for (const [what, value, max] of [['description', description, B.description], ['instructions', body, B.body], ['why', why, B.why]] as const) {
    if (value.length > max) return { problem: `has ${value.length.toLocaleString('en-US')} characters under "${what}"; ${max.toLocaleString('en-US')} at most` };
    if (dropUnseen(value) !== value) return { problem: `holds a character under "${what}" that shows as nothing` };
    if (RUNS.test(value)) return { problem: `holds a command under "${what}" that would run as the skill loads (an exclamation mark before a backtick, or after a fence). Name the command in words instead` };
  }
  if (/^---\s*(?:\n|$)/.test(body)) return { problem: 'starts with a header. Leave it out: Devpilot writes the name and the description' };
  return { skill: { name, description, body, ...(why ? { why } : {}) } };
}

/** A skill as a card showed it, read again by the same rules; null when that would write anything else than what was shown (a chat's file is only a file). */
export function shownSkill(card: SkillCard): SkillDraft | null {
  const { name, description, body, why } = card.skill;
  const got = readSkill({ name, description, body, why });
  return 'skill' in got && got.skill.name === name && got.skill.description === description && got.skill.body === body ? got.skill : null;
}

/** `SKILL.md` as it is written. A JSON string is a YAML one, whatever the description holds. */
export const skillText = (s: SkillDraft) => `---\nname: ${s.name}\ndescription: ${JSON.stringify(s.description)}\n---\n\n${s.body}\n`;

export const skillFile = (folder: string, name: string) => `${folder}/${name}/SKILL.md`;

/** A title as a card keeps it. */
export const chatTitle = (title: string) => hitText(title.replace(/\s+/g, ' '), 80) || 'Untitled chat';
