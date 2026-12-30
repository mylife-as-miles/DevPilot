import type { RemoteInbox } from '../../shared/remote-brigade';
import type { SessionMeta } from '../../shared/protocol';
import type { App } from '../app';
import { brigadeLinkFromEnv } from './brigade-link';

// Load the optional link before agents, terminals or check runners inherit process.env.
// Capture once per desktop process, even if the bridge is rebuilt during recovery.
export function readDesktopLink(env: NodeJS.ProcessEnv) {
  try {
    return brigadeLinkFromEnv(env);
  } finally {
    delete env.BRIGADE_MACHINE;
    delete env.BRIGADE_PEER;
    delete env.BRIGADE_LINK_DIR;
    delete env.BRIGADE_KEY_FILE;
  }
}
const desktopLink = readDesktopLink(process.env);

/** Interrupting a turn does not clear a held queue. Show the two states separately. */
function busy(app: App, worker: SessionMeta): boolean {
  const runtime = app.runtime(worker.id);
  return !!(runtime.turnActive || worker.checking || worker.background || worker.commands || worker.serving ||
    ['running', 'starting', 'awaiting'].includes(worker.status) ||
    worker.brigade?.check?.state === 'running' || worker.brigade?.review?.state === 'running');
}

/** A remote request carries no authority to choose a project, spend a local turn or run a command. */
export function registerRemoteBrigade(app: App, link = desktopLink) {
  // A claim becomes visible on the link before the worktree and its chat exist.
  const starting = new Set<string>();
  app.register('brigade.link', async (request): Promise<RemoteInbox | null> => {
    if (!link) {
      if (request.action === 'list') return null;
      throw Error('Configure the private link before sending.');
    }
    const { coordinatorId } = request;
    const coordinator = app.runtime(coordinatorId);
    const parent = coordinator.meta;
    if (parent.archived || parent.lane || parent.brigade || parent.chat) throw Error('Choose a project coordinator.');
    const inbox = async (): Promise<RemoteInbox> => ({
      machine: link.machine, peer: link.peer,
      tasks: (await link.list()).map(task => {
        if (task.to === link.machine && starting.has(task.id)) return { ...task, starting: true };
        const worker = task.to === link.machine ? app.brigadeWorker(task.id) : undefined;
        if (!worker) return task;
        if (!app.canManageBrigadeWorker(parent, worker)) return { ...task, otherProject: true };
        const queued = !!worker.queuePaused || app.runtime(worker.id).queue.length > 0;
        return { ...task, worker: { id: worker.id, status: worker.status, busy: busy(app, worker), queued } };
      }),
    });
    if (request.action === 'list') return inbox();
    const { id } = request;
    if (typeof id !== 'string' || !id) throw Error('A request ID is required.');
    if (starting.has(id)) throw Error('The local worker is still starting. Refresh the inbox.');
    switch (request.action) {
      case 'send': {
        const { task, role, provider, model } = request;
        await link.send({ id, task, role, provider, model });
        break;
      }
      case 'approve': {
        if (request.approved !== true || typeof request.task !== 'string' || !['claude', 'codex', 'opencode', 'demo'].includes(request.provider) ||
            typeof request.model !== 'string' || !request.model.trim() || request.model.length > 250) {
          throw Error('Choose and approve a local provider and model.');
        }
        if (app.brigadeWorker(id)) throw Error('A worker already owns this request.');
        // The network claim is part of this approval. A stop during it must count even if a previous stop is still latched.
        const cwd = parent.cwd;
        const stops = app.stopsOf(coordinator);
        starting.add(id);
        let claimed = false;
        try {
          const approved = await link.claim(id, request.task);
          claimed = true;
          if (app.brigadeWorker(id)) throw Error('A worker already owns this request.');
          if (app.runtime(coordinatorId) !== coordinator || coordinator.meta.cwd !== cwd || app.stopsOf(coordinator) !== stops) {
            throw Error('The coordinator was stopped or changed during approval.');
          }
          await app.startBrigade(coordinatorId, {
            name: (approved.role || approved.from).slice(0, 64) + ' · ' + id.slice(0, 8),
            task: approved.task, remoteId: id, paths: [], autoReview: false,
            provider: request.provider, model: request.model.trim(),
          });
        } catch (error) {
          // Never transmit local exception details, file paths, or provider output.
          if (claimed && !app.brigadeWorker(id)) await link.update(id, 'failed');
          throw error;
        } finally {
          starting.delete(id);
        }
        break;
      }
      case 'confirmCancellation':
        await link.confirmCancellation(id);
        break;
      case 'decline':
        await link.update(id, 'declined');
        break;
      case 'stop':
        await link.stop(id);
        break;
      case 'interrupt':
      case 'report': {
        let worker = app.brigadeWorker(id);
        if (worker && !app.canManageBrigadeWorker(parent, worker)) throw Error('Open this task in its original project.');
        if (request.action === 'interrupt') {
          if (!worker) throw Error('No local worker was found.');
          await app.call('brigade.action', { sessionId: worker.id, action: 'cancel' });
          await app.call('session.interrupt', { sessionId: worker.id, hold: true });
          break;
        }
        if (!['running', 'completed', 'failed', 'stopped'].includes(request.status) || typeof request.result !== 'string') {
          throw Error('Choose a valid status and write a report.');
        }
        if (request.status !== 'running' && worker) {
          // After restart queued corrections live on disk until this chat is opened.
          worker = await app.hydrateBrigadeWorker(id);
          if (worker && !app.canManageBrigadeWorker(parent, worker)) throw Error('Open this task in its original project.');
          if (worker && busy(app, worker)) throw Error('Wait for local work and verification to stop.');
          if (worker && app.runtime(worker.id).queue.length) throw Error('Open the worker to send or remove queued messages first.');
        }
        if (!worker && !['stopped', 'failed'].includes(request.status)) throw Error('No local worker was found.');
        if (request.status === 'completed' && worker?.status === 'error') throw Error('Resolve the worker error before marking this complete.');
        await link.update(id, request.status, request.result.trim() || undefined);
        break;
      }
      default:
        throw Error('Unknown Brigade operation.');
    }
    return inbox();
  });
}
