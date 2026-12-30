import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect, onTestFinished } from 'vitest'
import { canDispatch } from '../shared/verification'
import { ScheduleQueue, readSkill, type Reservation } from '../shared/scheduler'

function open(file = ':memory:') {
  const db = new DatabaseSync(file)
  onTestFinished(() => db.close())
  return new ScheduleQueue(db, canDispatch, 2)
}
function add(name: string, fields = '', event = 'backlog.ready') {
  return {
    kind: 'import' as const,
    markdown: [
      '---',
      'name: ' + name,
      'schedule: ' + event,
      'criteria: Reviewed',
      fields,
      '---',
      'Run the checks',
    ].join('\n'),
  }
}
const project = 'project'
const on = { kind: 'configure', enabled: true, limit: 2 } as const
const off = { ...on, enabled: false }
const yes = () => true
const states = (q: ScheduleQueue, workers: Reservation[] = []) =>
  q.board(project, workers).items.map((j) => [j.name, j.state])

it('starts disabled, isolates projects and invalidates pending approvals when paused', () => {
  const q = open()
  expect(q.board(project, [])).toEqual({ enabled: false, limit: 2, items: [] })
  expect(() => q.board(project, [], add('one'))).toThrow()
  q.board(project, [], on)
  const { key } = q.board(project, [], add('one')).items[0]!
  expect(q.board('other', []).items).toEqual([])
  q.board(project, [], off)
  expect(() => q.claim(project, [], key, yes)).toThrow()
  q.board(project, [], on)
  expect(() => q.claim(project, [], key, yes)).toThrow()
})
it('orders by priority, catches directory and case conflicts, and accounts for native slots', () => {
  const q = open()
  q.board(project, [], on)
  q.board(project, [], add('low', 'paths: src/parser'))
  q.board(project, [], add('high', 'priority: 98\npaths: SRC'))
  q.board(project, [], add('docs', 'paths: docs\npriority: 12'))
  expect(states(q)).toEqual([
    ['high', 'ready'],
    ['docs', 'ready'],
    ['low', 'waiting'],
  ])
  const busy: Reservation = { paths: ['src/parser/a'], state: 'busy' }
  expect(states(q, [busy])).toEqual([
    ['high', 'waiting'],
    ['docs', 'ready'],
    ['low', 'waiting'],
  ])
  expect(states(q, [{ paths: [], state: 'busy' }]).every(([, state]) => state === 'waiting')).toBe(
    true,
  )
  q.board(project, [], { ...on, limit: 1 })
  expect(states(q).filter(([, s]) => s === 'ready')).toHaveLength(1)
})
it('only arms future matching skills and waits for actual landing across a restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'schedule-'))
  const file = join(dir, 'queue.db')
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const first = open(file)
  first.board(project, [], on)
  const { key } = first.board(project, [], add('a', 'paths: a')).items[0]!
  first.board(project, [], add('b', 'after: a\npaths: b', 'checks.passed'))
  first.board(project, [], add('c', 'paths: c', 'change.saved'))
  first.signal(project, 'checks.passed')
  expect(states(first)).toEqual([
    ['a', 'ready'],
    ['b', 'waiting'],
    ['c', 'waiting'],
  ])
  first.claim(project, [], key, yes)
  const second = open(file)
  expect(() => second.claim(project, [], key, yes)).toThrow()
  expect(states(second)[0]).toEqual(['a', 'blocked'])
  expect(states(second, [{ state: 'busy', ticket: key, paths: [] }])[1]).toEqual(['b', 'waiting'])
  second.signal(project, 'change.saved', key)
  expect(states(first)).toEqual([
    ['a', 'done'],
    ['b', 'ready'],
    ['c', 'ready'],
  ])
  second.board(project, [], add('d', '', 'checks.passed'))
  expect(second.board(project, []).items.at(-1)?.reason).toContain('checks.passed')
})
it('recomputes eligibility before claiming and rolls back a bad approval', () => {
  const q = open()
  q.board(project, [], on)
  const { key } = q.board(project, [], add('one')).items[0]!
  expect(() => q.claim(project, [], key, () => false)).toThrow()
  expect(() => q.claim(project, [{ state: 'busy', paths: [] }], key, yes)).toThrow()
  expect(states(q)).toEqual([['one', 'ready']])
  q.claim(project, [], key, yes)
  q.failedBeforeOpen(project, key)
  expect(() => q.claim(project, [], key, yes)).toThrow()
  expect(states(q)).toEqual([['one', 'ready']])
})
it('never treats a failed or discarded worker as success, and requires reapproval', () => {
  const q = open()
  q.board(project, [], on)
  const { key } = q.board(project, [], add('one')).items[0]!
  q.board(project, [], add('two', 'after: one'))
  q.claim(project, [], key, yes)
  const worker: Reservation = { state: 'stopped', ticket: key, paths: [] }
  expect(states(q, [worker])).toEqual([
    ['one', 'blocked'],
    ['two', 'waiting'],
  ])
  const retry = { kind: 'retry', key } as const
  expect(() => q.board(project, [worker], retry)).toThrow()
  worker.state = 'discarded'
  const fresh = q.board(project, [worker], retry).items[0]!
  expect(fresh.key).not.toBe(key)
  expect(() => q.claim(project, [], key, yes)).toThrow()
  q.board(project, [], { kind: 'cancel', key: fresh.key })
  expect(states(q)).toEqual([
    ['one', 'cancelled'],
    ['two', 'waiting'],
  ])
})
it('rejects unknown dependencies, duplicates and invalid settings without changing the queue', () => {
  const q = open()
  q.board(project, [], on)
  q.board(project, [], add('one'))
  expect(() => q.board(project, [], add('two', 'after: three'))).toThrow()
  expect(() => q.board(project, [], add('ONE'))).toThrow()
  expect(() => q.board(project, [], { ...on, limit: 3 })).toThrow()
  expect(states(q)).toEqual([['one', 'ready']])
})
it.each([
  'paths: ../src',
  'paths: .GIT/config',
  'paths: /tmp',
  'paths: dir\\file',
  'after: one',
  'schedule: change.saved',
  'priority: 101',
  'command: echo no',
])('rejects unsafe or malformed fields (%s)', (fields) => {
  expect(() => readSkill(add('one', fields).markdown)).toThrow()
})
it('does not evaluate prose or slash commands', () => {
  expect(() => readSkill(add('one', '', 'when appropriate').markdown)).toThrow()
  expect(() => readSkill(add('one').markdown.replace('Run the checks', '/run'))).toThrow()
})
