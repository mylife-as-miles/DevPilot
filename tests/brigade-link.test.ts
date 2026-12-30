import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BrigadeLink, brigadeLinkFromEnv } from '../server/core/brigade-link'
import { readDesktopLink, registerRemoteBrigade } from '../server/core/remote-brigade'
import type { App } from "../server/app"
import type { RemoteBrigadeMethods } from "../shared/remote-brigade"
import type { SessionMeta } from "../shared/protocol"
import type { BrigadeUnit } from "../shared/brigade"

const folders: string[] = []
afterEach(async () => {
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })))
})

async function pair() {
  const base = await mkdtemp(path.join(tmpdir(), 'brigade-test-'))
  folders.push(base)
  const directory = path.join(base, 'link')
  await mkdir(directory)
  const keyFile = path.join(base, 'local-key')
  const secret = randomBytes(32).toString('hex')
  await writeFile(keyFile, secret, { mode: 0o600 })
  const config = { machine: 'Dell', peer: 'MacBook', directory, keyFile }
  const sender = new BrigadeLink(config)
  const receiver = () => new BrigadeLink({ ...config, machine: config.peer, peer: config.machine })
  return { base, config, secret, sender, receiver }
}
const unit = {
  role: 'Reviewer',
  task: 'Review the updated test',
  provider: 'codex',
  model: 'example-model',
}

describe('Brigade link', { timeout: 20_000 }, () => {
  it('supports receipts, exclusive approval, restart recovery and one terminal result', async () => {
    const { sender, receiver, config, secret } = await pair()
    const id = randomUUID()
    const request = await sender.send({ ...unit, id })
    expect(request.status).toBe('pending')
    expect(await sender.send({ ...unit, id })).toEqual(request)
    await expect(sender.send({ ...unit, id, task: 'Replacement' })).rejects.toThrow()
    expect(await receiver().list()).toMatchObject([{ ...unit, id, status: 'pending' }])
    expect((await sender.list())[0]?.receivedAt).toEqual(expect.any(Number))
    await expect(sender.claim(id)).rejects.toThrow()
    await expect(receiver().claim(id, 'An unapproved task')).rejects.toThrow()
    await expect(receiver().update(id, 'running')).rejects.toThrow()
    const attempts = await Promise.allSettled([receiver().claim(id), receiver().claim(id)])
    expect(attempts.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    await expect(receiver().claim(id)).rejects.toThrow()
    await expect(sender.update(id, 'completed')).rejects.toThrow()
    await receiver().update(id, 'running', 'Checking')
    await receiver().update(id, 'running', 'Reviewing')
    expect(await sender.list()).toMatchObject([{ id, status: 'running', result: 'Reviewing' }])
    const done = await receiver().update(id, 'completed', 'Checked independently')
    expect(await receiver().update(id, 'completed', 'Checked independently')).toEqual(done)
    await expect(receiver().update(id, 'failed')).rejects.toThrow()
    expect(await new BrigadeLink(config).list()).toEqual([done])
    for (const name of await readdir(config.directory))
      expect(await readFile(path.join(config.directory, name), 'utf8')).not.toContain(secret)
  })

  it('distinguishes requests to stop from actual stops and handles refusal without any launch', async () => {
    const { sender, receiver } = await pair()
    const first = await sender.send(unit)
    await sender.stop(first.id)
    await expect(receiver().claim(first.id)).rejects.toThrow()
    await receiver().update(first.id, 'stopped')
    const second = await sender.send(unit)
    await receiver().claim(second.id)
    await expect(receiver().stop(second.id)).rejects.toThrow()
    expect(await sender.stop(second.id)).toMatchObject({ stopRequested: true, status: 'running' })
    expect(await sender.stop(second.id)).toMatchObject({ stopRequested: true, status: 'running' })
    await receiver().update(second.id, 'stopped')
    const third = await receiver().send(unit)
    await sender.update(third.id, 'declined')
    await expect(sender.claim(third.id)).rejects.toThrow()
    expect((await receiver().list()).map((task) => task.status).sort()).toEqual([
      'declined',
      'stopped',
      'stopped',
    ])
  })

  it('confirms only a withdrawn and still unclaimed brief, even after reconnect', async () => {
    const { sender, receiver } = await pair()
    const { id } = await sender.send(unit)
    await expect(receiver().confirmCancellation(id)).rejects.toThrow()
    await sender.stop(id)
    await expect(sender.confirmCancellation(id)).rejects.toThrow()
    const stopped = await receiver().confirmCancellation(id)
    expect(stopped.status).toBe('stopped')
    expect(await receiver().confirmCancellation(id)).toEqual(stopped)
    await expect(receiver().claim(id)).rejects.toThrow()
    const other = await sender.send(unit)
    await receiver().claim(other.id)
    await sender.stop(other.id)
    await expect(receiver().confirmCancellation(other.id)).rejects.toThrow()
    expect(await sender.list()).toContainEqual(expect.objectContaining({ id: other.id, status: 'running' }))
  })

  it('allows a retry at capacity without making the inbox unreadable', async () => {
    const { sender, config } = await pair()
    const request = { ...unit, id: randomUUID() }
    await sender.send(request)
    // Include records that have not finished synchronizing.
    for (let i = 1; i < 200; i++) {
      await writeFile(path.join(config.directory, 'brigade-' + randomUUID() + '.request.json'), '')
    }
    expect(await sender.send(request)).toMatchObject(request)
    await expect(sender.send(unit)).rejects.toThrow(/archive/i)
    expect(await sender.list()).toMatchObject([request])
    // Both sides can publish the last request before the private share synchronizes.
    await writeFile(path.join(config.directory, 'brigade-' + randomUUID() + '.request.json'), '')
    expect(await sender.list()).toMatchObject([request])
    expect(await sender.send(request)).toMatchObject(request)
    await expect(sender.send(unit)).rejects.toThrow(/archive/i)
  })

  it('ignores foreign peers and altered, oversized, renamed or unsigned records', async () => {
    const { sender, receiver, config, base } = await pair()
    const { id } = await sender.send(unit)
    const file = path.join(config.directory, 'brigade-' + id + '.request.json')
    const wire = await readFile(file, 'utf8')
    const otherKey = path.join(base, 'other-key')
    await writeFile(otherKey, randomBytes(32).toString('hex'))
    expect(await new BrigadeLink({ ...config, keyFile: otherKey }).list()).toEqual([])
    expect(await new BrigadeLink({ ...config, peer: 'PC' }).list()).toEqual([])
    await writeFile(path.join(config.directory, 'brigade-' + randomUUID() + '.request.json'), wire)
    for (const invalid of [
      wire.replace(unit.task, 'Run something else'),
      '{}',
      'x'.repeat(70000),
    ]) {
      await writeFile(file, invalid)
      expect(await receiver().list()).toEqual([])
      await expect(receiver().claim(id)).rejects.toThrow()
    }
  })

  it('keeps the pair and key file out of child environments, including incomplete configurations', async () => {
    const { config } = await pair()
    const env = {
      BRIGADE_LINK_DIR: config.directory,
      BRIGADE_KEY_FILE: config.keyFile,
      BRIGADE_MACHINE: config.machine,
      BRIGADE_PEER: config.peer,
      PATH: '/unchanged',
    }
    expect(readDesktopLink(env)?.peer).toBe(config.peer)
    expect(env).toEqual({ PATH: '/unchanged' })
    const incomplete = { BRIGADE_KEY_FILE: config.keyFile }
    expect(readDesktopLink(incomplete)).toBeUndefined()
    expect(incomplete).toEqual({})
  })

  it('enables only an explicitly configured private pair and rejects unsafe inputs', async () => {
    const { sender, config, secret } = await pair()
    expect(brigadeLinkFromEnv({})).toBeUndefined()
    expect(
      brigadeLinkFromEnv({
        BRIGADE_MACHINE: config.machine,
        BRIGADE_PEER: config.peer,
        BRIGADE_LINK_DIR: config.directory,
        BRIGADE_KEY_FILE: config.keyFile,
      })?.peer,
    ).toBe(config.peer)
    const inside = path.join(config.directory, 'do-not-share')
    await writeFile(inside, randomBytes(32).toString('hex'))
    for (const invalid of [
      { directory: '.' },
      { keyFile: inside },
      { machine: '../PC' },
      { peer: config.machine },
    ])
      expect(() => new BrigadeLink({ ...config, ...invalid })).toThrow()
    await rm(inside)
    for (const invalid of [
      { task: ' ' },
      { task: secret },
      { task: 'a'.repeat(8001) },
      { task: 'Bearer ' + randomUUID() },
      { id: '../PC' },
      { command: 'go' },
      { cwd: config.directory },
      { role: 'a\nb' },
    ])
      await expect(sender.send({ ...unit, ...invalid })).rejects.toThrow()
    await expect(sender.stop('../PC')).rejects.toThrow()
    expect(await readdir(config.directory)).toEqual([])
  })

  it.skipIf(process.platform === 'win32')('never follows inbox symlinks', async () => {
    const { sender, receiver, config, base } = await pair()
    const { id } = await sender.send(unit)
    const outside = path.join(base, 'outside')
    await writeFile(outside, 'unchanged')
    await symlink(outside, path.join(config.directory, 'brigade-' + id + '.claim.json'))
    await expect(receiver().claim(id)).rejects.toThrow()
    expect(await readFile(outside, 'utf8')).toBe('unchanged')
  })
})

it('requires explicit local approval, binds a worker once, and shares only a manually authored report', async () => {
  const { sender, receiver } = await pair()
  const request = await sender.send(unit)
  type Route = RemoteBrigadeMethods['brigade.link']
  let invoke!: (input: Route['params']) => Promise<Route['result']>
  const started: BrigadeUnit[] = []
  let worker: SessionMeta | undefined
  const queue: string[] = []
  const saved: string[] = []
  const coordinator = { meta: { id: 'project', cwd: 'local-only' }, stopRequested: true }
  const app = {
    register(name: string, handler: typeof invoke) {
      expect(name).toBe('brigade.link')
      invoke = handler
    },
    runtime(id: string) { return id === coordinator.meta.id ? coordinator : { meta: { id, cwd: 'local-only' }, queue } },
    stopsOf() { return 1 },
    brigadeWorker() { return worker },
    canManageBrigadeWorker(parent: SessionMeta, current: SessionMeta) { return current.brigade?.coordinatorId === parent.id },
    async hydrateBrigadeWorker() {
      queue.push(...saved.splice(0))
      return worker
    },
    async startBrigade(coordinatorId: string, unit: BrigadeUnit) {
      started.push(unit)
      worker = { id: 'worker-local-only', status: 'running', brigade: { coordinatorId, remoteId: unit.remoteId } } as SessionMeta
      return { sessionId: worker.id }
    },
  } as unknown as App
  registerRemoteBrigade(app, receiver())
  const coordinatorId = 'project'
  const action = { action: 'approve' as const, id: request.id, task: request.task, coordinatorId, provider: 'demo' as const, model: 'local-model' }
  await invoke({ action: 'list', coordinatorId })
  await expect(invoke({ ...action, approved: false as never })).rejects.toThrow(/approve/)
  expect(started).toHaveLength(0)
  await invoke({ ...action, approved: true })
  registerRemoteBrigade(app, receiver())
  await expect(invoke({ ...action, approved: true })).rejects.toThrow()
  expect(started).toMatchObject([{ provider: 'demo', model: 'local-model', task: unit.task, remoteId: request.id, paths: [], autoReview: false }])
  const report = { action: 'report' as const, id: request.id, coordinatorId, status: 'completed' as const, result: 'Peer checks passed' }
  await expect(invoke(report)).rejects.toThrow(/stop/)
  worker!.status = 'idle'
  saved.push('correction')
  worker!.queuePaused = 'restart'
  const cold = await invoke({ action: 'list', coordinatorId })
  expect(cold?.tasks[0]?.worker).toMatchObject({ busy: false, queued: true })
  expect(queue).toEqual([])
  await expect(invoke(report)).rejects.toThrow(/queued/)
  expect(queue).toEqual(['correction'])
  delete worker!.queuePaused
  const loaded = await invoke({ action: 'list', coordinatorId })
  expect(loaded?.tasks[0]?.worker).toMatchObject({ busy: false, queued: true })
  await expect(invoke(report)).rejects.toThrow(/queued/)
  queue.pop()
  for (const key of ['background', 'commands', 'serving', 'checking'] as const) {
    worker![key] = 1
    await expect(invoke(report)).rejects.toThrow(/stop/)
    worker![key] = 0
  }
  await expect(invoke({ ...report, coordinatorId: 'other' })).rejects.toThrow()
  const view = await invoke(report)
  expect(view?.tasks[0]?.worker?.id).toBe('worker-local-only')
  const reply = await sender.list()
  expect(reply).toMatchObject([{ id: request.id, status: 'completed', result: report.result }])
  expect(JSON.stringify(reply)).not.toContain('local-only')
})

it.each(['repeated stop', 'project move', 'replaced chat', 'new worker', 'lost claim'] as const)(
  'revalidates a local approval after a %s during the claim', async change => {
    const { sender, receiver } = await pair()
    const { id, task } = await sender.send(unit)
    const link = receiver()
    type Route = RemoteBrigadeMethods['brigade.link']
    let invoke!: (input: Route['params']) => Promise<Route['result']>
    const coordinatorId = 'project'
    let coordinator = { meta: { id: coordinatorId, cwd: 'local-only' }, stopRequested: true }
    let stops = 1
    let worker: SessionMeta | undefined
    const startBrigade = vi.fn()
    const app = {
      register(_name: string, handler: typeof invoke) { invoke = handler },
      runtime() { return coordinator },
      stopsOf() { return stops },
      brigadeWorker() { return worker },
      startBrigade,
    } as unknown as App
    registerRemoteBrigade(app, link)
    const claim = link.claim.bind(link)
    vi.spyOn(link, 'claim').mockImplementationOnce(async (...args) => {
      if (change === 'lost claim') await receiver().claim(id)
      const approved = await claim(...args)
      if (change === 'repeated stop') stops++
      if (change === 'project move') coordinator.meta.cwd = 'other-local-only'
      if (change === 'replaced chat') coordinator = { ...coordinator }
      if (change === 'new worker') worker = { id: 'existing-worker' } as SessionMeta
      return approved
    })
    const approval = invoke({ action: 'approve', id, task, coordinatorId, provider: 'demo', model: 'local', approved: true })
    await expect(approval).rejects.toThrow()
    expect(startBrigade).not.toHaveBeenCalled()
    const [shared] = await sender.list()
    expect(shared.status).toBe(change === 'new worker' || change === 'lost claim' ? 'running' : 'failed')
    expect(shared.result).toBeUndefined()
    expect(JSON.stringify(shared)).not.toContain('local-only')
  },
)

it('does not close a linked task between claiming it and opening the local worker', async () => {
  const { sender, receiver } = await pair()
  const { id, task } = await sender.send(unit)
  type Route = RemoteBrigadeMethods['brigade.link']
  let invoke!: (input: Route['params']) => Promise<Route['result']>
  let enter!: () => void, release!: () => void
  const entered = new Promise<void>(resolve => { enter = resolve })
  const wait = new Promise<void>(resolve => { release = resolve })
  const coordinator = { meta: { cwd: 'local' }, queue: [] }
  const app = {
    register(_name: string, handler: typeof invoke) { invoke = handler },
    runtime() { return coordinator },
    stopsOf() { return 0 },
    brigadeWorker() { return undefined },
    async startBrigade() {
      enter()
      await wait
      throw Error('Local worktree unavailable')
    },
  } as unknown as App
  registerRemoteBrigade(app, receiver())
  const coordinatorId = 'local'
  const approval = invoke({ action: 'approve', id, task, coordinatorId, provider: 'demo', model: 'local', approved: true })
  await entered
  try {
    await expect(invoke({ action: 'report', id, coordinatorId, status: 'stopped', result: '' })).rejects.toThrow(/starting/)
    expect((await invoke({ action: 'list', coordinatorId }))?.tasks[0]).toMatchObject({ status: 'running', starting: true })
    expect((await sender.list())[0]).not.toHaveProperty('starting')
  } finally {
    release()
    await expect(approval).rejects.toThrow('Local worktree unavailable')
  }
  expect((await sender.list())[0]?.status).toBe('failed')
})
