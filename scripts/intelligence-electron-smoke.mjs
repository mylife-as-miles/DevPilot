import assert from 'node:assert/strict';
import { execFileSync, fork } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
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

function parseCode(entry, env, payload) {
  const child = fork(entry, [], {
    execPath: executable, cwd: path.dirname(entry), env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
    execArgv: ['--max-old-space-size=384', '--no-global-search-paths'],
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  return new Promise((resolve, reject) => {
    let reply;
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('The packaged code worker timed out.'));
    }, 15_000);
    child.once('message', message => { reply = message; });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', status => {
      clearTimeout(timer);
      if (status !== 0 || !reply?.draft) return reject(new Error(reply?.error ?? 'The packaged code worker exited.'));
      resolve(reply.draft);
    });
    child.send(payload, error => {
      if (!error) return;
      clearTimeout(timer);
      child.kill();
      reject(error);
    });
  });
}

async function verifyCodeWorker(directory) {
  const entry = path.join(directory, 'code-worker.cjs');
  assert(existsSync(entry), 'The isolated native resources are missing the code worker.');
  assert(existsSync(path.join(directory, 'licenses', 'TypeScript-LICENSE.txt')));
  assert(existsSync(path.join(directory, 'licenses', 'TypeScript-ThirdPartyNoticeText.txt')));
  assert(!existsSync(path.join(directory, 'node_modules', 'typescript')));
  const repo = path.join(realpathSync(root), 'code-fixture');
  mkdirSync(repo);
  const env = {
    PATH: process.env.Path ?? process.env.PATH, SystemRoot: process.env.SystemRoot,
    TMPDIR: process.env.TMPDIR, TMP: process.env.TMP, TEMP: process.env.TEMP,
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull, GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1',
  };
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { cwd: root, env, encoding: 'utf8', timeout: 5000 }).trim();
  git('init', '-q');
  writeFileSync(path.join(repo, 'checkout.ts'), "import { currency } from './currency';\nexport function checkout() { return { currency }; }\n");
  writeFileSync(path.join(repo, 'currency.ts'), "export const currency = 'EUR';\n");
  git('add', '--', 'checkout.ts', 'currency.ts');
  git('-c', 'user.name=Devpilot Smoke', '-c', 'user.email=devpilot@example.test', 'commit', '-qm', 'Code index fixture');
  const commit = git('rev-parse', 'HEAD');
  const draft = await parseCode(entry, env, { root: repo, commit, cached: [] });
  assert.equal(draft.commit, commit);
  assert.equal(draft.parsed, 2);
  const checkout = draft.files.find(file => file.path === 'checkout.ts');
  assert(checkout?.symbols.some(symbol => symbol.name === 'checkout' && symbol.kind === 'function' && symbol.exported));
  assert.deepEqual(checkout.dependencies, ['currency.ts']);
  const warm = await parseCode(entry, env, { root: repo, commit, cached: draft.files });
  assert.equal(warm.parsed, 0);
  assert.deepEqual(warm.files, draft.files);
}

function verifyCompilerPlacement() {
  // Use Electron's own ASAR filesystem so checking the package needs no host ASAR dependency.
  const check = `
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    const path = require('node:path');
    const archive = process.argv[1];
    const shell = path.join(archive, 'dist-electron');
    assert(!fs.readdirSync(shell).some(name => /code-worker\\.cjs$/.test(name)), 'Duplicate code worker inside ASAR');
    assert(!fs.existsSync(path.join(archive, 'node_modules', 'typescript')), 'TypeScript package inside ASAR');
    for (const name of ['app.cjs', 'sdk.cjs']) {
      const text = fs.readFileSync(path.join(shell, name), 'utf8');
      assert(!text.includes('function createScanner('), 'TypeScript compiler inside ' + name);
    }
  `;
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  delete env.NODE_PATH;
  delete env.NODE_OPTIONS;
  execFileSync(executable, ['-e', check, path.join(resources, 'app.asar')], { cwd: root, env, timeout: 10_000, stdio: 'inherit' });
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
  await verifyCodeWorker(isolated);
  verifyCompilerPlacement();
  console.log(`${process.platform}-${process.arch}: packaged Electron indexed committed TypeScript and reused cached facts with its single bundled parser and notices`);
} finally {
  rmSync(root, { recursive: true, force: true });
}
