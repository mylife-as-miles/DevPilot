import { cp, link, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { captureLaws, checkProof } from '../server/verification';

const folders: string[] = [];
const signal = new AbortController().signal;
async function fixture() {
  const folder = await mkdtemp(path.join(tmpdir(), 'devpilot-laws-'));
  folders.push(folder);
  const root = path.join(folder, 'example project');
  await cp(path.resolve('docs/verified-coding'), root, { recursive: true });
  return { root, folder, laws: path.join(root, 'LAWS.bend'), proof: path.join(root, 'PROOF.bend'), model: path.join(root, 'Refund.bend') };
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(folders.splice(0).map(folder => rm(folder, { recursive: true, force: true })));
});

it('requires actual local laws before any work and binds the original bytes to the turn', async () => {
  const { root, laws } = await fixture();
  const initial = await captureLaws(root, signal);
  expect(initial.digest).toMatch(/^[0-9a-f]{64}$/);
  await writeFile(laws, 'import Base\n# law vacuous:\n');
  await expect(captureLaws(root, signal)).rejects.toThrow(/at least one law/);
  expect(await checkProof(initial, signal)).toMatchObject({ status: 'failed', detail: expect.stringContaining('LAWS.bend changed') });
  await rm(laws);
  await expect(captureLaws(root, signal)).rejects.toThrow(/LAWS.bend/);
});

it.each(['import ../Refund.bend as Refund', 'import other/Refund as R', 'import /tmp/external.bend',
  'import ./A.bend as A\nimport ./CON.bend as Device', '# import ./LAWS.bend', 'import ./Refund.bend as R'])(
  'rejects unsupported or disconnected proof imports before looking for Bend (%s)', async line => {
    const { root, proof } = await fixture();
    const initial = await captureLaws(root, signal);
    await writeFile(proof, 'import Base\n' + line + '\n');
    expect((await checkProof(initial, signal)).status).toBe('failed');
  },
);

it('refuses links, oversized input, and invalid UTF-8 even in transitive dependencies', async () => {
  const { root, folder, model } = await fixture();
  const initial = await captureLaws(root, signal);
  const alias = path.join(folder, 'alias');
  await link(model, alias);
  expect((await checkProof(initial, signal)).status).toBe('failed');
  await rm(alias);
  for (const bad of [Buffer.alloc(256 * 1024 + 1), Buffer.from([0xff])]) {
    await writeFile(model, bad);
    expect((await checkProof(initial, signal)).status).toBe('failed');
  }
});

it('never runs a project-supplied checker and cancellation cannot pass', async () => {
  const { root } = await fixture();
  const initial = await captureLaws(root, signal);
  await writeFile(path.join(root, process.platform === 'win32' ? 'bend.exe' : 'bend'), 'untrusted', { mode: 0o700 });
  vi.stubEnv('PATH', root);
  if (process.platform === 'win32') vi.stubEnv('Path', root);
  expect(await checkProof(initial, signal)).toMatchObject({ status: 'unavailable', detail: expect.stringContaining('PATH') });
  const abort = AbortSignal.abort();
  await expect(captureLaws(root, abort)).rejects.toThrow();
  expect(await checkProof(initial, abort)).toMatchObject({ status: 'unavailable', detail: 'Proof check cancelled.' });
});

// The regular suite has no compiler dependency. Opt in to run the toolchain and a negative control.
it.runIf(process.env.DEVPILOT_TEST_BEND === '1')('checks the example with the real kernel and detects a broken implementation', async () => {
  const { root, model } = await fixture();
  const initial = await captureLaws(root, signal);
  vi.stubEnv('BENDTT', path.join(root, 'ignored-override'));
  const pass = await checkProof(initial, signal);
  expect(pass).toMatchObject({ status: 'passed', snapshot: expect.stringMatching(/^[0-9a-f]{64}$/) });
  const original = await readFile(model, 'utf8');
  await writeFile(model, original.replace('      False{}', '      True{}'));
  const fail = await checkProof(initial, signal);
  expect(fail.status).toBe('failed');
  expect(fail.snapshot).not.toBe(pass.snapshot);
}, 110_000);

it.runIf(process.env.DEVPILOT_TEST_BEND === '1')('requires a proof for every imported law', async () => {
  const { root, proof } = await fixture();
  const initial = await captureLaws(root, signal);
  const example = await readFile(proof, 'utf8');
  for (const partial of [example.split('def Laws.no_duplicate')[0], example.split('def Laws.no_excess')[0]]) {
    await writeFile(proof, partial);
    // A snapshot identifier means the input reached the kernel and failed there.
    expect(await checkProof(initial, signal)).toMatchObject({ status: 'failed', snapshot: expect.any(String) });
  }
}, 110_000);

// A controllable native-process boundary for race tests. The real kernel is exercised above.
it.skipIf(process.platform === 'win32')('uses only trusted compiler paths and never accepts stale proof inputs', async () => {
  const { root, folder, model } = await fixture();
  const { mkdir, symlink } = await import('node:fs/promises');
  const bin = path.join(folder, 'tools');
  const alias = path.join(folder, 'linked');
  await mkdir(bin);
  await symlink(root, alias, 'dir');
  const initial = await captureLaws(root, signal);
  const marker = path.join(folder, 'checker-started');
  await writeFile(path.join(bin, 'bend'), `#!/usr/bin/env node
const fs = require("node:fs");
if (process.argv[2] === "version") console.log("bend 2.0.41");
else {
  fs.writeFileSync(${JSON.stringify(marker)}, process.env.PATH);
  setTimeout(() => console.log("ALL PROOFS CHECK"), 400);
}
`, { mode: 0o700 });
  vi.stubEnv('PATH', [alias, bin, path.dirname(process.execPath)].join(path.delimiter));
  const checking = checkProof(initial, signal);
  await vi.waitFor(async () => expect(await readFile(marker, 'utf8')).not.toContain(alias), { timeout: 7000 });
  await writeFile(model, 'changed');
  expect(await checking).toMatchObject({ status: 'failed', detail: expect.stringContaining('changed during verification') });
  await rm(marker);
  const ctrl = new AbortController();
  const cancelled = checkProof(initial, ctrl.signal);
  await vi.waitFor(() => readFile(marker, 'utf8'), { timeout: 7000 });
  ctrl.abort();
  expect(await cancelled).toMatchObject({ status: 'unavailable', detail: 'Proof check cancelled.' });
}, 20_000);
