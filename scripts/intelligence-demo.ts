import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ProviderId, UserItem } from '../shared/protocol';
import { SessionRuntime } from '../server/core/runtime';
import { Intelligence } from '../server/intelligence/service';
import { callKnowledge } from '../server/providers/knowledge-tool';

const filename = fileURLToPath(import.meta.url);
const [phase, root] = process.argv.slice(2);
const archive = 'Preserve both total and currency in the checkout response because an older client reads them.';
const rounding = 'Round discounts before applying them to the displayed checkout subtotal.';

if (!phase) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'devpilot-intelligence-demo-'));
  try {
    await mkdir(path.join(dir, 'checkout', 'src'), { recursive: true });
    await copyFile(new URL('./intelligence-fixture/checkout.ts', import.meta.url), path.join(dir, 'checkout', 'src', 'checkout.ts'));
    console.log('Deterministic provider replay with real RelateDB and independent Node processes');
    for (const step of ['claude-learns', 'codex-continues', 'claude-continues']) {
      const child = spawnSync(process.execPath, ['--import', 'tsx', filename, step, dir], { stdio: 'inherit', timeout: 30_000 });
      if (child.error) throw child.error;
      assert.equal(child.status, 0, step);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
} else {
  const provider: ProviderId = phase.startsWith('codex') ? 'codex' : 'claude';
  const runtime = new SessionRuntime({
    id: phase, cwd: path.join(root, 'checkout'), title: 'Checkout fixture', titleSource: 'user', provider,
    model: 'deterministic replay', mode: 'default', status: 'idle', createdAt: Date.now(), updatedAt: Date.now(),
    usage: { inputTokens: 0, outputTokens: 0, turns: 0 },
  }, () => {}, () => {});
  const service = new Intelligence(path.join(root, 'profile'));
  try {
    if (phase === 'claude-learns') {
      await service.configure(runtime, { enabled: true });
      const result = await callKnowledge(service, runtime, 'remember_project_decision', {
        title: 'Keep the checkout response compatible', decision: archive, rationale: 'Existing clients cannot update in lockstep.',
        scope: 'project', affectedFiles: ['src/checkout.ts'],
      });
      assert(result.ok, result.text);
      console.log(`${phase}: committed memory ${JSON.parse(result.text).id.slice(0, 12)}`);
    } else {
      const task = phase === 'codex-continues' ? 'Add discounts to src/checkout.ts' : 'Where should I round discounts in src/checkout.ts?';
      const item = runtime.add<UserItem>({ type: 'user', text: task, state: 'queued' });
      const context = await service.beforePrompt(runtime, item);
      assert(context?.text.includes(provider === 'codex' ? archive : rounding));
      service.delivered(runtime, context!);
      const results = await service.search(runtime, { query: 'src/checkout.ts' });
      const memory = results.find(value => value.provider !== provider)!;
      const evidence = await service.detail(runtime, memory.id);
      assert(evidence && evidence.evidence.some(source => source.provider !== provider));
      console.log(`${phase}: ${provider} received ${context!.delivery.ids.length} memories, ${Buffer.byteLength(context!.text)} context bytes`);
      console.log(`  ${memory.title} · ${memory.via} · ${evidence.evidence[0].provider} · ${evidence.evidence[0].sessionId} · ${memory.verification}`);
      if (provider === 'codex') {
        const result = await callKnowledge(service, runtime, 'remember_project_memory', {
          kind: 'technical_constraint', title: 'Round the discount first', content: rounding,
          scope: 'project', relatedFiles: ['src/checkout.ts'],
        });
        assert(result.ok, result.text);
      } else {
        await service.configure(runtime, { enabled: false });
        const disabled = await service.beforePrompt(runtime, item);
        assert.equal(disabled, undefined);
        console.log('memory disabled: 0 retrieved memories, 0 context bytes');
      }
    }
  } finally {
    await service.dispose();
  }
}
