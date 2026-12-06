# Devpilot project intelligence

## Repository audit

The starting commit is `e4eb997` on `main`. Implementation is on `feature/relate-intelligence-memory`. No `AGENTS.md` is present. The existing build uses Vite, React, Vitest, pnpm and an Electron Builder package. The Electron main process hosts the same HTTP and WebSocket bridge as the standalone server. The renderer uses a typed RPC facade and never owns persistent application state.

- The project registry in `server/core/store.ts` stores folder paths. Sidebar groups can contain unrelated roots. A session carries a working directory and optional lane metadata. Lanes retain their base and create Git worktrees. The graph identity must recognize shared Git common directories while keeping independent clones apart.
- `server/app.ts` owns sessions, provider account instances and service registration. `SessionRuntime` normalizes items and exposes turn lifecycle callbacks. The existing registry, session files and delegate journal remain the durable conversation stores. Agent switching and account moves retain their existing handover paths.
- Claude Code uses an in-process SDK MCP server. Codex declares dynamic tools when starting a thread and handles their requests inside the owning session adapter. OpenCode's ACP adapter currently passes an empty `mcpServers` list and sends content as prompt blocks. Read-only checks and title probes use distinct paths. A delegate runs a child runtime inside its parent's working directory, with its own provider and account.
- Local services register against `RpcMethods`. Browser access has an exhaustive permission table, and phone access uses its own allowlist. The Context rail already presents Markdown memory, agent context and MCP state. Persistent project intelligence can extend that panel.
- Electron bundles server code with esbuild. Native code needs an external runtime in real filesystem resources. Every project store will have one isolated, bounded owner so database initialization and transactions cannot block the main process. Owner lifetime must also release writer locks when the installed client provides no explicit close method.

The existing provider, browser permission and synthetic-message suites passed before edits. The command ran six files and 356 tests with `TEMP=/tmp`. Earlier full-suite checks on this checkout also reproduced platform and missing-history failures on the original import.

## Implementation sequence

1. Verify pinned native RelateDB loading, transactions and restart persistence.
2. Add an isolated store owner, versioned schema and project-scoped memory service.
3. Integrate provider tools, settled turn ingestion and bounded context.
4. Add Context rail controls and explicitly deny intelligence RPCs on remote transports.
5. Stage native resources, run focused integration and packaging checks, and record the demonstration.

## Delivered implementation

| Area | Files |
| --- | --- |
| Lifecycle, scope and health | `server/intelligence/database.ts`, `owner.ts`, `scope.ts`, `service.ts` |
| Graph and migrations | `server/intelligence/graph.ts`, `schema.ts` |
| Runtime and adapters | `server/app.ts`, `server/core/sub-agent.ts`, `server/providers/knowledge-tool.ts`, `claude.ts`, `claude-widget.ts`, `codex.ts` |
| Desktop interface and remote denial | `src/features/knowledge/MemoryPanel.tsx`, `src/features/rail/ContextTab.tsx`, `server/services/intelligence.ts`, `server/services/web-desk.ts` |
| Native artifacts and repeatable verification | `scripts/build-electron.mjs`, `scripts/stage-intelligence.mjs`, `scripts/intelligence-*.{mjs,ts}`, `tests/intelligence/`, `.github/workflows/intelligence.yml` |

- [Architecture and platform packaging](ARCHITECTURE.md)
- [Schema and actual Cypher](SCHEMA.md)
- [Privacy, deletion and recovery](SECURITY.md)
- [Testing, provider evidence and measurements](TESTING.md)
- [Deterministic demonstration and desktop walkthrough](DEMO.md)

The official install guide, JavaScript API, Node embedding guide, agent-memory model, Cypher constraints and process locking guidance were checked against the published npm declarations and upstream JavaScript implementation. The published 1.5.0 declarations expose the open, connection, query, transaction and checkpoint APIs used here. Its handles lack public close methods. Upstream main has introduced explicit closes since that release. [RelateDB documentation](https://relatedb.ai/docs/)
