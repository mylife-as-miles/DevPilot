import { z } from 'zod';
import type { App } from '../app';

export function registerIntelligence(app: App) {
  const service = app.intelligence;
  app.register('intelligence.status', ({ sessionId }) => service.status(app.runtime(sessionId)));
  app.register('intelligence.policy', ({ sessionId, policy }) => service.configure(app.runtime(sessionId), policy));
  app.register('intelligence.search', ({ sessionId, search }) => service.search(app.runtime(sessionId), search));
  app.register('intelligence.detail', ({ sessionId, id }) => service.detail(app.runtime(sessionId), id));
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
  app.register('codebase.status', ({ sessionId }) => service.codeStatus(app.runtime(sessionId)));
  app.register('codebase.build', ({ sessionId }) => service.buildCodeIndex(app.runtime(sessionId)));
  app.register('codebase.search', ({ sessionId, query, limit }) => service.searchCodeSymbols(app.runtime(sessionId), query, limit));
  app.register('codebase.file', ({ sessionId, path }) => service.codeFile(app.runtime(sessionId), path));
  app.register('codebase.clear', ({ sessionId, confirm }) => {
    if (confirm !== true) throw new Error('Confirm removing this codebase index.');
    return service.clearCodeIndex(app.runtime(sessionId));
  });
}
