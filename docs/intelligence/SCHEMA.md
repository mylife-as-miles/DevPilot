# RelateDB schema

The current schema is version 6 on RelateDB 1.5.0. The project store carries its version in `Schema {id:'project-memory'}`. Initialization reruns incomplete migration steps and advances the version only after all steps succeed. A store created by a newer version reports a compatibility error and is preserved.

## Schema 1 and project memory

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

## Schema 2 and 3 code indexes

Schema 2 adds committed `CodeIndex`, `CodeFile` and `CodeSymbol` rows, each with a unique ID. They remain readable as a fallback until a matching semantic generation is built. Schema 3 adds the following entities.

| Entity | Identity and contents |
| --- | --- |
| `SemanticView` | Digest of the trusted branch and worktree scope plus committed or effective mode. Tracks active and pending generations. |
| `SemanticGeneration` | Unique build ID, Git revision, rule and source fingerprints, publication state and coverage counters. |
| `SemanticEntry` | Digest of generation and file path. Holds source layer and links to the shared `File` anchor and a reusable artifact. |
| `SemanticArtifact` | Fingerprint of the bounded analyzed facts for a file. Holds a projection of its symbols, imports, diagnostics and unresolved sites. |
| `SemanticDeclaration` | Artifact-scoped declaration row with lookup fields and revision metadata. |
| `SemanticIdentity` | Stable logical symbol ID. Declarations, observed sites and explicit memory links can share it. |
| `SemanticImport` | Origin artifact, resolved target path where known, type-only and re-export flags and source location. The target has an index for reverse traversal. |
| `SemanticSite` | Origin and target symbol identity, relationship kind and source location. The observing artifact determines which generation can use it. |
| `CodeHistoryView`, `CodeChange` | Bounded observed history window, with links to the shared `Commit` and `File` anchors. |

Schema 3 applies unique ID constraints to views, generations, entries, artifacts, identities and history records. It also adds an index on `SemanticImport.target`. Readers traverse from a published generation and select rows proven to belong to it. A memory can link to a logical symbol without owning any source snapshot. Clearing a code view removes its derived generation and retains memory-linked identities. Removing a memory retains code identities still referenced by published or staged artifacts. [Graph paths and example query](CODEBASE.md)

## Schema 4 task continuity

Work items, checkpoints and transfer receipts share the same store. A checkpoint links to existing Session, Commit, File and SemanticIdentity anchors. Its captured task revision remains inspectable while the corresponding transfer is retained. The graph resolves active memory and evidence at preparation time. Held receipt records contain references and metadata. [Handover entities, example query and recovery](HANDOVER.md#storage-and-recovery)

## Schema 5 failure experience

Scoped episodes link signatures, source observations, work items, commits, shared files and comparable verification attempts. Unique identifiers prevent replay duplicates. Scoped indexes support fingerprint lookup and evidence selection. Per-episode tombstones and the project clearing fence preserve logical deletion. [Failure schema and production queries](FAILURE-LEARNING.md#architecture)

## Schema 6 test verification

Schema 6 requires evidence of a passing test before a test invocation can verify a resolution. Migration reopens automatically verified test episodes from schema 5 and marks their prior verified attempts as inconclusive. It preserves the original observations, attempts, and explicit user confirmations.
