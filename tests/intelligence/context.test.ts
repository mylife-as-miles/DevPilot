import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { SessionRuntime } from '../../server/core/runtime';
import { Intelligence } from '../../server/intelligence/service';
import type { UserItem } from '../../shared/protocol';
import type { MemoryInput } from '../../shared/intelligence';

it('retrieves changed tasks immediately and resends only changed revisions', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'devpilot-context-'));
  const cwd = path.join(directory, 'project');
  const memory = new Intelligence(path.join(directory, 'profile'));
  const session = (id: string, provider: 'claude' | 'codex') => new SessionRuntime({
    cwd, provider, id, title: id, titleSource: 'user', model: provider, mode: 'default', status: 'idle',
    createdAt: 1, updatedAt: 1, usage: { inputTokens: 0, outputTokens: 0, turns: 0 },
  }, () => {}, () => {});
  const writer = session('writer', 'claude');
  const reader = session('reader', 'codex');
  const cart: MemoryInput = {
    kind: 'technical_constraint', title: 'Preserve cart fields', content: 'Legacy carts depend on the currency field.', relatedFiles: ['cart.ts'],
  };
  const ledger: MemoryInput = {
    kind: 'architectural_decision', title: 'Ledger entries', content: 'Store ledger entries in canonical units.', relatedFiles: ['ledger.ts'],
  };

  async function delivery(text: string) {
    const user = reader.add<UserItem>({ type: 'user', text, state: 'sent' });
    const context = await memory.beforePrompt(reader, user);
    if (context) memory.delivered(reader, context);
    expect(user.text).toBe(text);
    return context;
  }

  try {
    await mkdir(cwd);
    expect((await memory.configure(writer, { enabled: true })).status).toBe('ready');
    const first = await memory.remember(writer, cart);
    const second = await memory.remember(writer, ledger);
    expect((await delivery('cart.ts'))?.delivery.ids).toEqual([first.id]);
    expect(await delivery('cart.ts')).toBeUndefined();
    expect((await delivery('ledger.ts'))?.delivery.ids).toEqual([second.id]);
    expect(await delivery('cart.ts')).toBeUndefined();
    const initial = await memory.detail(reader, first.id);
    expect(await memory.remember(reader, cart)).toMatchObject({ id: first.id, disposition: 'merged' });
    const merged = await memory.detail(reader, first.id);
    expect(merged?.memory.updatedAt).toBeGreaterThan(initial!.memory.updatedAt);
    expect(merged?.evidence).toHaveLength(2);
    const revised = await delivery('cart.ts');
    expect(revised?.delivery.ids).toEqual([first.id]);
    expect(revised?.text).toContain(`"updatedAt":${merged?.memory.updatedAt}`);
    expect(await delivery('cart.ts')).toBeUndefined();
    await memory.change(writer, first.id, 'confirm');
    expect((await delivery('cart.ts'))?.text).toContain('"verification":"user_confirmed"');
  } finally {
    try { await memory.dispose(); } finally { await rm(directory, { recursive: true, force: true }); }
  }
}, 12_000);
