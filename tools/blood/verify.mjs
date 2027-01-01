import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const pin = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))
const name = 'brigade-blood-core-' + pin.devDependencies['@brigade/blood-core'] + '.tgz'
const work = mkdtempSync(join(tmpdir(), 'blood-adapter-'))
try {
  // Archive bytes are authenticated before extraction. Never execute dependency install scripts.
  const path = process.env.BLOOD_CORE_TGZ || join(import.meta.dirname, name)
  let bytes
  try {
    bytes = readFileSync(path)
  } catch {
    throw Error('Supply the pinned private ' + name + ' via BLOOD_CORE_TGZ. See the README.')
  }
  const digest = createHash('sha256').update(bytes).digest('hex')
  assert.equal(digest, pin.sha256, 'Unexpected verification package')
  const copy = join(work, name)
  writeFileSync(copy, bytes)
  execFileSync('tar', ['-xzf', copy, '-C', work])
  // Node type stripping is intentionally disabled under node_modules.
  const { verify } = await import(pathToFileURL(join(work, 'package', 'driver', 'index.ts')).href)
  await verify(pin.app, digest)
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 3 })
}
