import type { DatabaseSync } from 'node:sqlite'

// Shared, server-only scheduler. No provider, shell, filesystem or Git capabilities.
export type Trigger = 'backlog.ready' | 'change.saved' | 'checks.passed'
export type ScheduleOp =
  | { kind: 'configure'; enabled: boolean; limit: number }
  | { kind: 'import'; markdown: string }
  | { kind: 'cancel' | 'retry'; key: string }
export type Reservation = {
  ticket?: string | undefined
  paths: string[]
  state: 'busy' | 'landed' | 'discarded' | 'stopped'
}
type Job = {
  key: string
  name: string
  trigger: Trigger
  task: string
  criteria: string
  priority: number
  paths: string[]
  after: string[]
  triggered: boolean
  claimed?: boolean
  done?: boolean
  cancelled?: boolean
}
export type ScheduleItem = Pick<
  Job,
  'name' | 'key' | 'task' | 'criteria' | 'trigger' | 'paths' | 'after' | 'priority'
> & {
  state: 'ready' | 'waiting' | 'active' | 'blocked' | 'retry' | 'done' | 'cancelled'
  reason: string
}
export type ScheduleView = { enabled: boolean; limit: number; items: ScheduleItem[] }
type Backlog = { enabled: boolean; limit: number; jobs: Job[] }
type Gate = (facts: {
  cancelled: boolean
  prerequisitesMet: boolean
  ownsSlot: boolean
  approved: boolean
}) => boolean

const identifier = /^[a-zA-Z0-9_-]{1,80}$/
const names = ['backlog.ready', 'change.saved', 'checks.passed'] as const
const invalid = (message: string): never => {
  throw Error(message)
}
function list(text = '') {
  const values = text ? text.split(',').map((s) => s.trim()) : []
  if (values.length > 20 || new Set(values).size !== values.length || values.includes(''))
    invalid('Use up to 20 different comma-separated entries.')
  return values
}

/** A small, explicit front matter vocabulary. Never evaluate arbitrary YAML or prose. */
export function readSkill(markdown: string): Job {
  if (typeof markdown !== 'string' || markdown.length > 16000 || markdown.includes('\0'))
    invalid('Use a Markdown skill up to 16,000 characters.')
  const lines = markdown.trim().replaceAll('\r\n', '\n').split('\n')
  const end = lines.indexOf('---', 1)
  if (lines[0] !== '---' || end < 2)
    invalid('Enclose skill fields between two lines of three dashes.')
  const fields = new Map<string, string>()
  for (const line of lines.slice(1, end)) {
    if (!line.trim()) continue
    const [, key, value] = /^([a-z]+):[ \t]*(.*)$/.exec(line) ?? []
    if (
      !key ||
      !['name', 'description', 'schedule', 'priority', 'after', 'paths', 'criteria'].includes(
        key,
      ) ||
      fields.has(key)
    )
      throw Error('Use a single line for each supported skill field.')
    fields.set(key, value!.trim())
  }
  const name = fields.get('name') ?? ''
  const trigger = fields.get('schedule') as Trigger
  const priority = Number(fields.get('priority') ?? '0')
  const paths = list(fields.get('paths'))
  const after = list(fields.get('after'))
  const task = lines
    .slice(end + 1)
    .join('\n')
    .trim()
  const criteria = fields.get('criteria') || fields.get('description') || ''
  if (!identifier.test(name))
    invalid('Use a short skill name with letters, digits, hyphens or underscores.')
  if (!names.includes(trigger))
    invalid('Choose backlog.ready, change.saved or checks.passed as the schedule.')
  if (!Number.isSafeInteger(priority) || priority < 0 || priority > 100)
    invalid('Priority must be an integer from 0 to 100.')
  if (!task || task.startsWith('/') || task.length > 4000 || !criteria || criteria.length > 2000)
    invalid('Include acceptance criteria and a plain task of up to 4,000 characters.')
  if (after.some((id) => !identifier.test(id) || id === name))
    invalid('Use the names of other skills as prerequisites.')
  if (
    paths.some(
      (p) =>
        p.length > 512 ||
        p
          .split('/')
          .some(
            (x) => !/^[-a-zA-Z0-9_.]+$/.test(x) || x.endsWith('.') || x.toLowerCase() === '.git',
          ),
    )
  )
    invalid('Use repository-relative paths without wildcards or traversal.')
  return {
    key: crypto.randomUUID(),
    name,
    trigger,
    priority,
    after,
    paths,
    task,
    criteria,
    triggered: trigger === 'backlog.ready',
  }
}

function conflict(a: string[], b: string[]) {
  return (
    !a.length ||
    !b.length ||
    a.some((x) =>
      b.some((y) => {
        const left = x.toLowerCase() + '/',
          right = y.toLowerCase() + '/'
        return left.startsWith(right) || right.startsWith(left)
      }),
    )
  )
}

function apply(queue: Backlog, op: ScheduleOp, workers: Reservation[], maximum: number) {
  if (op.kind === 'configure') {
    if (
      typeof op.enabled !== 'boolean' ||
      !Number.isInteger(op.limit) ||
      op.limit < 1 ||
      op.limit > maximum
    )
      invalid('Choose a supported worker limit.')
    if (queue.enabled && !op.enabled) {
      for (const job of queue.jobs)
        if (!job.claimed && !job.cancelled) job.key = crypto.randomUUID()
    }
    queue.enabled = op.enabled
    queue.limit = op.limit
    return
  }
  if (!queue.enabled) invalid('Enable supervised scheduling first.')
  if (op.kind === 'import') {
    const job = readSkill(op.markdown)
    if (queue.jobs.length >= 250) invalid('This project already has 250 entries.')
    if (queue.jobs.some((j) => j.name.toLowerCase() === job.name.toLowerCase()))
      invalid('Use a unique skill name.')
    // Requiring an older entry makes dependency cycles impossible.
    if (job.after.some((name) => !queue.jobs.some((j) => j.name === name && !j.cancelled)))
      invalid('Add each prerequisite first. Use its exact name.')
    queue.jobs.push(job)
    return
  }
  const job = queue.jobs.find((j) => j.key === op.key)
  if (!job || job.done || job.cancelled) throw Error('Refresh the backlog before continuing.')
  const worker = workers.find((w) => w.ticket === job.key)
  if (op.kind === 'retry' && job.claimed && worker?.state === 'discarded') {
    // A fresh approval token invalidates launch forms left open in other windows.
    job.key = crypto.randomUUID()
    job.claimed = false
  } else if (
    op.kind === 'cancel' &&
    (!job.claimed || worker?.state === 'discarded' || worker?.state === 'stopped')
  ) {
    job.cancelled = true
  } else invalid('This assignment is no longer available. Inspect the worker first.')
}

export class ScheduleQueue {
  constructor(
    private db: DatabaseSync,
    private gate: Gate,
    private maximum: number,
  ) {
    db.exec(
      'CREATE TABLE IF NOT EXISTS autonomous_backlogs (project TEXT PRIMARY KEY, body TEXT NOT NULL)',
    )
  }

  private load(project: string): Backlog {
    const row = this.db.prepare('SELECT body FROM autonomous_backlogs WHERE project=?').get(project)
    return row
      ? (JSON.parse(String(row['body'])) as Backlog)
      : { enabled: false, limit: Math.min(2, this.maximum), jobs: [] }
  }
  private update<T>(project: string, change: (q: Backlog) => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const q = this.load(project)
      const before = JSON.stringify(q)
      const out = change(q)
      const after = JSON.stringify(q)
      if (before !== after)
        this.db
          .prepare('INSERT OR REPLACE INTO autonomous_backlogs(project,body) VALUES(?,?)')
          .run(project, after)
      this.db.exec('COMMIT')
      return out
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  waitingFor(project: string, event: Trigger) {
    const q = this.load(project)
    return (
      q.enabled &&
      q.jobs.some((j) => !j.claimed && !j.cancelled && !j.triggered && j.trigger === event)
    )
  }

  // Only the native host emits events. Signals survive the board being closed.
  signal(project: string, event: Exclude<Trigger, 'backlog.ready'>, landedTicket?: string) {
    this.update(project, (q) => {
      for (const job of q.jobs) {
        if (event === 'change.saved' && job.claimed && job.key === landedTicket && !job.cancelled)
          job.done = true
        if (q.enabled && !job.claimed && job.trigger === event) job.triggered = true
      }
    })
  }

  private plan(q: Backlog, workers: Reservation[]): ScheduleView {
    const items: ScheduleItem[] = []
    const busy: string[][] = []
    const jobs = [...q.jobs].sort(
      (a, b) => b.priority - a.priority || a.name.localeCompare(b.name, 'en'),
    )
    for (const worker of workers) {
      const job = jobs.find((j) => j.claimed && j.key === worker.ticket)
      if (worker.state === 'busy') busy.push(job?.paths ?? worker.paths)
      if (job && !job.cancelled && worker.state === 'landed') job.done = true
    }
    for (const j of jobs) {
      if (j.claimed && !j.done && !j.cancelled && !workers.some((w) => w.ticket === j.key))
        busy.push(j.paths)
    }
    const complete = new Set(jobs.filter((j) => j.done).map((j) => j.name))
    for (const job of jobs) {
      const { name, key, task, criteria, trigger, after, priority, paths } = job
      const show = (state: ScheduleItem['state'], reason: string) =>
        items.push({ name, key, task, criteria, trigger, after, priority, paths, state, reason })
      if (job.done) show('done', 'Landed')
      else if (job.cancelled) show('cancelled', 'Cancelled')
      else if (job.claimed) {
        const w = workers.find((r) => r.ticket === key)
        if (!w) show('blocked', 'Launch unconfirmed. Inspect the project before continuing.')
        else if (w.state === 'discarded') show('retry', 'Discarded. A retry needs fresh approval.')
        else if (w.state === 'stopped') show('blocked', 'Worker stopped. Inspect the assignment.')
        else show('active', 'Assigned. Waiting for landing.')
      } else if (!q.enabled) show('waiting', 'Scheduling paused')
      else if (!job.triggered) show('waiting', 'Waiting for ' + trigger)
      else if (after.some((id) => !complete.has(id)))
        show('waiting', 'Requires landing of ' + after.filter((id) => !complete.has(id)).join(', '))
      else if (busy.length >= q.limit) show('waiting', 'Worker limit reached')
      else if (busy.some((scope) => conflict(paths, scope)))
        show('waiting', 'Overlapping file scope')
      else {
        busy.push(paths)
        show('ready', 'Ready for approval')
      }
    }
    return { enabled: q.enabled, limit: q.limit, items }
  }

  board(project: string, workers: Reservation[], op?: ScheduleOp): ScheduleView {
    const view = (q: Backlog) => {
      if (op) apply(q, op, workers, this.maximum)
      return this.plan(q, workers)
    }
    if (!op && !workers.some((w) => w.ticket && w.state === 'landed'))
      return view(this.load(project))
    return this.update(project, view)
  }

  /** Only the host can prove that it failed before creating or dispatching a worker. */
  failedBeforeOpen(project: string, key: string) {
    this.update(project, (q) => {
      const job = q.jobs.find((j) => j.key === key)
      if (job?.claimed && !job.done && !job.cancelled) {
        job.claimed = false
        job.key = crypto.randomUUID()
      }
    })
  }

  /** Recompute under the same write lock as the claim. Only call on a local approval. */
  claim(
    project: string,
    workers: Reservation[],
    key: string,
    matches: (item: ScheduleItem) => boolean,
  ) {
    return this.update(project, (q) => {
      const item = this.plan(q, workers).items.find((j) => j.key === key)
      const job = q.jobs.find((j) => j.key === key)
      if (
        !job ||
        !item ||
        !this.gate({
          cancelled: !q.enabled || !!job.cancelled,
          prerequisitesMet: item.state === 'ready',
          ownsSlot: !job.claimed,
          approved: matches(item),
        })
      )
        throw Error('The scheduled assignment changed. Refresh the backlog and review it again.')
      job.claimed = true
      return item
    })
  }
}
