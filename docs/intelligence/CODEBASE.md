# Codebase Intelligence Graph

This first Phase 2 slice indexes committed TypeScript source in a Git project. It lets developers and agents find declarations, follow static local imports in both directions, and connect a source path to Phase 1 project memory. The index and memory share the project's local RelateDB store and database owner.

## Use the graph

1. Open a session in a Git project with committed TypeScript files. Enable **Context → Project memory**.
2. Expand **Codebase graph** and build the index. The panel shows the indexed commit and counts.
3. Search for a declaration name, then open a match to see its file's declarations, imports, importers and related memory.
4. Refresh after switching to a different commit. A stale index stays on disk for incremental reuse, and search and file lookups require a current index.
5. Use **Clear graph** to delete the current branch and worktree's derived index. Project memory remains available.

Claude Code and Codex can call `search_code_symbols` and `get_code_file` from eligible sessions. These read-only tools return bounded metadata for the trusted session scope. Index creation and removal belong to the local desktop. New Codex threads receive the updated tool list. Provider sessions already running with an earlier tool list retain it according to the adapter lifecycle.

## Snapshot and isolation

```mermaid
flowchart LR
  HEAD[Committed Git revision] --> Parser[Isolated TypeScript parser]
  Parser --> Owner[Existing RelateDB database owner]
  Owner --> Graph[Project-scoped store]
  Graph --- Index[CodeIndex]
  Index --> CodeFile[CodeFile]
  CodeFile --> Symbol[CodeSymbol]
  CodeFile -->|IMPORTS| OtherFile[CodeFile]
  CodeFile --> File[Shared File]
  File --- Memory[Memory and task provenance]
```

The parser reads eligible regular Git blobs at the pinned commit. It records top-level declarations, relative static imports and re-exports, and exact project-relative paths. An incremental refresh reuses metadata for unchanged blobs and resolves import links against the new manifest, including additions and deletions of import targets. The database owner publishes the complete replacement in one transaction. Each branch and worktree gets its own view, with up to eight retained views per project. The least recently indexed view can be evicted to make room for a new one.

The build excludes symlinks, submodules, sensitive paths and common dependency or generated directories. It reads standard local Git object storage. The scanner rejects external object alternates and checks local object storage for symbolic links. Git runs with an isolated configuration, and the parser reads blobs directly. Source text stays in the scanner. The graph stores declarations, paths, safe relative module specifiers, blob IDs, resolved edges and commit provenance. Local private stores and the current project opt-in policy also apply to the index. Codebase methods are desktop-only.

A branch reset or rebase changes the indexed commit's freshness even when the branch name stays the same. The graph reports the old and current commits until the user refreshes it. Memory evidence retains its own branch, commit and verification status. Assessing the accuracy of an individual memory against later symbol changes remains future work.

## Limits and storage

The first slice covers `.ts`, `.tsx`, `.mts` and `.cts` files. A snapshot can contain up to 350 eligible files, 4,000 declarations and 3,500 relative imports. Each file is limited to 256 KiB of UTF-8 source, 100 declarations and 100 relative imports. A refresh reads up to 16 MiB of changed source. Exceeding a bound preserves the previously published index and reports an error.

Git working-tree edits, runtime imports, package aliases, function call graphs, symbol-level impact analysis and automatic background refresh are subsequent Phase 2 work. The file view follows immediate imports and importers. Related memories use direct file references and observed task edits.

The additive migration to schema 2 adds uniqueness constraints for code indexes, file revisions and declarations. The store still uses Phase 1's location under Devpilot application data. An older Phase 1 app will report a schema 2 store as unavailable. Clear project memory removes memories and evidence while retaining code-referenced file anchors. Clearing a code graph keeps file anchors still in use by memory or another index.

## Verify

```sh
pnpm typecheck
pnpm exec vitest run tests/intelligence
pnpm desktop:build
```

The real Git and RelateDB fixtures cover the initial build, incremental refresh, stale revision refusal, restart, separate clones and independent deletion. The packaged native smoke also verifies the bundled parser. Read the [Phase 1 verification report](TESTING.md) for provider and platform verification status.

The isolated worker and full desktop restart smokes passed with an unpacked Linux x64 Electron 45.3.2 build. From a Linux desktop build, reproduce them with:

```sh
pnpm exec electron-builder --linux dir --publish never --config.directories.output=release-intelligence
node scripts/intelligence-electron-smoke.mjs release-intelligence/linux-unpacked/devpilot
xvfb-run -a node scripts/intelligence-desktop-smoke.mjs release-intelligence/linux-unpacked/devpilot
```

On Linux x64 with Node 24.22.3 and an AMD EPYC 9V74 CPU, a single 250-file fixture with 3,000 declarations and 249 import edges took 405 ms for the initial scan, 77 ms with every blob cached, and 67 ms after one blob changed. These timings cover Git intake and parsing, excluding the worker transport and graph publication.
