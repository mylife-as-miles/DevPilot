/** Brigade in the UI: what its board asks of the bridge, which decides everything (server/core/brigade.ts). */
import type { BrigadeAction, BrigadeUnit } from '@shared/brigade';
import type { ModelInfo, ProviderId, SessionMeta } from '@shared/protocol';
import type { RemoteInbox, RemoteOperation } from '@shared/remote-brigade';
import { bridge } from '@/lib/bridge';

/** The models a new worker may run on in this folder: those the agent's own picker offers. */
export const workerModels = (provider: ProviderId, cwd?: string): Promise<ModelInfo[]> =>
  bridge.call('provider.caps', { provider, cwd }).then((caps) => caps.models.filter((m) => m.picker !== false));

export const startWorker = (coordinatorId: string, unit: BrigadeUnit): Promise<{ sessionId: string }> => bridge.call('brigade.start', { coordinatorId, unit });

/** Why it was refused, or undefined once it is done. */
export async function workerAction(sessionId: string, action: BrigadeAction, command?: string): Promise<string | undefined> {
  const r = await bridge.call('brigade.action', { action, sessionId, ...(action === 'check' && { command }) });
  return r.ok ? undefined : (r.error ?? 'Could not complete this action.');
}

export const linkedComputers = (coordinatorId: string, op: RemoteOperation): Promise<RemoteInbox | null> => bridge.call('brigade.link', { ...op, coordinatorId });

/** The agent works, or the project's checks look at what it wrote: nothing can be verified or landed yet. */
export const working = (m: SessionMeta): boolean => ['awaiting', 'running', 'starting'].includes(m.status) || !!m.checking;
