import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { Database } from '@relate/relate';
import type { ProviderId, ToolItem, TurnItem, UserItem } from '../shared/protocol';
import { SessionRuntime } from '../server/core/runtime';
import { Intelligence } from '../server/intelligence/service';
import { callKnowledge } from '../server/providers/knowledge-tool';

const filename = fileURLToPath(import.meta.url);
const [mode, root] = process.argv.slice(2);
const archive = 'Preserve both total and currency in the checkout response because an older client reads them.';
const rounding = 'Round discounts before applying them to the displayed checkout subtotal.';
const steps = ['claude-learns', 'codex-continues', 'claude-continues'];

if (mode === '--inspect') {
  const sample = fileURLToPath(new URL('../docs/intelligence/sample-store', import.meta.url));
  await inspect(path.resolve(root ?? sample));
} else if (!mode || mode === '--keep-store') {
  const keep = mode === '--keep-store';
  const output = path.resolve('.relate-demo');
  if (keep) await mkdir(output, { recursive: true });
  const dir = await mkdtemp(path.join(keep ? output : os.tmpdir(), 'checkout-'));
  try {
    await mkdir(path.join(dir, 'checkout', 'src'), { recursive: true });
    await copyFile(new URL('./intelligence-fixture/checkout.ts', import.meta.url), path.join(dir, 'checkout', 'src', 'checkout.ts'));
    console.log('Controlled provider replay with real Relate and three independent Node processes');
    for (const step of steps) {
      const child = spawnSync(process.execPath, ['--import', 'tsx', filename, step, dir], { stdio: 'inherit', timeout: 30_000 });
      if (child.error) throw child.error;
      assert.equal(child.status, 0, step);
    }
    if (keep) {
      const projects = path.join(dir, 'profile', 'intelligence', 'projects');
      const [project] = await readdir(projects);
      assert(project, 'The replay must create a persistent project store');
      const store = path.relative(process.cwd(), path.join(projects, project, 'knowledge'));
      console.log(`\nPersistent store: ${store}`);
      console.log(`Reopen read-only: pnpm intelligence:demo --inspect "${store}"`);
    }
  } finally {
    if (!keep) await rm(dir, { recursive: true, force: true });
  }
} else {
  assert(root && steps.includes(mode), 'Usage: pnpm intelligence:demo [--keep-store | --inspect [path]]');
  const phase = mode;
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
      const request = runtime.add<UserItem>({ type: 'user', text: 'Document the legacy checkout contract', state: 'sent' });
      await service.beforePrompt(runtime, request);
      runtime.beginTurn();
      service.begin(runtime);
      const result = await callKnowledge(service, runtime, 'remember_project_decision', {
        title: 'Keep the checkout response compatible', decision: archive, rationale: 'Existing clients cannot update in lockstep.',
        scope: 'project',
      });
      assert(result.ok, result.text);
      runtime.add<ToolItem>({
        type: 'tool', name: 'Edit', kind: 'edit', title: 'Edit checkout', status: 'done', detail: {},
        result: { diff: [{ path: 'src/checkout.ts', status: 'modified', additions: 1, deletions: 1, hunks: [] }] },
      });
      runtime.add<TurnItem>({ type: 'turn', durationMs: 20, stopReason: 'completed' });
      runtime.endTurn();
      service.end(runtime);
      const captureDeadline = Date.now() + 5_000;
      while ((await service.status(runtime)).total !== 2) {
        assert(Date.now() < captureDeadline, 'The checkout replay did not persist the observed task edit');
        await delay(25);
      }
      console.log(`${phase}: committed compatibility decision and observed checkout edit`);
    } else {
      const task = phase === 'codex-continues' ? 'Add discounts to src/checkout.ts' : 'Where should I round discounts in src/checkout.ts?';
      const item = runtime.add<UserItem>({ type: 'user', text: task, state: 'queued' });
      const context = await service.beforePrompt(runtime, item);
      assert(context?.text.includes(provider === 'codex' ? archive : rounding));
      service.delivered(runtime, context!);
      const results = await service.search(runtime, { query: 'src/checkout.ts' });
      const title = provider === 'codex' ? 'Keep the checkout response compatible' : 'Round the discount first';
      const memory = results.find(value => value.title === title);
      assert(memory, `Missing replay memory: ${title}`);
      assert.equal(memory.via, provider === 'codex' ? 'task' : 'file');
      const evidence = await service.detail(runtime, memory.id);
      assert(evidence && evidence.evidence.some(source => source.provider !== provider));
      console.log(`${phase}: ${provider} received ${context!.delivery.ids.length} memories, ${Buffer.byteLength(context!.text)} context bytes`);
      const source = evidence.evidence[0];
      console.log(`  ${memory.title} · via ${memory.via} · ${source.provider} · ${source.sessionId} · ${memory.verification}`);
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

async function inspect(store: string) {
  const connection = Database.open(store, { readOnly: true }).connect();
  const query = `MATCH (f:File {id:$file})<-[:MODIFIED]-(t:Task)-[:PRODUCED_MEMORY]->(m:Memory)
  -[:SUPPORTED_BY]->(:Evidence)-[:FROM_SESSION]->(s:Session)-[:USES_AGENT]->(a:Agent)
WHERE m.kind = 'architectural_decision'
RETURN f.relativePath AS file, t.title AS task, m.title AS decision, m.content AS decisionText,
       s.id AS sourceSession, a.id AS sourceAgent, m.verification AS verification
LIMIT 10`;
  console.log(`Reopened Relate directory read-only: ${path.relative(process.cwd(), store)}\n`);
  console.log(query);
  const { rows } = await connection.queryAsync(query, { file: 'src/checkout.ts' });
  assert(rows.length, 'The store has no checkout decisions on the expected graph path');
  console.log(JSON.stringify(rows, null, 2));
}
