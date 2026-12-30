// Optional developer check. Neither desktop process imports Bend or starts its compiler.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { canDispatch } from './index.ts'

const cwd = mkdtempSync(join(tmpdir(), 'bend-dispatch-'))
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

try {
  assert.equal(bend('version'), 'bend 2.0.41', 'Use Bend 2.0.41 with Lean 4.34.0')
  // Compile exactly the definition imported by the proof, from one private snapshot.
  for (const file of ['Dispatch.bend', 'LAWS.bend', 'PROOF.bend']) {
    copyFileSync(new URL('./bend/' + file, import.meta.url), join(cwd, file))
  }
  assert.equal(bend('PROOF.bend', '--verdict'), 'ALL PROOFS CHECK')
  const output = join(cwd, 'dispatch.mjs')
  bend('Dispatch.bend', '-o', output)
  const { default: policy } = await import(pathToFileURL(output).href)
  for (let mask = 0; mask < 16; mask++) {
    const bits = mask.toString(2).padStart(4, '0')
    const [cancelled, prerequisitesMet, ownsSlot, approved] = [...bits].map((bit) => bit === '1')
    const expected = policy.canDispatch(cancelled, prerequisitesMet, ownsSlot, approved)
    assert.equal(expected, bits === '0111', 'Unexpected Bend decision for ' + bits)
    assert.equal(
      canDispatch({ cancelled, prerequisitesMet, ownsSlot, approved }),
      expected,
      'TypeScript and Bend disagree for ' + bits,
    )
  }
  console.log('BendTT verified the dispatch laws. TypeScript matched Bend on all 16 inputs.')
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
