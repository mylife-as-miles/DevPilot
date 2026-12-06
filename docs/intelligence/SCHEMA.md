# RelateDB schema 1

| Entity | Identity and contents |
| --- | --- |
| Project | Physical workspace identity, sanitized display name, schema version and clear watermark |
| Agent | Provider identifier |
| Session | Devpilot session id, provider through its agent link, latest model, branch, worktree and observed times |
| Task | Stable digest of session and starting user item or turn, with a structured outcome when available |
| Memory | Project and applicability-scoped digest, category, concise content, content hash, verification, lifecycle, author and revision provenance |
| File | Relative path and indexed basename, with no file contents |
| Evidence | Source type, session, task, turn or starting item, provider, model, timestamp, linked commit and verification |
| Commit | Commit SHA and observed branch |
| Term | Indexed normalized lexical term |
| Forgotten | Content-free stable memory ID for replay prevention |

The central paths are `Project-HAS_MEMORY->Memory-SUPPORTED_BY->Evidence`, `Project-HAS_SESSION->Session-USES_AGENT->Agent`, and `Session-EXECUTED_TASK->Task-PRODUCED_MEMORY->Memory`. The graph also records agent contributions, evidence origin sessions, evidence commits, direct file references, observed task edits, associated tasks, related memories, supersessions and delegated child sessions.

Every label has a unique id constraint. File basenames, memory update timestamps and lifecycle fields have range indexes. Exact deduplication uses normalized category and content with the applicability scope. Independent contributions merge their evidence into one memory. Conflicting statements with different content are separate memories.

The search begins with indexed term and file candidates. It follows direct file relationships and a file-to-task-to-memory traversal, and expands related memories one hop from the strongest matches. Relevance combines hit type, multiple matching terms, verification, revision and recency. Stored implementation observations remain attached to their provenance.

The following Cypher is part of the actual retrieval path.

```cypher
UNWIND $files AS file
MATCH (:File {id:file})<-[:MODIFIED]-(:Task)-[:PRODUCED_MEMORY]->(m:Memory)
WHERE (m.scope = 'project'
    OR (m.scope = 'branch' AND m.branchKey = $branchKey)
    OR (m.scope = 'worktree' AND m.worktree = $worktree AND m.branchKey = $branchKey))
  AND ($inactive OR m.lifecycle = 'active')
  AND (size($kinds) = 0 OR m.kind IN $kinds)
  AND ($provider = '' OR $provider IN m.providers)
RETURN DISTINCT m.id AS id, m.title AS title
LIMIT 60
```

The production projection also returns content, scope, verification, date, files and revision. A request naming only a file can reach a decision through a task that modified the file. The graph test explicitly verifies that case.

Agent notes start as agent-reported. Structured observations start as unverified unless a supported test command completed with a successful, observed exit code. Explicit user confirmation and dispute are separate. Lifecycle goes from active to archived or superseded. A correction creates a replacement in the same project, branch or worktree applicability and links it to the old record. Agent tools use fixed Cypher templates with bound values.
