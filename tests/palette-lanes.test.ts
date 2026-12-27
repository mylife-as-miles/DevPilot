import { expect, it } from 'vitest';
import type { SessionMeta } from '@shared/protocol';
import { buildItems } from '@/features/palette/items';

it('reserves lane creation for regular chats and sends active workers to inspect their lane', () => {
  const active: SessionMeta = {
    id: 'chat', cwd: 'repo', provider: 'demo', model: 'demo-large', mode: 'default', status: 'idle',
    title: 'Work', titleSource: 'user', createdAt: 1, updatedAt: 1, usage: { inputTokens: 0, outputTokens: 0, turns: 0 },
  };
  const laneActions = () => buildItems({ sessions: [active], projects: [], activeId: active.id, active, installed: ['demo'], homeProvider: 'demo' })
    .filter(item => item.id.startsWith('action:lane:')).map(item => item.title);
  expect(laneActions()).toEqual(['Move chat to a lane']);
  active.brigade = { coordinatorId: 'parent', provider: 'demo', name: 'Worker', paths: [], autoReview: false };
  active.lane = { root: 'repo', folder: 'repo', path: 'lane', branch: 'sable/work', from: 'main', base: 'sha', createdAt: 1 };
  expect(laneActions()).toEqual(['Inspect or discard the Brigade lane']);
  active.lane = null;
  for (const outcome of ['landed', 'discarded'] as const) {
    active.brigade.outcome = outcome;
    expect(laneActions()).toEqual([]);
  }
});
