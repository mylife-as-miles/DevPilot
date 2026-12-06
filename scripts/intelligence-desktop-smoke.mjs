import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

assert(process.argv[2], 'Pass the path to the packaged Devpilot executable.');
const executable = path.resolve(process.argv[2]);
const root = mkdtempSync(path.join(os.tmpdir(), 'devpilot-desktop-memory-'));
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
  writeFileSync(path.join(project, 'checkout.ts'), 'export const cents = 100;\n');
  writeFileSync(path.join(profile, 'state.json'), JSON.stringify({
    projects: [], settings: { onboarded: true, prewarm: false }, sessions: [], accounts: [],
  }));
  const saved = launch('save', `
    const status = await bridge.call('intelligence.policy', { sessionId, policy: { enabled: true } });
    if (status.status !== 'ready') throw Error(JSON.stringify(status));
    const result = await bridge.call('intelligence.save', { sessionId, memory: {
      kind: 'technical_constraint', title: ${JSON.stringify(title)},
      content: 'Older clients depend on total and currency.', scope: 'project', relatedFiles: ['checkout.ts'],
    } });
    return 'memory-ok:' + result.id;
  `);
  const restored = launch('restart', `
    const matches = await bridge.call('intelligence.search', { sessionId, search: { query: 'currency' } });
    if (matches.length !== 1 || matches[0].title !== ${JSON.stringify(title)}) throw Error(JSON.stringify(matches));
    return 'memory-ok:' + matches[0].id;
  `);
  assert.equal(restored, saved);
  console.log(`${process.platform}-${process.arch}: packaged desktop persisted and retrieved memory from an independent session after restart`);
} finally {
  rmSync(root, { recursive: true, force: true });
}
