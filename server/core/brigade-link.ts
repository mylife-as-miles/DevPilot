import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { constants, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { lstat, open, opendir, realpath, rename, unlink } from 'node:fs/promises'
import path from 'node:path'

/** Both apps speak this protocol. A private share provides confidentiality. The MAC authenticates records. */
export interface BrigadeRequest {
  id?: string
  task: string
  role?: string
  provider?: string
  model?: string
}
type State = 'running' | 'completed' | 'failed' | 'declined' | 'stopped'
export interface BrigadeTask extends BrigadeRequest {
  id: string
  from: string
  to: string
  createdAt: number
  receivedAt?: number
  updatedAt: number
  status: 'pending' | State
  result?: string
  stopRequested: boolean
}
type Pair = { directory: string; machine: string; peer: string; keyFile: string }
type Kind = 'request' | 'receipt' | 'claim' | 'progress' | 'result' | 'stop'
type Fields = Record<string, unknown>
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/
const RECORD = /^brigade-([a-f0-9-]{36})\.request\.json$/
const MAX_BYTES = 65536
const MAX_ITEMS = 200
// Two replicas can each fill the inbox before they synchronize. Keep the combined
// records readable for receipts and retries while refusing any new requests.
const MAX_SYNCED_ITEMS = MAX_ITEMS * 2

class LinkError extends Error {}
function check(condition: unknown, message = 'Invalid Brigade link record.'): asserts condition {
  if (!condition) throw new LinkError(message)
}
function object(input: unknown): asserts input is Fields {
  check(input && typeof input === 'object' && !Array.isArray(input))
}
function message(value: unknown, limit: number): asserts value is string {
  check(
    typeof value === 'string' && value.trim() && value.length <= limit,
    'Missing or oversized Brigade text.',
  )
  check(!/[\p{Cc}]/u.test(value.replace(/[\n\r\t]/g, '')), 'Invalid control characters.')
  check(
    !/(?:-----BEGIN [^-]*PRIVATE KEY-----|\bBearer\s+\S+|\b(?:password|api[_-]?key|access[_-]?token|secret)\s*[:=]\s*\S+|\b(?:gh[pousr]_|github_pat_|sk-)[\w-]{15,})/i.test(
      value,
    ),
    'Remove credentials before sending.',
  )
}
function validateRequest(input: unknown): asserts input is BrigadeRequest {
  object(input)
  check(
    Object.keys(input).every((key) => ['id', 'task', 'role', 'provider', 'model'].includes(key)),
  )
  check(input.id === undefined || (typeof input.id === 'string' && UUID.test(input.id)))
  message(input.task, 8000)
  check(!input.task.trimStart().startsWith('/'), 'Send a task in plain text instead of a command.')
  for (const key of ['role', 'provider', 'model']) {
    const label = input[key]
    if (label !== undefined) {
      message(label, 128)
      check(/^[\p{L}\p{N}][\p{L}\p{N} .+_:/@-]*$/u.test(label), 'Invalid model or role label.')
    }
  }
}
function code(error: unknown, name: string) {
  return (error as NodeJS.ErrnoException)?.code === name
}

/** Each receiver publishes exactly one exclusive claim before local work can start.
 * One receiver per name. A synchronised copy cannot arbitrate concurrent offline replicas. */
export class BrigadeLink {
  readonly machine: string
  readonly peer: string
  readonly #directory: string
  readonly #secret: string

  constructor({ directory, machine, peer, keyFile }: Pair) {
    check(
      NAME.test(machine) && NAME.test(peer) && machine.toLowerCase() !== peer.toLowerCase(),
      'Use two different machine names.',
    )
    this.machine = machine
    this.peer = peer
    try {
      check(path.isAbsolute(directory) && path.isAbsolute(keyFile))
      this.#directory = realpathSync(directory)
      check(
        lstatSync(directory).isDirectory() && this.#directory !== path.parse(this.#directory).root,
      )
      const file = lstatSync(keyFile)
      const rel = path.relative(this.#directory, realpathSync(keyFile))
      check(path.isAbsolute(rel) || rel.startsWith('..' + path.sep))
      check(file.isFile() && file.nlink === 1 && file.size <= 1024)
      this.#secret = readFileSync(keyFile, 'utf8').trim()
      check(this.#secret.length >= 32)
    } catch {
      throw new LinkError(
        'Use a private link folder and a separate local key file with at least 32 random characters.',
      )
    }
  }

  async #safe<T>(fn: () => Promise<T>): Promise<T> {
    try {
      check(
        (await realpath(this.#directory)) === this.#directory &&
          (await lstat(this.#directory)).isDirectory(),
      )
      return await fn()
    } catch (error) {
      if (error instanceof LinkError) throw error
      throw new LinkError('Brigade link unavailable. Check the private folder and permissions.')
    }
  }
  #file(id: string, kind: Kind) {
    check(typeof id === 'string' && UUID.test(id))
    return path.join(this.#directory, 'brigade-' + id + '.' + kind + '.json')
  }
  #mac(data: string) {
    return createHmac('sha256', this.#secret).update('brigade-v1\n').update(data).digest()
  }
  async #read(id: string, kind: Kind, parent?: string) {
    const file = this.#file(id, kind)
    try {
      const stat = await lstat(file)
      check(stat.isFile() && stat.nlink === 1 && stat.size <= MAX_BYTES)
      const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
      let bytes: Buffer
      try {
        const current = await handle.stat()
        check(
          current.isFile() &&
            current.ino === stat.ino &&
            current.dev === stat.dev &&
            current.size === stat.size,
        )
        bytes = Buffer.alloc(current.size)
        for (let offset = 0; offset < bytes.length;) {
          const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)
          check(bytesRead > 0)
          offset += bytesRead
        }
      } finally {
        await handle.close()
      }
      const raw = bytes.toString('utf8')
      const tag = raw.slice(0, 64)
      const data = raw.slice(65)
      check(
        raw[64] === '\n' &&
          /^[0-9a-f]{64}$/.test(tag) &&
          timingSafeEqual(this.#mac(data), Buffer.from(tag, 'hex')),
      )
      const record: unknown = JSON.parse(data)
      object(record)
      check(record.v === 1 && record.id === id && record.kind === kind && record.parent === parent)
      check(typeof record.at === 'number' && Number.isSafeInteger(record.at) && record.at > 0)
      check(
        (record.from === this.machine && record.to === this.peer) ||
          (record.from === this.peer && record.to === this.machine),
      )
      return { tag, from: record.from, to: record.to, at: record.at, body: record.body }
    } catch (error) {
      if (code(error, 'ENOENT')) return undefined
      throw new LinkError('Cannot authenticate or read Brigade record.')
    }
  }

  /** Only progress can be replaced. Exclusive creation arbitrates simultaneous approvals. */
  async #publish(id: string, kind: Kind, body: unknown, parent?: string) {
    const data = JSON.stringify({
      v: 1,
      id,
      kind,
      parent,
      from: this.machine,
      to: this.peer,
      at: Date.now(),
      body,
    })
    check(
      !data.includes(JSON.stringify(this.#secret).slice(1, -1)) &&
        Buffer.byteLength(data) + 65 <= MAX_BYTES,
      'Remove secrets or shorten the message.',
    )
    const file = this.#file(id, kind)
    const output = kind === 'progress' ? file + '.' + randomUUID() : file
    try {
      const handle = await open(output, 'wx', 0o600)
      try {
        await handle.writeFile(this.#mac(data).toString('hex') + '\n' + data)
        await handle.sync()
      } finally {
        await handle.close()
      }
      if (output !== file) await rename(output, file)
      return true
    } catch (error) {
      if (code(error, 'EEXIST')) return false
      if (output !== file) await unlink(output).catch(() => {})
      throw error
    }
  }

  async #load(id: string, acknowledge = false) {
    const request = await this.#read(id, 'request')
    check(request, 'Brigade request unavailable.')
    validateRequest(request.body)
    check(request.body.id === id)
    const { tag, from, to, at } = request
    const task: BrigadeTask = {
      ...request.body,
      id,
      from,
      to,
      createdAt: at,
      updatedAt: at,
      status: 'pending',
      stopRequested: false,
    }
    const read = async (kind: Kind) => {
      const record = await this.#read(id, kind, tag)
      if (record) {
        check(record.from === (kind === 'stop' ? from : to))
        task.updatedAt = Math.max(task.updatedAt, record.at)
      }
      return record
    }
    const [seen, stop, claim, result] = await Promise.all([
      read('receipt'),
      read('stop'),
      read('claim'),
      read('result'),
    ])
    let receipt = seen
    if (!receipt && acknowledge && to === this.machine) {
      await this.#publish(id, 'receipt', null, tag)
      receipt = await read('receipt')
    }
    if (receipt) task.receivedAt = receipt.at
    task.stopRequested = Boolean(stop)
    check(!result || claim, 'Awaiting synchronized Brigade claim.')
    if (claim) {
      object(claim.body)
      const status = claim.body.status
      check(status === 'running' || status === 'declined' || status === 'stopped')
      task.status = status
      const latest = result ?? (status === 'running' ? await read('progress') : undefined) ?? claim
      object(latest.body)
      if (result) {
        check(status === 'running')
        const end = latest.body.status
        check(end === 'completed' || end === 'failed' || end === 'stopped')
        task.status = end
      }
      if (latest.body.result !== undefined) {
        message(latest.body.result, 4000)
        task.result = latest.body.result
      }
    }
    return { tag, task }
  }

  async #requestIds() {
    const ids: string[] = []
    let scanned = 0
    for await (const file of await opendir(this.#directory)) {
      const id = RECORD.exec(file.name)?.[1]
      if (id && file.isFile()) ids.push(id)
      check(
        ++scanned <= MAX_SYNCED_ITEMS * 8 && ids.length <= MAX_SYNCED_ITEMS,
        'Archive older Brigade records to free inbox space.',
      )
    }
    return ids
  }

  send(input: BrigadeRequest): Promise<BrigadeTask> {
    return this.#safe(async () => {
      validateRequest(input)
      const { task, role, provider, model, id = randomUUID() } = input
      // Only a retry of an existing request can proceed at capacity.
      const ids = await this.#requestIds()
      check(
        ids.length < MAX_ITEMS || ids.includes(id),
        'Archive older Brigade records to free inbox space.',
      )
      const entry = { id, task, role, provider, model }
      await this.#publish(id, 'request', entry)
      const current = (await this.#load(id)).task
      check(
        current.from === this.machine &&
          current.task === task &&
          current.role === role &&
          current.provider === provider &&
          current.model === model,
        'This request ID is already in use.',
      )
      return current
    })
  }

  list(): Promise<BrigadeTask[]> {
    return this.#safe(async () => {
      const ids = await this.#requestIds()
      // Keep a bounded number of reads in flight, including on a slow network drive.
      const entries: BrigadeTask[] = []
      for (let index = 0; index < ids.length; index += 4) {
        const batch = await Promise.allSettled(
          ids.slice(index, index + 4).map((id) => this.#load(id, true)),
        )
        // Foreign, corrupt, or partially synchronised records grant no local authority.
        for (const record of batch)
          if (record.status === 'fulfilled') entries.push(record.value.task)
      }
      return entries.sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id))
    })
  }

  /** Call only after a human on this machine has approved this request and a local model. */
  claim(id: string, expectedTask?: string): Promise<BrigadeTask> {
    return this.#safe(async () => {
      const { tag, task } = await this.#load(id)
      check(
        expectedTask === undefined || task.task === expectedTask,
        'The request changed. Review it again.',
      )
      check(
        task.to === this.machine && task.status === 'pending' && !task.stopRequested,
        'Request is no longer available for approval.',
      )
      check(
        await this.#publish(id, 'claim', { status: 'running' }, tag),
        'Request was already claimed.',
      )
      const { task: current, tag: signed } = await this.#load(id)
      check(signed === tag && current.status === 'running', 'Request changed during approval.')
      if (current.stopRequested) {
        await this.#publish(id, 'result', { status: 'stopped' }, tag)
        throw new LinkError('A stop arrived during approval. Do not start work.')
      }
      return current
    })
  }

  /** A withdrawal is not proof that an already approved worker has stopped. */
  confirmCancellation(id: string): Promise<BrigadeTask> {
    return this.#safe(async () => {
      const { tag, task } = await this.#load(id)
      check(task.to === this.machine && task.stopRequested, 'No incoming withdrawal to confirm.')
      if (task.status === 'stopped') return task
      check(task.status === 'pending', 'Check local work before reporting a stop.')
      // The exclusive claim also arbitrates a concurrent approval on this machine.
      await this.#publish(id, 'claim', { status: 'stopped' }, tag)
      const current = await this.#load(id)
      check(
        current.tag === tag && current.task.status === 'stopped',
        'Request changed. Refresh the inbox.',
      )
      return current.task
    })
  }

  update(id: string, status: State, result?: string): Promise<BrigadeTask> {
    return this.#safe(async () => {
      const { tag, task } = await this.#load(id)
      check(task.to === this.machine, 'Only the recipient can report a result.')
      if (result !== undefined) message(result, 4000)
      if (task.status === status && status !== 'running' && task.result === result) return task
      const pending = task.status === 'pending'
      if (pending) check(status === 'declined' || status === 'stopped', 'Local approval required.')
      else
        check(
          task.status === 'running' &&
            ['running', 'completed', 'failed', 'stopped'].includes(status),
          'This task is closed.',
        )
      const kind = pending ? 'claim' : status === 'running' ? 'progress' : 'result'
      check(
        await this.#publish(id, kind, { status, result }, tag),
        'This task has changed. Refresh the inbox.',
      )
      return (await this.#load(id)).task
    })
  }

  stop(id: string): Promise<BrigadeTask> {
    return this.#safe(async () => {
      const { tag, task } = await this.#load(id)
      check(task.from === this.machine, 'Only the sender can request a stop.')
      if (task.status === 'running' || task.status === 'pending')
        await this.#publish(id, 'stop', null, tag)
      return (await this.#load(id)).task
    })
  }
}

export function brigadeLinkFromEnv(env = process.env): BrigadeLink | undefined {
  const {
    BRIGADE_LINK_DIR: directory,
    BRIGADE_MACHINE: machine,
    BRIGADE_PEER: peer,
    BRIGADE_KEY_FILE: keyFile,
  } = env
  if (!directory || !machine || !peer || !keyFile) return undefined
  try {
    return new BrigadeLink({ directory, machine, peer, keyFile })
  } catch {
    return undefined
  }
}
