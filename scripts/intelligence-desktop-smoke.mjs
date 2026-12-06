import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

assert(process.argv[2], 'Pass the path to the packaged Devpilot executable.');
const executable = path.resolve(process.argv[2]);
const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'devpilot-desktop-memory-')));
const project = path.join(root, 'checkout');
const profile = path.join(root, 'profile');
const title = 'Preserve checkout compatibility';
const currencyFile = path.join(project, 'currency.js');
const currency = "export function currency() { return 'EUR'; }\nexport const oldRate = 1;\n";
const modifiedCurrency = currency.replace('EUR', 'GBP').replace('oldRate', 'newRate');
const fixtureTime = new Date('2025-01-01T00:00:00Z');
const controlledCodex = path.join(root, 'controlled-codex');
const receipts = path.join(root, 'provider-receipts.jsonl');
const env = {
  ...process.env,
  SABLE_DEMO: '1',
  SABLE_DEMO_SPEED: '0',
  SABLE_NO_GITHUB: '1',
  SABLE_HOME: profile,
  SABLE_USER_DATA: path.join(root, 'shell'),
  SABLE_CODEX_BIN: controlledCodex,
  DEVPILOT_HANDOVER_SMOKE_RECEIPTS: receipts,
  DEVPILOT_FAILURE_SMOKE_DIR: project,
};
delete env.ELECTRON_RUN_AS_NODE;
delete env.RELATE_LIB;
for (const key of Object.keys(env)) if (/^GIT_/i.test(key)) delete env[key];

function git(...args) {
  return execFileSync('git', ['-C', project, ...args], {
    cwd: root, env: { ...env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull }, encoding: 'utf8', timeout: 5000,
  }).trim();
}

function launch(phase, body, existingSession) {
  const expression = `(async () => {
    const bridge = sable.bridge;
    const sessionId = ${JSON.stringify(existingSession ?? '')} || (await bridge.call('session.create', {
      provider: 'demo', cwd: ${JSON.stringify(project)}, title: 'Packaged code graph ${phase}',
    })).session.id;
    const call = (method, args = {}) => bridge.call(method, { sessionId, ...args });
    const expect = (condition, reason, actual) => {
      if (!condition) throw Error(reason + ' ' + JSON.stringify(actual));
    };
    async function until(read, accept, reason) {
      for (let i = 0; i < 140; i++) {
        const value = await read();
        if (accept(value)) return value;
        if (i === 139) throw Error(reason + ' ' + JSON.stringify(value).slice(0, 1200));
        await new Promise(resolve => setTimeout(resolve, 80));
      }
    }
    async function symbol(mode, name, path, language) {
      const result = await call('codebase.search', { mode, query: name });
      const found = result.matches.find(item => item.name === name && item.path === path);
      expect(found?.language === language && found.id && found.revision, 'Expected symbol ' + name, result);
      return found;
    }
    ${body}
  })()`;
  const run = spawnSync(executable, [
    '--disable-gpu', '--wait=10', `--screenshot=${path.join(root, phase + '.png')}`, `--eval=${expression}`,
  ], { cwd: root, env, encoding: 'utf8', timeout: 45_000 });
  if (run.error) throw run.error;
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const json = run.stdout.match(/^\[eval\] (\{[^\r\n]+\})\r?$/m)?.[1];
  assert(json, run.stdout + run.stderr);
  return JSON.parse(json);
}

try {
  mkdirSync(project);
  mkdirSync(profile);
  copyFileSync(fileURLToPath(new URL('./intelligence-codex-smoke-fixture.cjs', import.meta.url)), controlledCodex);
  chmodSync(controlledCodex, 0o700);
  writeFileSync(path.join(project, 'checkout.ts'), "import { currency } from './currency.js';\nexport function checkout(): string { return currency(); }\n");
  writeFileSync(currencyFile, currency);
  utimesSync(currencyFile, fixtureTime, fixtureTime);
  const initial = statSync(currencyFile);
  git('init', '-q');
  git('add', '--', 'checkout.ts', 'currency.js');
  git('-c', 'user.name=Devpilot Smoke', '-c', 'user.email=devpilot@example.test', 'commit', '-qm', 'Desktop code index fixture');
  const commit = git('rev-parse', 'HEAD');
  writeFileSync(path.join(profile, 'state.json'), JSON.stringify({
    projects: [], settings: { onboarded: true, prewarm: false }, sessions: [], accounts: [],
  }));
  const saved = launch('save', `
    const status = await call('intelligence.policy', { policy: { enabled: true } });
    expect(status.status === 'ready', 'Memory unavailable', status);
    const committed = await call('codebase.build', { mode: 'committed' });
    expect(committed.state === 'ready' && committed.index.commit === ${JSON.stringify(commit)} && committed.index.complete &&
      committed.index.files === 2 && committed.index.languages.includes('typescript') && committed.index.languages.includes('javascript'),
      'Expected a complete TypeScript and JavaScript committed index', committed);
    const checkout = await symbol('committed', 'checkout', 'checkout.ts', 'typescript');
    const currency = await symbol('committed', 'currency', 'currency.js', 'javascript');
    const impact = await call('codebase.impact', { mode: 'committed', options: {
      symbolId: checkout.id, direction: 'outgoing', kinds: ['calls'], depth: 1,
    } });
    expect(impact.staticOnly && impact.paths.some(item => item.confidence === 'static' && item.via.includes('calls') &&
      item.nodes.at(-1)?.id === currency.id && item.sites?.some(site => site.line === 2)), 'Missing TypeScript-to-JavaScript call', impact);
    const effective = await call('codebase.build', { mode: 'effective' });
    expect(effective.state === 'ready' && effective.index.mode === 'effective' && effective.index.changes === 0,
      'Expected a clean effective index', effective);
    const result = await call('intelligence.save', { memory: {
      kind: 'technical_constraint', title: ${JSON.stringify(title)},
      content: 'Older clients depend on total and currency.', scope: 'project', relatedFiles: ['checkout.ts', 'currency.js'],
    } });
    const working = await symbol('effective', 'currency', 'currency.js', 'javascript');
    expect(working.layer === 'committed' && working.id === currency.id && working.revision === currency.revision,
      'Expected matching symbol identities for a clean checkout', working);
    return { sessionId, memoryId: result.id, generation: committed.index.generation, effective: effective.index.generation,
      fingerprint: effective.index.fingerprint, symbolId: currency.id, revision: currency.revision };
  `);
  assert.match(saved.memoryId, /^[0-9a-f]{64}$/);

  assert.equal(Buffer.byteLength(modifiedCurrency), Buffer.byteLength(currency));
  writeFileSync(currencyFile, modifiedCurrency);
  utimesSync(currencyFile, fixtureTime, fixtureTime);
  const edited = statSync(currencyFile);
  assert.equal(edited.size, initial.size);
  assert.equal(edited.mtimeMs, initial.mtimeMs);

  const prepared = launch('prepare-handover', `
    const before = ${JSON.stringify(saved)};
    const matches = await call('intelligence.search', { search: { query: 'currency' } });
    expect(matches.length === 1 && matches[0].title === ${JSON.stringify(title)} && matches[0].id === before.memoryId,
      'Missing project memory after restart', matches);
    const inspection = await call('codebase.inspect', { mode: 'committed', path: 'checkout.ts' });
    expect(inspection.index.generation === before.generation && inspection.file?.imports.some(item => item.target === 'currency.js') &&
      inspection.file.memoryIds.includes(before.memoryId), 'Missing persisted import or related memory', inspection);

    const effective = await call('codebase.build', { mode: 'effective' });
    expect(effective.state === 'ready' && effective.index.commit === ${JSON.stringify(commit)} &&
      effective.index.generation !== before.effective && effective.index.fingerprint !== before.fingerprint && effective.index.changes === 1,
      'Same-size edit did not produce a fresh effective index', effective);
    const working = await symbol('effective', 'currency', 'currency.js', 'javascript');
    const newRate = await symbol('effective', 'newRate', 'currency.js', 'javascript');
    expect(working.layer === 'working_tree' && newRate.layer === 'working_tree' && working.id === before.symbolId && working.revision !== before.revision,
      'Working tree source revision was not applied', { working, newRate });
    const committed = await call('codebase.status', { mode: 'committed' });
    const stable = await symbol('committed', 'currency', 'currency.js', 'javascript');
    const oldRate = await symbol('committed', 'oldRate', 'currency.js', 'javascript');
    const committedNew = await call('codebase.search', { mode: 'committed', query: 'newRate' });
    expect(committed.state === 'ready' && committed.index.generation === before.generation && stable.id === before.symbolId &&
      stable.revision === before.revision && stable.layer === 'committed' && oldRate.layer === 'committed' &&
      !committedNew.matches.some(item => item.name === 'newRate'), 'Effective refresh altered the committed view', { committed, stable, oldRate, committedNew });

    await call('handover.configure', { policy: { enabled: true, capture: true, graph: true } });
    const active = await call('handover.editTask', { edit: {
      action: 'start', objective: 'Complete the checkout compatibility task.', requirements: ['Preserve total and currency in the response.'],
    } });
    expect(active.task?.id, 'Expected a durable active task', active);
    const sent = await call('session.send', { text: 'Hello' });
    expect(sent.ok, 'The controlled source provider did not receive a prompt', sent);
    const captured = await until(() => call('handover.overview'), view => view.checkpoint?.reason === 'turn', 'No checkpoint from the settled source turn');
    expect(captured.checkpoint.workspace.changes.some(item => item.path === 'currency.js' && item.working === 'modified' &&
      item.attribution !== 'observed') && !captured.checkpoint.observedFiles.includes('currency.js'),
      'Checkpoint did not distinguish the preceding worktree change from agent activity', captured);
    const switched = await call('session.switchAgent', { provider: 'codex' });
    expect(switched.ok, 'Packaged provider switch was refused', switched);
    const staged = await until(() => call('handover.overview'), view => view.transfers.some(record => record.state === 'prepared'), 'No prepared transfer');
    const transfer = staged.transfers.find(record => record.state === 'prepared');
    expect(transfer.taskId === active.task.id && transfer.checkpointId === captured.checkpoint.id,
      'Expected a transfer using the observed checkpoint', { captured, transfer });
    return { taskId: active.task.id, transferId: transfer.id, checkpointId: transfer.checkpointId, memoryId: before.memoryId };
  `, saved.sessionId);

  writeFileSync(path.join(project, 'failure.test.mjs'), "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { currency } from './currency.js';\ntest('checkout currency retains the original contract', () => assert.equal(currency(), 'EUR'));\n");
  const restored = launch('deliver-handover', `
    const before = ${JSON.stringify(prepared)};
    const recovered = await call('handover.overview');
    expect(recovered.task?.id === before.taskId && recovered.transfers.some(transfer => transfer.id === before.transferId &&
      transfer.checkpointId === before.checkpointId && transfer.state === 'prepared'), 'Task transfer did not survive restart', recovered);
    const preview = await call('handover.preview', { id: before.transferId });
    expect(preview.checkpoint.id === before.checkpointId && preview.transfer.id === before.transferId &&
      preview.task.requirements.some(item => item.text.includes('total and currency')),
      'Checkpoint preview lost its task requirements', preview);
    const acceptedText = 'Continue the checkout task from the saved checkpoint.';
    expect((await call('session.send', { text: acceptedText, submitId: 'packaged-first-handover-submit' })).ok,
      'Controlled Codex could not receive the continuation');
    const delivered = await until(() => call('handover.overview'), view => view.transfers.some(record => record.id === before.transferId &&
      record.state === 'delivered' && record.manifest?.bytes > 0), 'No native Codex delivery receipt');
    const snapshot = await until(() => call('session.snapshot'), view => view.session.status === 'idle' &&
      view.items.some(item => item.type === 'user' && item.text === acceptedText && item.state === 'sent'),
      'Accepted continuation changed the user timeline card');
    expect(snapshot.session.provider === 'codex', 'Expected the real Codex adapter to be selected', snapshot.session);
    expect((await call('session.send', { text: 'Check remaining work.', submitId: 'packaged-second-handover-submit' })).ok,
      'Controlled Codex could not receive another prompt');
    await until(() => call('session.snapshot'), view => view.session.status === 'idle' &&
      view.items.some(item => item.type === 'user' && item.text === 'Check remaining work.' && item.state === 'sent'), 'Second prompt did not finish');
    const receipt = delivered.transfers.find(record => record.id === before.transferId).manifest;
    expect(receipt.memory.some(reference => reference.id === before.memoryId), 'Graph-related memory was omitted from the accepted handover', receipt);
    await call('failures.configure', { policy: { enabled: true, capture: true } });
    expect((await call('session.send', { text: 'Verify packaged failure fixture.' })).ok, 'Could not start the fixed command fixture');
    const history = await until(() => call('failures.overview'), result => result.matches.some(match =>
      match.episode.signature.diagnostic.includes('checkout currency retains the original contract')), 'Observed failure was not persisted');
    const episode = history.matches.find(match => match.episode.signature.diagnostic.includes('checkout currency')).episode;
    return { transferId: before.transferId, receipt, episodeId: episode.id, fingerprint: episode.signature.fingerprint };
  `, saved.sessionId);
  const providerPrompts = readFileSync(receipts, 'utf8').trim().split('\n').map(line => JSON.parse(line))
    .filter(row => row.text.includes('Continue the checkout task') || row.text.includes('Check remaining work.'));
  assert.equal(providerPrompts.length, 2);
  assert.equal(providerPrompts.filter(row => row.text.includes(prepared.transferId)).length, 1);
  assert.equal(providerPrompts[0].threadId, providerPrompts[1].threadId);
  assert.equal(restored.receipt.checkpointId, prepared.checkpointId);
  const experience = launch('restore-failures', `
    const matches = await call('failures.search', { query: { fingerprint: ${JSON.stringify(restored.fingerprint)} } });
    expect(matches.some(match => match.episode.id === ${JSON.stringify(restored.episodeId)} && match.via === 'exact'), 'Missing failure after restart', matches);
    const detail = await call('failures.detail', { id: ${JSON.stringify(restored.episodeId)} });
    expect(detail.observations.some(item => item.source === 'observed' && item.exitCode === 1 && item.provider === 'codex'), 'Missing observed failure evidence', detail);
    return { id: detail.episode.id };
  `, saved.sessionId);
  assert.equal(experience.id, restored.episodeId);
  console.log(`${process.platform}-${process.arch}: packaged desktop persisted memory, code graph, task and checkpoint, rebuilt an isolated effective index for a same-size edit, and delivered the restored handover once through the controlled native Codex adapter`);
  console.log(`${process.platform}-${process.arch}: packaged desktop recovered a real local test failure accepted through the controlled Codex transport`);
} finally {
  rmSync(root, { recursive: true, force: true });
}
