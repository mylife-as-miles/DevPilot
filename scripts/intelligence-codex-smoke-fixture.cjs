#!/usr/bin/env node
const { randomUUID } = require('node:crypto');
const { appendFileSync } = require('node:fs');
const { createInterface } = require('node:readline');
const { spawnSync } = require('node:child_process');

const args = process.argv.slice(2);
if (args.includes('--version')) {
  console.log('codex-cli 1.0.0');
} else if (!args.includes('app-server') || !process.env.DEVPILOT_HANDOVER_SMOKE_RECEIPTS) {
  process.exitCode = 1;
} else {
  const receipts = process.env.DEVPILOT_HANDOVER_SMOKE_RECEIPTS;
  const send = message => process.stdout.write(JSON.stringify(message) + '\n');
  const model = 'controlled-codex';
  createInterface({ input: process.stdin }).on('line', line => {
    const { id, method, params } = JSON.parse(line);
    if (id == null || !method) return;
    const answer = result => send({ id, result });
    switch (method) {
      case 'initialize':
        answer({ userAgent: 'controlled-codex/1.0.0', platformFamily: 'unix', platformOs: process.platform });
        break;
      case 'account/read':
        answer({ account: null, requiresOpenaiAuth: false });
        break;
      case 'model/list':
        answer({ data: [{ id: model, model, displayName: 'Controlled Codex', isDefault: true }], nextCursor: null });
        break;
      case 'skills/list':
      case 'mcpServerStatus/list':
      case 'thread/list':
      case 'thread/turns/list':
        answer({ data: [], nextCursor: null });
        break;
      case 'thread/start':
      case 'thread/resume':
      case 'thread/read':
        answer({ thread: { id: params.threadId ?? randomUUID(), turns: [], model }, model });
        break;
      case 'turn/start': {
        const turnId = randomUUID();
        const { threadId, input } = params;
        const text = input.filter(item => item.type === 'text').map(item => item.text).join('\n');
        appendFileSync(receipts, JSON.stringify({ threadId, text }) + '\n', { mode: 0o600 });
        answer({ turn: { id: turnId, status: 'inProgress', items: [] } });
        setTimeout(() => {
          const item = { id: randomUUID(), type: 'agentMessage', text: 'Controlled continuation received.' };
          if (text.includes('Verify packaged failure fixture') && process.env.DEVPILOT_FAILURE_SMOKE_DIR) {
            const cwd = process.env.DEVPILOT_FAILURE_SMOKE_DIR;
            const observed = spawnSync(process.execPath, ['--test', 'failure.test.mjs'], { cwd, encoding: 'utf8', timeout: 5000, maxBuffer: 32000 });
            const command = { type: 'commandExecution', id: randomUUID(), status: observed.status === 0 ? 'completed' : 'failed',
              command: 'node --test failure.test.mjs', cwd, exitCode: observed.status, aggregatedOutput: (observed.stdout ?? '') + (observed.stderr ?? ''),
              commandActions: [] };
            send({ method: 'item/completed', params: { threadId, turnId, item: command } });
          }
          send({ method: 'item/completed', params: { threadId, turnId, item } });
          send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, items: [item], status: 'completed' } } });
        }, 30);
        break;
      }
      default:
        answer({});
    }
  });
}
