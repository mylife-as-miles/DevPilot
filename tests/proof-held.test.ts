/** A page held for a sign-in is never pictured and never recorded (server/services/sign-ins.ts `anyPageHeld`). */
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import type { BridgeEvent, SessionMeta, ToolItem } from '@shared/protocol';
import type { FrameRequest } from '@shared/proof';
import { SessionRuntime } from '../server/core/runtime';
import { Proofs } from '../server/services/proofs';

const hold = vi.hoisted(() => ({ on: false }));
vi.mock('../server/services/sign-ins', async (whole) => ({ ...(await whole<object>()), anyPageHeld: () => hold.on }));

const homes: string[] = [];
afterEach(() => {
  hold.on = false;
  for (const d of homes.splice(0)) rmSync(d, { recursive: true, force: true });
});
const jpeg = (tag: number) => `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 3, 32, 5, 0, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, tag, 0xff, 0xd9]).toString('base64')}`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function rig(during?: () => void) {
  const home = mkdtempSync(path.join(tmpdir(), 'proof-held-'));
  homes.push(home);
  const meta: SessionMeta = { id: 's1', provider: 'demo', cwd: '/x', title: 't', titleSource: 'auto', model: '', mode: 'default', status: 'running', createdAt: 0, updatedAt: 0, usage: { inputTokens: 0, outputTokens: 0, turns: 0 } };
  const proofs = new Proofs({ dir: home, whole: (_s, it) => it, written: async () => [], capturer: () => null }, { rest: { frame: 5, act: 2, gone: 200 } });
  let shots = 0;
  let frames = 0;
  const rt: SessionRuntime = new SessionRuntime(meta, (e: BridgeEvent) => {
    if (e.type !== 'browser.request') return;
    shots += 1;
    if ((e.request as FrameRequest).frame) frames += 1;
    during?.();
    const tag = frames;
    queueMicrotask(() => rt.answerBrowser(e.request.id, { ok: true, url: 'http://localhost:5173/', title: 'T', image: jpeg(tag), text: '' } as never));
  }, () => {});
  rt.browserPage = { url: 'http://localhost:5173/', title: 'T' } as never;
  let n = 0;
  const step = (kind: string) => {
    const id = `t${++n}`;
    rt.add({ id, ts: Date.now(), type: 'tool', name: 'x', kind, title: '', status: 'running', detail: {} } as ToolItem);
    return id;
  };
  return {
    proofs,
    shots: () => shots,
    frames: () => frames,
    kept: () => (existsSync(path.join(home, 's1')) ? readdirSync(path.join(home, 's1')) : []),
    show: async (kind: string) => {
      const id = step('proof');
      return { ...(await proofs.show(rt, { claims: [{ say: 'x', evidence: [{ kind }] }] }, id)), proof: rt.get<ToolItem>(id)?.proof };
    },
    record: (action: string) => proofs.record(rt, { action }, step('browser')),
  };
}

it('takes no picture of a held page, and keeps none a hold came over', async () => {
  const held = rig();
  hold.on = true;
  expect(await held.show('picture')).toMatchObject({ ok: false, text: expect.stringContaining('held for a sign-in'), proof: undefined });
  expect(held.shots()).toBe(0);
  hold.on = false;
  // The same rig does take one when nothing is held: the refusal above is the hold's.
  expect((await held.show('picture')).ok).toBe(true);

  const late = rig(() => (hold.on = true));
  expect(await late.show('picture')).toMatchObject({ ok: false, proof: undefined });
  expect(late.shots()).toBeGreaterThan(0);
  expect(late.kept()).toEqual([]);
});

it('does not start recording a held page', async () => {
  const r = rig();
  hold.on = true;
  expect((await r.record('start')).text).toContain('held for a sign-in');
  expect(r.shots()).toBe(0);
});

it('ends a recording at the hold, without the frame it came over', async () => {
  let at = Infinity;
  const r = rig(() => {
    if (r.frames() >= at) hold.on = true;
  });
  expect((await r.record('start')).ok).toBe(true);
  await vi.waitFor(() => expect(r.frames()).toBeGreaterThan(3));
  at = r.frames() + 1;
  await vi.waitFor(() => expect(hold.on).toBe(true));
  await wait(60);
  const taken = r.frames();
  await wait(60);
  expect(r.frames()).toBe(taken);
  const said = await r.record('stop');
  expect(said.text).toContain('held for a sign-in');
  const { proof } = await r.show('recording');
  const e = proof!.claims[0].evidence[0];
  if (e.kind !== 'recording') throw new Error('not a recording');
  // Every frame differs here, so the count says that the last one was left out.
  expect(e.frames).toBe(taken - 1);
});
