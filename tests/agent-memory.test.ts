import { expect, it, onTestFinished } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { AgentMemory } from '../shared/agent-memory'
function open() {
  const folder = mkdtempSync(join(tmpdir(), 'lesson-'))
  const file = join(folder, 'memory.db')
  const db = new DatabaseSync(file)
  onTestFinished(() => {
    if (db.isOpen) db.close()
    rmSync(folder, { recursive: true, force: true })
  })
  const mem = new AgentMemory(db, 'Cordlia', 'alpha')
  const enable = () => mem.manage({ kind: 'enable', enabled: true })
  const note = (text = 'Inspect structural stress before applying pressure') =>
    mem.manage({ kind: 'note', topic: 'Load limits', text, evidence: 'Report 17' }).entries[0]!
  return { db, mem, file, enable, note }
}
const failure = {
  stage: 'Check' as const,
  run: 'worker',
  topic: 'BRACKET analysis',
  revision: 'a'.repeat(40),
  diagnostic: 'solver did not converge. private output',
}
it('records no observations while off and rejects secrets', () => {
  const { mem, enable, note } = open()
  mem.observe(failure)
  expect(enable().entries).toEqual([])
  expect(() => note('password=example')).toThrow(/credentials/)
  expect(() => note('')).toThrow()
})
it('requires approval and recalls a related concept across a restart with app and project isolation', () => {
  const { mem, enable, note, db, file } = open()
  enable()
  const a = note()
  expect(mem.recall('force')).toBe('')
  expect(note().hits).toBe(2)
  mem.manage({ kind: 'approve', id: a.id, text: a.text, replace: '' })
  expect(mem.recall('force')).toContain(a.text)
  expect(mem.recall('login')).toBe('')
  for (const other of [
    new AgentMemory(db, 'DevPilot', 'alpha'),
    new AgentMemory(db, 'Cordlia', 'beta'),
  ])
    expect(other.manage({ kind: 'read' }).entries).toHaveLength(0)
  db.close()
  const next = new DatabaseSync(file)
  try {
    const reopened = new AgentMemory(next, 'Cordlia', 'alpha')
    expect(reopened.recall('force')).toContain(a.text)
    reopened.manage({ kind: 'enable', enabled: false })
    expect(reopened.recall('force')).toBe('')
  } finally {
    next.close()
  }
})
it('requires an explicit comparison, supports rollback and removes forgotten advice', () => {
  const { mem, enable, note } = open()
  enable()
  const a = note()
  mem.manage({ kind: 'approve', id: a.id, text: a.text, replace: '' })
  const b = note('Verify force on the updated mesh')
  expect(() => mem.manage({ kind: 'approve', id: b.id, text: b.text, replace: '' })).toThrow()
  mem.manage({ kind: 'approve', id: b.id, text: b.text, replace: a.id })
  expect(mem.recall('pressure')).not.toContain(a.text)
  mem.manage({ kind: 'restore', id: a.id, replace: b.id })
  expect(mem.recall('force')).toContain(a.text)
  mem.manage({ kind: 'forget', id: a.id })
  expect(mem.recall('force')).toBe('')
})
it('learns from a failed run without storing diagnostics or promoting findings', () => {
  const { mem, enable } = open()
  enable()
  mem.observe(failure)
  mem.observe(failure)
  const observation = mem.manage({ kind: 'read' }).entries[0]!
  expect(observation.hits).toBe(2)
  expect(observation.text).toContain('boundary')
  expect(JSON.stringify(observation)).not.toContain('private output')
  expect(() =>
    mem.manage({ kind: 'approve', id: observation.id, text: observation.text, replace: '' }),
  ).toThrow()
  mem.observe({ ...failure, stage: 'Landing', revision: '' })
  expect(mem.manage({ kind: 'read' }).entries.length).toBe(1)
  mem.observe({ ...failure, stage: 'Landing', revision: 'b'.repeat(40) })
  const proposal = mem.manage({ kind: 'read', query: 'simulation' }).entries[0]!
  expect(proposal.source).toBe('landing')
  expect(proposal.evidence).toContain('b'.repeat(40))
  expect(proposal.text).toContain('boundary')
  expect(mem.recall('solver')).toBe('')
  mem.manage({ kind: 'approve', id: proposal.id, text: proposal.text, replace: '' })
  expect(mem.recall('solver')).toContain('boundary')
})
it('limits context to three current lessons', () => {
  const { mem, enable } = open()
  enable()
  for (let i = 0; i < 6; i++) {
    const a = mem.manage({
      kind: 'note',
      topic: 'Deflection ' + i,
      text: 'Read displacement',
      evidence: 'Table 2',
    }).entries[0]!
    mem.manage({ kind: 'approve', id: a.id, text: a.text, replace: '' })
  }
  expect(mem.recall('sag').match(/Read displacement/g)).toHaveLength(3)
})

it('learns local topic associations only from approved versions and forgets them on removal', () => {
  const { mem, enable } = open()
  enable()
  function propose(topic: string, text: string) {
    return mem.manage({ kind: 'note', topic, text, evidence: 'Case 6' }).entries[0]!
  }
  const alias = propose('Gimbal', 'Inspect the spindle')
  const second = propose('Assembly', 'Align the gimbal')
  mem.manage({ kind: 'approve', id: second.id, text: second.text, replace: '' })
  expect(mem.recall('spindle')).toBe('')
  mem.manage({ kind: 'approve', id: alias.id, text: alias.text, replace: '' })
  expect(mem.recall('spindle')).toContain(second.text)
  mem.manage({ kind: 'forget', id: alias.id })
  expect(mem.recall('spindle')).toBe('')
})

it('proposes a revision using the current guidance plus checks from the same assignment', () => {
  const { mem, enable } = open()
  enable()
  const initial = mem.manage({
    kind: 'note',
    topic: failure.topic,
    text: 'Inspect displacement',
    evidence: 'Table 2',
  }).entries[0]!
  mem.manage({ kind: 'approve', id: initial.id, text: initial.text, replace: '' })
  mem.observe({ ...failure, run: 'another', diagnostic: 'timeout' })
  mem.observe(failure)
  mem.observe({ ...failure, stage: 'Landing' })
  const draft = mem.manage({ kind: 'read' }).entries[0]!
  expect(draft.text).toContain(initial.text)
  expect(draft.text).toContain('boundary conditions')
  expect(draft.text).not.toContain('slow step')
  expect(mem.recall('solver')).not.toContain('boundary conditions')
})
