import { z } from 'zod';
import type { App } from '../app';

export function registerIntelligence(app: App) {
  const service = app.intelligence;
  app.register('intelligence.status', ({ sessionId }) => service.status(app.runtime(sessionId)));
  app.register('intelligence.policy', ({ sessionId, policy }) => service.configure(app.runtime(sessionId), policy));
  app.register('intelligence.search', ({ sessionId, search }) => service.search(app.runtime(sessionId), search));
  app.register('intelligence.detail', ({ sessionId, id }) => service.detail(app.runtime(sessionId), id));
  app.register('intelligence.freshness', ({ sessionId, id }) => service.freshness(app.runtime(sessionId), id));
  app.register('intelligence.save', ({ sessionId, memory, replaces }) => service.remember(app.runtime(sessionId), memory, { user: true, replaces }));
  app.register('intelligence.change', async ({ sessionId, id, action }) => {
    const change = z.enum(['confirm', 'archive', 'forget', 'dispute']).parse(action);
    await service.change(app.runtime(sessionId), id, change);
    return { ok: true };
  });
  app.register('intelligence.clear', async ({ sessionId, confirm }) => {
    if (confirm !== true) throw new Error('Confirm clearing all saved project memories.');
    await service.clear(app.runtime(sessionId));
    return { ok: true };
  });
  const handover = service.handover;
  app.register('handover.overview', ({ sessionId }) => handover.overview(app.runtime(sessionId)));
  app.register('handover.configure', ({ sessionId, policy }) => handover.configure(app.runtime(sessionId), policy));
  app.register('handover.editTask', ({ sessionId, edit }) => handover.editTask(app.runtime(sessionId), edit));
  app.register('handover.checkpoint', ({ sessionId }) => handover.checkpoint(app.runtime(sessionId)));
  app.register('handover.preview', ({ sessionId, id }) => handover.inspect(app.runtime(sessionId), id));
  app.register('handover.cancel', ({ sessionId, id }) => handover.cancel(app.runtime(sessionId), id));
  const failures = service.failures;
  app.register('failures.overview', ({ sessionId }) => failures.overview(app.runtime(sessionId)));
  app.register('failures.configure', ({ sessionId, policy }) => failures.configure(app.runtime(sessionId), policy));
  app.register('failures.search', ({ sessionId, query }) => failures.search(app.runtime(sessionId), query));
  app.register('failures.detail', ({ sessionId, id }) => failures.detail(app.runtime(sessionId), id));
  app.register('failures.edit', ({ sessionId, id, edit }) => failures.edit(app.runtime(sessionId), id, edit));
  app.register('failures.clear', ({ sessionId, confirm }) => failures.clear(app.runtime(sessionId), confirm));
  const code = service.code;
  app.register('codebase.status', ({ sessionId, mode }) => code.status(app.runtime(sessionId), mode));
  app.register('codebase.build', ({ sessionId, mode }) => code.build(app.runtime(sessionId), mode));
  app.register('codebase.configure', ({ sessionId, policy }) => code.configure(app.runtime(sessionId), policy));
  app.register('codebase.cancel', ({ sessionId }) => code.cancel(app.runtime(sessionId)));
  app.register('codebase.search', ({ sessionId, query, limit, mode }) => code.search(app.runtime(sessionId), { query, limit, mode }));
  app.register('codebase.file', ({ sessionId, path, mode }) => code.fileView(app.runtime(sessionId), { path, mode }));
  app.register('codebase.inspect', ({ sessionId, path, mode }) => code.inspect(app.runtime(sessionId), path, mode));
  app.register('codebase.symbol', ({ sessionId, id, mode }) => code.symbol(app.runtime(sessionId), id, mode));
  app.register('codebase.impact', ({ sessionId, options, mode }) => code.impact(app.runtime(sessionId), options, mode));
  app.register('codebase.history', ({ sessionId, path, limit }) => code.history(app.runtime(sessionId), { path, limit }));
  app.register('codebase.contextDelivery', ({ sessionId }) => service.codeDelivery(app.runtime(sessionId)));
  app.register('codebase.clear', ({ sessionId, confirm, mode }) => {
    if (confirm !== true) throw new Error('Confirm removing this codebase index.');
    return code.clear(app.runtime(sessionId), mode);
  });
}
