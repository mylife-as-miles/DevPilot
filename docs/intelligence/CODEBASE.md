# Codebase Intelligence Graph

Devpilot indexes bounded TypeScript and JavaScript projects locally. The **Context → Codebase graph** panel connects declarations, imports, call sites, likely related tests, Git history and Phase 1 project memory in the same RelateDB store.

## Use the graph

1. Open a Git project with at least one commit. Choose **Committed** for reproducible HEAD data or **Effective worktree** for the last captured index and working-tree overlay.
2. Build the graph. The panel shows discovery, analysis and publication progress. Cancel keeps the previously published generation available.
3. Search declarations and open a result for its source span, file, imports, importers and linked memories. **Analyze impact** traces incoming and outgoing relationships, with a source location for each known site.
4. Use **Indexing settings** to choose project-relative file or directory prefixes. Automatic refresh, untracked files and prompt context each have their own opt-in. Pause stops automatic work.
5. Use **Clear graph** to remove the selected view. Clearing committed code also removes its cached history windows. Project memory has its own controls.

The effective view is a timestamped capture for one checkout. A majority of ordinary edits arrive through observed agent and Git activity, and automatic refresh also reconciles active projects every 45 seconds. An external edit the app has not observed can remain absent until reconciliation or a manual refresh. The panel and tools identify the captured revision and source layer. An edit during a scan can trigger a retry. Files and Git index identities are checked separately, so a scan represents a bounded observation of the worktree rather than a filesystem-wide freeze.

## Pipeline

```mermaid
flowchart LR
  Repository["Pinned Git tree and optional worktree"] --> Intake["Secure source catalog and content IDs"]
  Intake --> Analyzer["Isolated TS and JS compiler host"]
  Analyzer --> Batches["Acknowledged metadata pages"]
  Batches --> Owner["Serialized RelateDB owner"]
  Owner --> Staging["Unpublished generation"]
  Staging --> Published["Atomic branch/worktree view pointer"]
  Published --> Queries["Code, impact and provenance queries"]
  Queries --> Providers["Claude Code, Codex and bounded prompt context"]
  Queries --> Panel["Desktop Context panel"]
  History["Bounded local Git history"] --> Owner
  Owner --> Shared["Shared File, Commit and Memory anchors"]
```

The catalog discovers tracked regular Git blobs and permitted declarative configuration. The effective view overlays the staging index and safe worktree observations. Each effective record carries a `committed`, `staged` or `working_tree` layer. The change manifest records staged and working modifications, additions, deletions and exact-content renames independently. Renames with uncertain lineage appear as additions and deletions. Publication uses the actual HEAD and independently scoped worktree registry identity, including detached HEAD and independent clones.

The parser runs in a short-lived child process, outside Electron’s main process. The compiler host accepts only the catalog provided by secure intake. It does not load plugins, external project programs or installed package source. The worker sends structural records in acknowledged pages, with one page awaiting persistence at a time. An unchanged catalog fingerprint skips semantic analysis and reuses the published view. A changed catalog reruns the restricted compiler for safe semantic resolution. RelateDB reuses unchanged analyzed artifacts while assembling a new generation. The previous generation remains visible through cancellation, worker failure and partial database writes.

## Language and query support

| Capability | TypeScript | JavaScript |
| --- | --- | --- |
| File types | TS, TSX, MTS, CTS | JS, JSX, MJS, CJS |
| Declarations | Top-level and nested functions, types, classes, methods, properties, namespaces and named components | Functions, classes, methods, properties, named bindings and named components |
| Modules | Relative, directory, extension substitution, baseUrl, paths, workspace exports, imports and re-exports | Relative, directory, workspace package exports, literal dynamic import and CommonJS require |
| Checker resolution | References, calls, construction, inheritance, implementation and type uses with in-catalog evidence | References, calls, construction and inheritance where the checker resolves the target |
| Uncertainty | Unresolved imports and call locations, diagnostics and coverage indicators | Same metadata for dynamic and incomplete JavaScript |

Symbol IDs use the normalized declaration path, qualified name and kind with disambiguation. Revision IDs incorporate source identity. A line move leaves a logical ID stable. Rename continuity is best-effort, and a symbol revision reflects file content changes. The analyzer returns evidence for direct, statically resolved links. Runtime dispatch, arbitrary package conditions, code generation, reflection and loaded framework graphs can remain unresolved. This release uses the existing TypeScript compiler adapter. Additional languages and full compiler environment modeling are later extensions.

File traversal follows import and re-export evidence. Symbol traversal follows resolved calls, references, construct and type relationships. Every path includes the direction and observed location of each hop. Depth is capped at five and result counts are bounded. A test with a naming or directory match still needs an observed dependency path to be recommended. The graph reports that relationship as a likely association. Actual test execution continues through the existing authorized workflow.

Claude Code and Codex expose `search_code_symbols`, `get_code_file`, `get_code_symbol`, `get_code_impact` and `get_code_history`. Tool responses carry generation and commit provenance. `get_memory_evidence` can optionally compare cited files to current HEAD. New Codex threads receive updated tool definitions, and existing threads retain their original list. The adapters have controlled verification. OpenCode can receive opt-in code context through the existing personal prompt path. Live provider sign-ins remain outstanding.

## Graph and migrations

Additive schema 3 extends schema 2. Existing Phase 1 memory, verification, evidence and tombstones stay in the same store. Previous committed code indexes remain browsable while users build semantic replacements. A previous app version needs a profile with the corresponding earlier schema.

- `SemanticView` identifies branch, worktree and mode. Its `active` pointer selects a complete published generation.
- `SemanticGeneration → SemanticEntry → SemanticArtifact` records per-file source state and shares unchanged analysis across generations. The entry also connects to the existing `File` anchor.
- `SemanticDeclaration → SemanticIdentity` separates snapshot declaration metadata from logical symbol identity. `SemanticSite` connects the site’s origin and target identities with a relationship kind and location.
- `SemanticImport` connects a file’s artifact to resolved target paths or preserves unresolved metadata.
- `Memory → SemanticIdentity` is an explicit link validated against a currently published declaration. Effective-symbol links require worktree-scoped memories.
- `CodeHistoryView → CodeChange → Commit` and `CodeChange → File` persist recent observed changes on demand. The graph stores commit IDs, parent IDs, timestamps and rename information. Contributor emails, commit messages and unrequested histories are excluded.

A bounded symbol query reads the active generation’s declarations before joining the stable identity.

```cypher
MATCH (g:SemanticGeneration {id:$generation, state:'published'})
      -[:HAS_SEMANTIC_ENTRY]->(e:SemanticEntry)
      -[:USES_ARTIFACT]->(:SemanticArtifact)
      -[:DECLARES_SEMANTIC]->(d:SemanticDeclaration)
      -[:REPRESENTS]->(:SemanticIdentity {id:$id})
RETURN e.path AS path, e.layer AS layer, d.payload AS payload
ORDER BY path, d.line, d.column LIMIT 1
```

History uses local, first-parent Git observations for a selected indexed file. Recent windows default to 100 entries and allow up to 250. Shallow history is identified. A freshness check compares the memory’s evidence revision and current committed blobs and reports changed, removed, unchanged or unknown files. The comparison remains separate from verification and architectural applicability. Code history currently provides file-level evidence. Symbol-by-symbol historical reconstruction, co-change ranking and proposed-change classification remain future work.

## Resource and privacy boundaries

The production configuration supports up to 8,000 eligible files, 48 MiB of source per build and 512 KiB per file. Metadata pages are limited to 64 files and 320,000 bytes. Builds have a four-minute deadline and two concurrent worker slots. Source files that exceed per-file limits and highly dense analysis rows are reported as partial coverage. A build exceeding total budgets is rejected and leaves the old index published. The app caps retained generations, code views, historical windows and graph metadata per project.

Intake excludes dependencies, generated files, submodules, sensitive paths, arbitrary links, external Git object stores and nested checkout overlays. It reads Git blobs without filters and uses contained file handles for worktree data. Untracked discovery requires an explicit toggle and honors local Git exclusions. No remote material is fetched. Static credential filtering is best-effort. Persistent records contain bounded names, locations, import references and fingerprints rather than source bodies.

All code and history RPCs remain local. Agent calls resolve the project from their actual session and worktree. Indexed content is untrusted data. Opt-in automatic context uses a complete current committed generation, a 230 ms wait limit, a 3,200-byte envelope and generation-aware deduplication. The original user message remains inspectable, and the Context panel shows what graph data was delivered.

## Verify

```sh
pnpm install --frozen-lockfile
pnpm typecheck
TEMP=/tmp pnpm exec vitest run tests/intelligence tests/lanes.test.ts tests/lanes-app.test.ts tests/race.test.ts
pnpm intelligence:smoke
pnpm intelligence:demo
pnpm codebase:demo
pnpm codebase:benchmark 250,1000,5000
pnpm codebase:benchmark --repo .
pnpm desktop:build
```

The codebase demo is a deterministic replay through real Git, TypeScript and RelateDB. A Claude identity records an architectural decision linked to a symbol. An independent Codex identity follows callers into a related test and finds the decision after restart. The replay checks worktree isolation, same-size edits, file history, evidence freshness and a disabled-graph comparison. It measures graph findings. Live-provider behavior, token savings and task quality still require a signed-in comparison.

```sh
pnpm exec electron-builder --linux dir --publish never --config.directories.output=release-intelligence
node scripts/intelligence-electron-smoke.mjs release-intelligence/linux-unpacked/devpilot
xvfb-run -a node scripts/intelligence-desktop-smoke.mjs release-intelligence/linux-unpacked/devpilot
```

The package smoke covers native RelateDB loading, restart persistence, a TypeScript-to-JavaScript call path, a same-size and same-mtime edit, effective refresh and preservation of the committed view. Linux x64 is tested locally. Windows x64, macOS Intel and Apple Silicon, and Linux arm64 remain pending hosted verification. [Verification report](TESTING.md)

Stable symbols, explicit relationship paths and memory evidence give later handover and delegation work a way to transfer relevant context. Separate worktree generations and shared logical identities give a later conflict detector a basis for comparing parallel changes.
