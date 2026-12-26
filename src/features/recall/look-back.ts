import { hasOwnTool } from '@shared/own-tools';
import type { SessionMeta } from '@shared/protocol';
import { learnRequest, recallRequest } from '@shared/recall';
import { bridge } from '@/lib/bridge';
import { sendMessage, startFromHome } from '@/state/actions';
import { useStore } from '@/state/store';

/**
 * `/recall <topic>` and `/learn [topic]`: each goes to the agent as a message in the person's own name,
 * which also allows it to look through the project's earlier chats (`shared/recall.ts`).
 */

/** Agents that can: they get Devpilot's own tools. */
const LOOKS = new Set<string>(['claude', 'codex', 'demo']);

/** Why a chat cannot look back, in words; null when it can. */
export function cannotRecall(chat: Pick<SessionMeta, 'provider' | 'custom' | 'providerSessionId' | 'ownTools' | 'options' | 'chat'>): string | null {
  if (chat.custom) return 'This chat changes how Devpilot looks. It has no project.';
  if (chat.chat) return 'This chat has a folder of its own. Ask in a chat of the project.';
  if (chat.options?.readOnly) return 'This chat gets none of Devpilot’s own tools.';
  if (!LOOKS.has(chat.provider)) return 'This agent cannot look through earlier chats.';
  if (!hasOwnTool(chat, 'recall_chats')) return 'Codex can look through earlier chats in a new chat.';
  return null;
}

/** `false` puts the words back in the field. */
async function ask(sessionId: string | null, text: string | null, empty: string): Promise<boolean> {
  const s = useStore.getState();
  const why = text ? cannotRecall(sessionId ? s.sessions[sessionId] : { provider: s.ui.homeProvider }) : empty;
  if (why || !text) {
    s.toast(why ?? empty);
    return false;
  }
  return (sessionId ? await sendMessage(sessionId, text) : await startFromHome(text)).ok;
}

export const recallCommand = (sessionId: string | null, arg: string) => ask(sessionId, arg.trim() ? recallRequest(arg) : null, 'Add a topic after /recall');
export const learnCommand = (sessionId: string | null, arg: string) => ask(sessionId, learnRequest(arg), '');

/** Answers a proposed skill. Answers why it did not go through. */
export async function decideSkill(sessionId: string, itemId: string, accept: boolean): Promise<string | null> {
  try {
    const r = await bridge.call('skill.decide', { sessionId, itemId, accept });
    return r.ok ? null : (r.error ?? 'Could not add the skill.');
  } catch (err) {
    return (err as Error).message;
  }
}
