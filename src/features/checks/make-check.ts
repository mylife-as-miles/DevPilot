import { hasOwnTool } from '@shared/own-tools';
import type { SessionMeta, UserItem } from '@shared/protocol';
import { userItemText } from '@shared/synthetic';
import { openSettings, sendMessage, startFromHome } from '@/state/actions';
import { useStore, type Store } from '@/state/store';

/**
 * "Make it a check": the words with which the person corrected an agent go to the agent as a message in
 * the person's own name, and it answers with a check to add (`ProposalCard`). From a message's own act
 * (MakeCheck.tsx) and from `/check <correction>`.
 */

/** How much of a long message goes along: a correction is a sentence or two. */
const WORDS_MAX = 2000;
const ASK = 'Turn this correction into a check: ';

export function correctionMessage(words: string): string {
  const w = words.trim();
  return ASK + (w.length > WORDS_MAX ? `${w.slice(0, WORDS_MAX).trimEnd()}…` : w);
}

/** Agents that can propose one: they get Devpilot's own tools. */
const PROPOSES = new Set<string>(['claude', 'codex', 'demo']);

/** Why a chat cannot be asked for a check, in words; null when it can. */
export function cannotCheck(chat: Pick<SessionMeta, 'provider' | 'custom' | 'providerSessionId' | 'ownTools'>, settings: Pick<Store['settings'], 'projectChecks'> | undefined): string | null {
  if (chat.custom) return 'This chat changes how Devpilot looks. It has no checks.';
  if (settings?.projectChecks === false) return 'Checks are off in Settings.';
  if (!PROPOSES.has(chat.provider)) return 'This agent cannot propose a check. Add one in Settings.';
  if (!hasOwnTool(chat, 'propose_check')) return 'Codex can propose a check in a new chat. Here, add one in Settings.';
  return null;
}

/** Whether a message holds words that can be a correction: not a check's own report, a command, or this very ask. */
export function correctionIn(item: UserItem): string | null {
  if (item.until || item.state === 'queued') return null;
  const text = userItemText(item)?.trim() ?? '';
  return text && !text.startsWith('/') && !text.startsWith(ASK.trim()) ? text : null;
}

/** `/check <correction>`; with nothing after it, the project's checks. `false` puts the words back in the field. */
export async function checkCommand(sessionId: string | null, arg: string): Promise<boolean> {
  const words = arg.trim();
  if (!words) {
    openSettings('checks');
    return true;
  }
  const s = useStore.getState();
  const why = cannotCheck(sessionId ? s.sessions[sessionId] : { provider: s.ui.homeProvider }, s.settings);
  if (why) {
    s.toast(why);
    return false;
  }
  const text = correctionMessage(words);
  return (sessionId ? await sendMessage(sessionId, text) : await startFromHome(text)).ok;
}
