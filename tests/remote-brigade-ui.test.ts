import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { RemoteTask } from '@shared/remote-brigade';
import { RemoteRow } from '../src/features/brigade/RemoteBrigade';

vi.mock('@/state/store', () => {
  const state = { providers: { demo: { id: 'demo', name: 'Demo' } } };
  return { useStore: (select: (store: typeof state) => unknown) => select(state) };
});
vi.mock('@/state/actions', () => ({ openSession: vi.fn() }));
vi.mock('@/lib/bridge', () => ({ bridge: { call: vi.fn() } }));

function render(task: Partial<RemoteTask>) {
  const item: RemoteTask = {
    id: 'unit', from: 'peer', to: 'local', task: 'Review the checkout', createdAt: 1,
    updatedAt: 2, status: 'running', stopRequested: false, ...task,
  };
  return renderToStaticMarkup(createElement(RemoteRow, {
    item, incoming: item.to === 'local', cwd: 'demo-project', busy: false, run: vi.fn(async () => true),
  }));
}

const idle = { id: 'worker', status: 'idle', busy: false, queued: false } as const;
function disabledStatuses(html: string) {
  const choices = html.match(/<select\b[^>]*aria-label="Result status"[^>]*>([\s\S]*?)<\/select>/)?.[1];
  const tags = choices?.match(/<option\b[^>]*>/g) ?? [];
  return ['running', 'completed', 'failed', 'stopped'].filter(status => {
    const option = tags.find(tag => tag.includes(`value="${status}"`));
    expect(option).toBeDefined();
    return /\sdisabled\b/.test(option!);
  });
}

it('shows a local provider choice for a pending request before approval', () => {
  const html = render({ status: 'pending' });
  expect(html).toContain('demo-project');
  expect(html).toContain('Demo');
  expect(html).toContain('Start local worker');
  expect(html).not.toContain('Confirm cancellation');
});

it('lets the receiving computer confirm a withdrawal instead of starting a worker', () => {
  const html = render({ status: 'pending', stopRequested: true });
  expect(html).toContain('Confirm cancellation');
  expect(html).not.toContain('Start local worker');
  expect(html).not.toContain('Report for sender');
});

it('offers neither another approval nor a final report while the worker starts', () => {
  const html = render({ starting: true });
  expect(html).toContain('Starting local worker');
  expect(html).not.toContain('Start local worker');
  expect(html).not.toContain('Report for sender');
});

it('allows an idle worker to finish the report', () => {
  const html = render({ worker: idle });
  expect(disabledStatuses(html)).toEqual([]);
  expect(html).not.toContain('Stop local work');
});

it('directs an idle worker with queued corrections to the queue without offering Stop', () => {
  const html = render({ worker: { ...idle, queued: true } });
  expect(html).toContain('send or remove queued messages');
  expect(html).not.toContain('Stop local work');
  expect(disabledStatuses(html)).toEqual(['completed', 'failed', 'stopped']);
});

it('offers Stop and progress only while background work is still busy', () => {
  const html = render({ worker: { ...idle, busy: true } });
  expect(html).toContain('Stop local work');
  expect(disabledStatuses(html)).toEqual(['completed', 'failed', 'stopped']);
});

it('allows reporting an error without marking the work complete', () => {
  const html = render({ worker: { ...idle, status: 'error' } });
  expect(disabledStatuses(html)).toEqual(['completed']);
});

it('leaves the controls with the project managing the worker', () => {
  const html = render({ otherProject: true });
  expect(html).toContain('Managed by another local coordinator');
  expect(html).not.toContain('Report for sender');
  expect(html).not.toContain('Start local worker');
  expect(html).not.toContain('Stop local work');
});

it('lets the sender request a stop but never approve or confirm it', () => {
  const outgoing = { from: 'local', to: 'peer', status: 'pending' } as const;
  const html = render(outgoing);
  expect(html).toContain('Request stop');
  expect(html).not.toContain('Start local worker');
  expect(html).not.toContain('Decline');
  const withdrawn = render({ ...outgoing, stopRequested: true });
  expect(withdrawn).toContain('Stop requested');
  expect(withdrawn).not.toContain('Confirm cancellation');
  expect(withdrawn).not.toContain('Request stop');
});
