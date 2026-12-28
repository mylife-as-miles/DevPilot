import type { BriefCard, TaskBrief } from '@shared/brief';

/** What the window says about a brief. Pure: no store, no DOM and no bridge. */

/** What the new chat is told beyond the plan the card shows; empty when there is nothing. */
export function moreWords(brief: Pick<TaskBrief, 'skip' | 'know'>, known: readonly unknown[] = []): string {
  const own = brief.skip.length + brief.know.length;
  const parts = [own ? `${own} ${own === 1 ? 'note' : 'notes'}` : '', known.length ? `${known.length} from the project's memory` : ''].filter(Boolean);
  return parts.join(' and ');
}

/** The row an answered brief leaves. */
export function answeredWords(card: Pick<BriefCard, 'state' | 'chat'>, here: string): string {
  if (card.state === 'started') return card.chat && card.chat !== here ? 'Brief started in a new chat' : 'Brief started here';
  return card.state === 'replaced' ? 'Brief replaced' : 'Brief not started';
}

/** About how tall it is before it was measured. */
export function briefHeight(card: BriefCard): number {
  if (card.state !== 'waiting') return 30;
  const { brief } = card;
  const rows = (s: string, per: number) => Math.max(1, Math.ceil(s.length / per));
  return 150 + 20 * rows(brief.goal, 88) + 20 * brief.read.length + 20 * brief.steps.reduce((n, s) => n + rows(s, 78), 0) + 20 * rows(brief.result, 78) + (brief.check ? 72 + 18 * rows(brief.check, 80) : 0) + (moreWords(brief, card.known) ? 28 : 0);
}
