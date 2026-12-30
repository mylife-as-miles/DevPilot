// Developer check for the bundled policies. Per-project desktop checks live in server/verification.ts.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { acceptEvidence, canDispatch } from './index.ts'

const cwd = mkdtempSync(join(tmpdir(), 'bend-verification-'))
const env = { ...process.env, BEND_NO_TELEMETRY: '1' }
// Always use the kernel shipped with this Bend release.
delete env.BENDTT
function bend(...args) {
  return execFileSync('bend', args, {
    cwd,
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim()
}

async function compile(name) {
  const output = join(cwd, name + '.mjs')
  bend(name + '.bend', '-o', output)
  return (await import(pathToFileURL(output).href)).default
}

try {
  assert.equal(bend('version'), 'bend 2.0.41', 'Use Bend 2.0.41 with Lean 4.34.0')
  // Compile the definitions imported by the proof from one private snapshot.
  for (const file of ['Dispatch.bend', 'Evidence.bend', 'LAWS.bend', 'PROOF.bend']) {
    copyFileSync(new URL('./bend/' + file, import.meta.url), join(cwd, file))
  }
  assert.equal(bend('PROOF.bend', '--verdict'), 'ALL PROOFS CHECK')
  const dispatch = await compile('Dispatch')
  const evidence = await compile('Evidence')
  for (let mask = 0; mask < 16; mask++) {
    const bits = mask.toString(2).padStart(4, '0')
    const flags = [...bits].map((bit) => bit === '1')
    const [cancelled, prerequisitesMet, ownsSlot, approved] = flags
    const launch = dispatch.canDispatch(...flags)
    assert.equal(launch, bits === '0111', 'Unexpected Bend dispatch decision for ' + bits)
    assert.equal(
      canDispatch({ cancelled, prerequisitesMet, ownsSlot, approved }),
      launch,
      'Dispatch disagreement for ' + bits,
    )

    const [completed, rulesIntact, evidenceComplete, checksPassed] = flags
    const accept = evidence.acceptEvidence(...flags)
    assert.equal(accept, bits === '1111', 'Unexpected Bend evidence decision for ' + bits)
    assert.equal(
      acceptEvidence({ completed, rulesIntact, evidenceComplete, checksPassed }),
      accept,
      'Evidence disagreement for ' + bits,
    )
  }
  console.log('BendTT verified dispatch and evidence. TypeScript matched Bend on all 32 inputs.')
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
