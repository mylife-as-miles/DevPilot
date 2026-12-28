import { briefRequest } from '@shared/brief';
import { hasOwnTool } from '@shared/own-tools';
import type { SessionMeta } from '@shared/protocol';
import { bridge } from '@/lib/bridge';
import { openSession, sendMessage, startFromHome } from '@/state/actions';
import { useStore } from '@/state/store';

/**
 * `/brief <task>`: the task goes to the agent as a message in the person's own name, and it answers
 * with a brief to start the work from (`BriefCard`, `shared/brief.ts`).
 */

/** Agents that can write one: they get Devpilot's own tools. */
const WRITES = new Set<string>(['claude', 'codex', 'demo']);

/** Why a chat cannot be asked for a brief, in words; null when it can. */
export function cannotBrief(chat: Pick<SessionMeta, 'provider' | 'custom' | 'providerSessionId' | 'ownTools' | 'options'>): string | null {
  if (chat.custom) return 'This chat changes how Devpilot looks. It writes no briefs.';
  if (chat.options?.readOnly) return 'This chat only reads.';
  if (!WRITES.has(chat.provider)) return 'This agent cannot write a brief.';
  if (!hasOwnTool(chat, 'propose_brief')) return 'Codex can write a brief in a new chat.';
  return null;
}

/** `false` puts the words back in the field. */
export async function briefCommand(sessionId: string | null, arg: string): Promise<boolean> {
  const task = arg.trim();
  const s = useStore.getState();
  const why = task ? cannotBrief(sessionId ? s.sessions[sessionId] : { provider: s.ui.homeProvider }) : 'Add a task after /brief';
  if (why) {
    s.toast(why);
    return false;
  }
  const text = briefRequest(task);
  return (sessionId ? await sendMessage(sessionId, text) : await startFromHome(text)).ok;
}

/** Answers a brief; one started in a new chat opens it. Answers why it did not go through. */
export async function decideBrief(sessionId: string, itemId: string, start: 'here' | 'new' | null): Promise<string | null> {
  try {
    const r = await bridge.call('brief.decide', { sessionId, itemId, start });
    if (!r.ok) return r.error ?? 'Could not start the brief.';
    if (start === 'new' && r.sessionId) openSession(r.sessionId);
    return null;
  } catch (err) {
    return (err as Error).message;
  }
}
