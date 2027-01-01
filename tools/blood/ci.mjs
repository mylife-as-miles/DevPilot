// Linux x64 manual verification only. Use an ephemeral runner and exact release digests.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, createReadStream, createWriteStream, mkdirSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'

assert(process.platform === 'linux' && process.arch === 'x64')
const site = mkdtempSync(join(process.env.RUNNER_TEMP, 'verification-'))
async function fetchVerified(url, digest, name, strip) {
  const file = join(site, name + '.tar')
  const response = await fetch(url, {signal: AbortSignal.timeout(180000)})
  assert(response.ok && response.body, 'Could not download ' + name)
  await pipeline(response.body, createWriteStream(file))
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  assert.equal(hash.digest('hex'), digest, 'Untrusted ' + name + ' archive')
  const dir = join(site, name)
  mkdirSync(dir)
  execFileSync('tar', ['-xf', file, '-C', dir, '--strip-components=' + strip])
  return dir
}
const blood = await fetchVerified(
  'https://github.com/anomalyco/blood/releases/download/v0.0.30/blood-0.0.30-linux-x86_64.tar.gz',
  '634709a5df3dcea0b6922ad6d48c426cfe92987f1457c4a13e678ab4915cf1ab', 'blood', 0)
const bend = await fetchVerified(
  'https://github.com/bendlang/bend/releases/download/v2.0.41/bend-2.0.41-linux-x64.tar.gz',
  'dd76436bd4f9fca944ca3a9afe5c4bfeb1d0049ec82186f174da470ffb73e25b', 'bend', 1)
const lean = await fetchVerified(
  'https://github.com/leanprover/lean4/releases/download/v4.34.0/lean-4.34.0-linux.tar.zst',
  'caaa98356098c85dc0fcbbd28e1ec66f39eb6551829972b752ff20e1286b646b','lean',1)
appendFileSync(process.env.GITHUB_PATH, [blood,join(bend,'bin'),join(lean,'bin'),''].join('\n'))
appendFileSync(process.env.GITHUB_ENV, 'BEND_HOME='+bend+'\n')
