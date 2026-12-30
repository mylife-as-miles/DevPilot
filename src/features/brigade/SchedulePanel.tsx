import { useState } from 'react'
import type { ScheduleOp, ScheduleItem, ScheduleView } from '@shared/scheduler'

const example = `---
name: regression-review
schedule: backlog.ready
priority: 10
paths: src
criteria: Show the affected test results
---
Review the latest implementation for regressions.`

export function SchedulePanel({
  view,
  busy,
  run,
  choose,
  maximum,
}: {
  view: ScheduleView
  busy: boolean
  run: (op: ScheduleOp) => Promise<boolean>
  choose: (job: ScheduleItem) => void
  maximum: number
}) {
  const [source, setSource] = useState('')
  const [error, setError] = useState('')
  const { enabled, limit, items } = view
  const available = items.filter((job) => job.state === 'ready').length
  const history = items.filter((job) => job.state === 'done' || job.state === 'cancelled')
  return (
    <div className="schedule-panel">
      <div className="schedule-line">
        <label>
          <input
            type="checkbox"
            checked={enabled}
            disabled={busy}
            onChange={() => void run({ kind: 'configure', enabled: !enabled, limit })}
          />{' '}
          Autonomous Scheduling
        </label>
        {enabled && (
          <label>
            Limit{' '}
            <select
              value={limit}
              disabled={busy}
              onChange={(e) =>
                void run({ kind: 'configure', enabled, limit: Number(e.target.value) })
              }
            >
              {Array.from({ length: maximum }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p>
        {enabled
          ? 'Supervised · ' + available + ' ready. You approve each launch.'
          : 'Off. Enable to prepare work for approval. Turning this off keeps existing workers running.'}
      </p>
      {enabled && (
        <details>
          <summary>Add a skill</summary>
          <p>
            Paste SKILL.md or load a file. Use backlog.ready for immediate review, checks.passed
            after verification or change.saved after landing. Add prerequisites first with an after
            field.
          </p>
          <input
            type="file"
            aria-label="Load Markdown skill"
            accept=".md,text/markdown"
            disabled={busy}
            onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              try {
                if (file.size > 64000) throw Error()
                setSource(await file.text())
                setError('')
              } catch {
                setError('Choose a readable Markdown file up to 64 KB.')
              }
            }}
          />
          <textarea
            aria-label="Skill Markdown"
            disabled={busy}
            rows={8}
            maxLength={16000}
            placeholder={example}
            value={source}
            onChange={(e) => {
              setSource(e.target.value)
              setError('')
            }}
          />
          {error && <p role="alert">{error}</p>}
          <div className="schedule-line">
            <button
              type="button"
              disabled={busy || !!source}
              onClick={() => {
                setSource(example)
                setError('')
              }}
            >
              Use example
            </button>
            <button
              type="button"
              disabled={busy || !source.trim() || !!error}
              onClick={async () => {
                if (await run({ kind: 'import', markdown: source })) setSource('')
              }}
            >
              Add to backlog
            </button>
          </div>
        </details>
      )}
      {items
        .filter((job) => job.state !== 'cancelled' && job.state !== 'done')
        .map((job) => (
          <article key={job.key}>
            <strong>
              {job.name} · Priority {job.priority}
            </strong>
            <p>{job.reason}</p>
            <details>
              <summary>{job.paths.join(', ') || 'Whole project'}</summary>
              <p>{job.task}</p>
              <p>Acceptance · {job.criteria}</p>
              <p>
                {job.trigger}
                {job.after.length ? ' · After ' + job.after.join(', ') : ''}
              </p>
            </details>
            {enabled && (
              <div className="schedule-line">
                {job.state === 'ready' && (
                  <button type="button" disabled={busy} onClick={() => choose(job)}>
                    Review launch
                  </button>
                )}
                {job.state === 'retry' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run({ kind: 'retry', key: job.key })}
                  >
                    Requeue
                  </button>
                )}
                {['ready', 'waiting', 'retry'].includes(job.state) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run({ kind: 'cancel', key: job.key })}
                  >
                    Cancel job
                  </button>
                )}
              </div>
            )}
          </article>
        ))}
      {!!history.length && (
        <details>
          <summary>History · {history.length}</summary>
          {history.map((j) => (
            <p key={j.key}>
              {j.name} · {j.reason}
            </p>
          ))}
        </details>
      )}
    </div>
  )
}
