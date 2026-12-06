import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

assert(process.argv[2], 'Pass the path to the packaged Devpilot executable.');
const executable = path.resolve(process.argv[2]);
const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'devpilot-desktop-memory-')));
const project = path.join(root, 'checkout');
const profile = path.join(root, 'profile');
const title = 'Preserve checkout compatibility';
const env = {
  ...process.env,
  SABLE_DEMO: '1',
  SABLE_NO_GITHUB: '1',
  SABLE_HOME: profile,
  SABLE_USER_DATA: path.join(root, 'shell'),
};
delete env.ELECTRON_RUN_AS_NODE;
delete env.RELATE_LIB;
for (const key of Object.keys(env)) if (/^GIT_/i.test(key)) delete env[key];

function git(...args) {
  return execFileSync('git', ['-C', project, ...args], {
    cwd: root, env: { ...env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull }, encoding: 'utf8', timeout: 5000,
  }).trim();
}

function launch(phase, body) {
  const expression = `(async () => {
    const bridge = sable.bridge;
    const { session } = await bridge.call('session.create', {
      provider: 'demo', cwd: ${JSON.stringify(project)}, title: 'Packaged project memory ${phase}',
    });
    const sessionId = session.id;
    ${body}
  })()`;
  const run = spawnSync(executable, [
    '--disable-gpu', '--wait=10', `--screenshot=${path.join(root, phase + '.png')}`, `--eval=${expression}`,
  ], { cwd: root, env, encoding: 'utf8', timeout: 45_000 });
  if (run.error) throw run.error;
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const id = run.stdout.match(/^\[eval\] memory-ok:([0-9a-f]+)$/m)?.[1];
  assert(id, run.stdout + run.stderr);
  return id;
}

try {
  mkdirSync(project);
  mkdirSync(profile);
  writeFileSync(path.join(project, 'checkout.ts'), "import { currency } from './currency';\nexport function checkout() { return { currency }; }\n");
  writeFileSync(path.join(project, 'currency.ts'), "export const currency = 'EUR';\n");
  git('init', '-q');
  git('add', '--', 'checkout.ts', 'currency.ts');
  git('-c', 'user.name=Devpilot Smoke', '-c', 'user.email=devpilot@example.test', 'commit', '-qm', 'Desktop code index fixture');
  const commit = git('rev-parse', 'HEAD');
  writeFileSync(path.join(profile, 'state.json'), JSON.stringify({
    projects: [], settings: { onboarded: true, prewarm: false }, sessions: [], accounts: [],
  }));
  const saved = launch('save', `
    const status = await bridge.call('intelligence.policy', { sessionId, policy: { enabled: true } });
    if (status.status !== 'ready') throw Error(JSON.stringify(status));
    const index = await bridge.call('codebase.build', { sessionId });
    if (index.state !== 'ready' || index.index.commit !== ${JSON.stringify(commit)} || index.index.parsed !== 2) throw Error(JSON.stringify(index));
    const result = await bridge.call('intelligence.save', { sessionId, memory: {
      kind: 'technical_constraint', title: ${JSON.stringify(title)},
      content: 'Older clients depend on total and currency.', scope: 'project', relatedFiles: ['checkout.ts'],
    } });
    return 'memory-ok:' + result.id;
  `);
  const restored = launch('restart', `
    const matches = await bridge.call('intelligence.search', { sessionId, search: { query: 'currency' } });
    if (matches.length !== 1 || matches[0].title !== ${JSON.stringify(title)}) throw Error(JSON.stringify(matches));
    const code = await bridge.call('codebase.search', { sessionId, query: 'checkout' });
    if (code.index.commit !== ${JSON.stringify(commit)} || !code.matches.some(symbol => symbol.name === 'checkout')) throw Error(JSON.stringify(code));
    const dependencies = await bridge.call('codebase.file', { sessionId, path: 'checkout.ts' });
    if (!dependencies.file?.dependencies.includes('currency.ts') || !dependencies.file.memoryIds.includes(matches[0].id)) throw Error(JSON.stringify(dependencies));
    return 'memory-ok:' + matches[0].id;
  `);
  assert.equal(restored, saved);
  console.log(`${process.platform}-${process.arch}: packaged desktop persisted and retrieved linked project memory and code facts after restart`);
} finally {
  rmSync(root, { recursive: true, force: true });
}
