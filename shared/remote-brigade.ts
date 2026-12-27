import type { ProviderId, SessionStatus } from './protocol';

export type RemoteState = 'pending' | 'running' | 'completed' | 'failed' | 'stopped' | 'declined';
export interface RemoteTask {
  id: string;
  from: string;
  to: string;
  task: string;
  role?: string;
  provider?: string;
  model?: string;
  createdAt: number;
  receivedAt?: number;
  updatedAt: number;
  status: RemoteState;
  result?: string;
  stopRequested: boolean;
  /** Only the receiving desktop sees the local worker or its status. */
  worker?: { id: string; status: SessionStatus; busy: boolean; queued: boolean };
  starting?: boolean;
  otherProject?: boolean;
}

export type RemoteOperation =
  | { action: 'list' }
  | { action: 'send'; id: string; task: string; role?: string; provider?: string; model?: string }
  | { action: 'approve'; id: string; task: string; provider: ProviderId; model: string; approved: true }
  | { action: 'decline'; id: string }
  | { action: 'confirmCancellation'; id: string }
  | { action: 'stop'; id: string }
  | { action: 'interrupt'; id: string }
  | { action: 'report'; id: string; status: 'running' | 'completed' | 'failed' | 'stopped'; result: string };

export type RemoteInbox = { machine: string; peer: string; tasks: RemoteTask[] };

export interface RemoteBrigadeMethods {
  'brigade.link': {
    params: RemoteOperation & { coordinatorId: string };
    result: RemoteInbox | null;
  };
}
