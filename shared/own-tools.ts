import type { SessionMeta } from './protocol';

/**
 * Whether the chat's agent has one of Devpilot's own tools (`server/providers/own-tools.ts`). Claude
 * Code gets them with every process; a Codex thread keeps the tools it was started with, so one begun
 * before Devpilot had them, or whose start nobody noted, is taken to lack them.
 */
export function hasOwnTool(meta: Pick<SessionMeta, 'provider' | 'providerSessionId' | 'ownTools'>, name: 'propose_check' | 'show_proof' | 'record_proof' | 'propose_brief' | 'recall_chats' | 'propose_skill'): boolean {
  if (meta.provider !== 'codex' || !meta.providerSessionId) return true;
  return meta.ownTools?.thread === meta.providerSessionId && meta.ownTools.names.includes(name);
}
