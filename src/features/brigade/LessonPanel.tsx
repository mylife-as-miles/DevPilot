import { useEffect, useRef, useState } from 'react'
import type { MemoryView, MemoryEntry, MemoryAction } from '@shared/agent-memory'
import { bridge } from '@/lib/bridge'
import './lessons.css'
function send(chat: string, op: MemoryAction) {
  return bridge.call('brigade.memory', { coordinatorId: chat, op })
}
const keyOf = (x: MemoryEntry) => x.topic.trim().toLowerCase().replace(/\s+/g, ' ')
type Tab = 'pending' | 'active' | 'history'
const tabs = { pending: 'Inbox', active: 'In use', history: 'History' }
export function LessonPanel({ chat }: { chat: string }) {
  const [view, setView] = useState<MemoryView>()
  const [tab, setTab] = useState<Tab>('pending')
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const [editing, edit] = useState('')
  const [text, setText] = useState('')
  const [deleting, remove] = useState('')
  const version = useRef(0)
  async function run(op: MemoryAction) {
    const n = ++version.current
    setBusy(true)
    setError('')
    try {
      const next = await send(chat, op)
      if (n !== version.current) return
      setView(next)
      edit('')
      remove('')
      setAdding(false)
      if (op.kind !== 'read') setQuery('')
      if (op.kind === 'approve' || op.kind === 'restore') setTab('active')
      if (op.kind === 'note') setTab('pending')
    } catch (e) {
      if (n === version.current) setError(e instanceof Error ? e.message : 'Could not load memory.')
    } finally {
      if (n === version.current) setBusy(false)
    }
  }
  useEffect(() => {
    void run({ kind: 'read' })
    return () => {
      ++version.current
    }
  }, [chat])
  const entries = view?.entries ?? []
  const visible = entries.filter((x) => x.state === tab)
  const enabled = !!view?.enabled
  return (
    <section className="lesson-panel" aria-label="Project memory" aria-busy={busy}>
      <div className="lesson-row">
        <strong>Project memory</strong>
        <button
          type="button"
          onClick={() => {
            setQuery('')
            void run({ kind: 'read' })
          }}
          disabled={busy}
        >
          Refresh
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {view && (
        <>
          <label>
            <input
              type="checkbox"
              checked={enabled}
              disabled={busy}
              onChange={() => void run({ kind: 'enable', enabled: !enabled })}
            />{' '}
            Learn from local team tasks
          </label>
          <p>
            {enabled
              ? 'Only approved lessons are shared with new workers in this project, across providers.'
              : 'Off. Capture and recall are paused. Existing lessons stay on this device.'}
          </p>
          <div className="lesson-row">
            {Object.entries(tabs).map(([key, name]) => (
              <button
                type="button"
                aria-pressed={key === tab}
                key={key}
                onClick={() => {
                  setTab(key as Tab)
                  edit('')
                  remove('')
                }}
              >
                {name} · {entries.filter((x) => x.state === key).length}
              </button>
            ))}
          </div>
          <form
            className="lesson-row"
            onSubmit={(e) => {
              e.preventDefault()
              void run({ kind: 'read', query: query.trim() })
            }}
          >
            <input
              type="search"
              placeholder="Search related concepts"
              aria-label="Search project lessons"
              value={query}
              maxLength={200}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button disabled={busy}>Search</button>
            {enabled && (
              <button type="button" disabled={busy} onClick={() => setAdding(!adding)}>
                {adding ? 'Close form' : 'Add lesson'}
              </button>
            )}
          </form>
          {adding && enabled && (
            <form
              className="lesson-card"
              onSubmit={(e) => {
                e.preventDefault()
                const data = new FormData(e.currentTarget)
                void run({
                  kind: 'note',
                  topic: String(data.get('topic')),
                  text: String(data.get('text')),
                  evidence: String(data.get('evidence')),
                })
              }}
            >
              <label>
                Skill or topic
                <input name="topic" required maxLength={100} />
              </label>
              <label>
                Lesson
                <textarea name="text" required rows={3} maxLength={600} />
              </label>
              <label>
                Evidence
                <input
                  name="evidence"
                  required
                  placeholder="Test, report or revision"
                  maxLength={220}
                />
              </label>
              <p>Paste a previous finding and its source. Omit secrets.</p>
              <button disabled={busy}>Save for review</button>
            </form>
          )}
          {!visible.length && !adding && (
            <p>
              {tab === 'pending'
                ? 'No matching observations. Failures and local landings appear here when learning is on.'
                : tab === 'history'
                  ? 'Replaced lessons appear here.'
                  : 'No matching approved lessons.'}
            </p>
          )}
          {visible.map((x) => {
            const active = entries.find((y) => y.state === 'active' && keyOf(y) === keyOf(x))
            const failure = x.source === 'failure'
            const reviewing = editing === x.id
            return (
              <article key={x.id} className="lesson-card">
                <small>
                  {failure
                    ? 'Failure analysis'
                    : x.source === 'landing'
                      ? 'Skill improvement'
                      : 'Manual lesson'}{' '}
                  · {new Date(x.at).toLocaleDateString()}
                  {x.hits > 1 ? ' · ' + x.hits + ' observations' : ''}
                </small>
                <strong>{x.topic}</strong>
                <p>{x.text}</p>
                <details>
                  <summary>{x.evidence}</summary>
                  {x.run ? 'Assignment ' + x.run : 'Source supplied by you'}
                </details>
                {failure && (
                  <p>
                    Diagnostic only. Check the worker record. A local landing can propose an
                    improvement.
                  </p>
                )}
                {reviewing && (
                  <>
                    {active && <p>Currently in use · {active.text}</p>}
                    {tab === 'pending' && (
                      <label>
                        Guidance for future workers
                        <textarea
                          maxLength={600}
                          value={text}
                          onChange={(e) => setText(e.target.value)}
                          rows={4}
                        />
                      </label>
                    )}
                    <p>
                      Check the cited evidence. Approval changes future guidance only. The source
                      skill and its acceptance checks stay intact.
                    </p>
                  </>
                )}
                <div className="lesson-row">
                  {enabled &&
                    !failure &&
                    tab !== 'active' &&
                    (reviewing ? (
                      <button
                        type="button"
                        disabled={busy || !text.trim()}
                        onClick={() =>
                          void run(
                            tab === 'history'
                              ? { kind: 'restore', id: x.id, replace: active?.id ?? '' }
                              : { kind: 'approve', id: x.id, text, replace: active?.id ?? '' },
                          )
                        }
                      >
                        {tab === 'history'
                          ? 'Confirm restore'
                          : active
                            ? 'Approve replacement'
                            : 'Approve lesson'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          edit(x.id)
                          setText(x.text)
                          remove('')
                        }}
                      >
                        {tab === 'history'
                          ? 'Restore'
                          : active
                            ? 'Compare versions'
                            : 'Review lesson'}
                      </button>
                    ))}
                  {!reviewing && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        deleting === x.id ? void run({ kind: 'forget', id: x.id }) : remove(x.id)
                      }
                    >
                      {deleting === x.id ? 'Confirm removal' : 'Forget'}
                    </button>
                  )}
                  {(reviewing || deleting === x.id) && (
                    <button
                      type="button"
                      onClick={() => {
                        edit('')
                        remove('')
                      }}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </>
      )}
    </section>
  )
}
