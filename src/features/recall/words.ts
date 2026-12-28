import type { SkillCard } from '@shared/skill';

/** What the window says about a skill. Pure: no store, no DOM and no bridge. */

/** The row an answered skill leaves. */
export const skillWords = (state: SkillCard['state']) => (state === 'added' ? 'Skill added' : state === 'replaced' ? 'Skill replaced' : 'Skill not added');

/** Lines of a skill in sight before "Show all" opens the rest, and what one is tall. */
export const SKILL_CLIP = 300;

/** About how tall it is before it was measured. */
export function skillHeight(card: SkillCard): number {
  if (card.state !== 'waiting') return 30;
  const rows = (s: string, per: number) => Math.max(1, Math.ceil(s.length / per));
  const { description, body, why = '' } = card.skill;
  const text = body.split('\n').reduce((n, l) => n + rows(l, 92), 0) * 18 + 28;
  return 130 + 20 * rows(description, 88) + Math.min(SKILL_CLIP, text) + 36 + (why ? 20 * rows(why, 78) + 8 : 0) + (card.from?.length ? 28 : 0);
}
