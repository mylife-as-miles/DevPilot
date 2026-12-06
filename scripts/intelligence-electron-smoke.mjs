import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const executable = path.resolve(process.argv[2] ?? '');
const resources = process.platform === 'darwin'
  ? path.join(path.dirname(executable), '..', 'Resources')
  : path.join(path.dirname(executable), 'resources');
const intelligence = path.join(resources, 'intelligence');
assert(existsSync(path.join(intelligence, 'owner.cjs')), `Packaged intelligence worker missing from ${intelligence}`);

const root = mkdtempSync(path.join(os.tmpdir(), 'devpilot-electron-memory-'));
const scope = { projectId: 'packaged', project: 'Checkout', branchKey: 'main', branch: 'main', worktree: 'fixture', commit: '' };
const stamp = Date.now();
const evidence = { id: 'source', sourceType: 'agent', sessionId: 'session', turnId: 'turn', itemId: 'item', taskId: 'task', provider: 'claude', model: '', timestamp: stamp, branch: 'main', commitSha: '', verification: 'agent_reported' };
const draft = {
  id: 'memory', hash: 'content', kind: 'technical_constraint', title: 'Keep checkout compatible',
  content: 'Preserve total and currency.', scope: 'project', files: ['checkout.ts'], modified: ['checkout.ts'],
  related: [], terms: ['checkout', 'compatible'], task: 'task', taskTitle: 'Checkout', outcome: 'completed', evidence: [evidence],
};

async function launch(directory, expectedCode, run) {
  let seq = 0;
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  delete env.RELATE_LIB;
  delete env.NODE_PATH;
  delete env.NODE_OPTIONS;
  const entry = path.join(directory, 'owner.cjs');
  const child = fork(entry, [path.join(root, 'knowledge')], {
    execPath: executable, execArgv: ['--no-global-search-paths'], env, cwd: directory,
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  const exit = new Promise(resolve => {
    child.once('exit', (code, signal) => resolve({ code, signal }));
    child.once('error', error => resolve({ error }));
  });
  const ask = request => new Promise((resolve, reject) => {
    const finish = (error, value) => {
      clearTimeout(timer);
      child.off('message', message);
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => finish(new Error('Packaged RelateDB request timed out')), 10_000);
    const requestSeq = ++seq;
    const message = reply => {
      if (reply.seq === requestSeq) finish(reply.error ? new Error(reply.error) : undefined, reply.value);
    };
    child.on('message', message);
    void exit.then(result => finish(result.error ?? new Error('Packaged RelateDB worker exited without replying')));
    child.send({ seq: requestSeq, scope, request }, error => { if (error) finish(error); });
  });
  try {
    await run(ask);
  } finally {
    if (child.connected) child.disconnect();
    const timer = setTimeout(() => child.kill(), 1500);
    try { assert.deepEqual(await exit, { code: expectedCode, signal: null }); } finally { clearTimeout(timer); }
  }
}

try {
  // Keep module resolution outside the checkout so this check fails if the
  // packaged resources depend on the developer's pnpm installation.
  const isolated = path.join(root, 'isolated');
  cpSync(intelligence, isolated, { recursive: true });
  await launch(isolated, 0, async ask => {
    assert.equal((await ask({ type: 'status' })).total, 0);
    assert.deepEqual(await ask({ type: 'save', draft }), { id: 'memory', disposition: 'created' });
  });
  await launch(isolated, 0, async ask => {
    const hit = await ask({ type: 'detail', id: 'memory' });
    assert.equal(hit.memory.content, draft.content);
    assert.equal(hit.evidence[0].sessionId, evidence.sessionId);
    const results = await ask({ type: 'search', files: ['checkout.ts'], terms: [], kinds: [], provider: '', inactive: false, limit: 5 });
    assert.equal(results[0].id, 'memory');
  });
  const missing = path.join(root, 'missing-native');
  mkdirSync(missing);
  copyFileSync(path.join(intelligence, 'owner.cjs'), path.join(missing, 'owner.cjs'));
  await launch(missing, 1, async ask => {
    await assert.rejects(ask({ type: 'status' }), { message: 'The RelateDB native library could not load.' });
  });
  console.log(`${process.platform}-${process.arch}: packaged Electron loaded RelateDB, recovered graph data after restart, and reported missing native dependencies`);
} finally {
  rmSync(root, { recursive: true, force: true });
}
