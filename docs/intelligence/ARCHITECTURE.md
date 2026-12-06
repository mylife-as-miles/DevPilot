# Project memory architecture

Devpilot's Context rail manages persistent memory for the active project. Claude Code and Codex use the same memory service through existing provider tool channels. OpenCode receives the bounded context block through its existing ACP prompt path. Existing sessions, handovers, account settings, Markdown memories and user profiles keep their existing storage.

OpenCode's current adapter opens and loads ACP sessions with an empty `mcpServers` list. The tested integration keeps that configuration and delivers project context in `session/prompt`. Native memory tools would require a scoped transport and verification against an installed OpenCode CLI.

```mermaid
flowchart LR
  Claude["Claude Code · SDK MCP tools"]
  Codex["Codex · app-server dynamic tools"]
  OpenCode["OpenCode · ACP context"]
  UI["Desktop Context panel"]
  Runtime["Devpilot bridge and session runtime"]
  Service["Project scope, policy and memory service"]
  Owner["Bounded RelateDB worker processes"]
  Stores[("Local project graphs")]
  Claude --> Runtime
  Codex --> Runtime
  OpenCode <-->|Bounded context| Runtime
  UI <-->|Local RPC| Runtime
  Runtime --> Service --> Owner --> Stores
```

## Project identity

Devpilot starts with the trusted session's folder, including the actual checkout for a lane. A Git common directory identifies all worktrees associated with a checkout. Device, inode and creation time identify that directory across in-volume moves. The same scheme identifies ordinary folders. Filesystems without inode identity use the canonical path. An independent clone gets its own handle and graph even when its remote matches another checkout. Sidebar folder groups preserve separate graphs for their member roots.

The service resolves the current Git branch, worktree and commit before scoped access. A linked worktree must have a reciprocal registration in the common Git directory before it can share a graph. The active project-wide graph is shared by all opted-in local agents and accounts. Branch-scoped memories require the same branch, and worktree-scoped memories require both the same worktree and branch. A detached head uses its commit as the branch key. Existing session data and per-account credentials reside outside the graph.

## Worker lifecycle

Policies are saved in `<application data>/intelligence/policies.json` with atomic replacement. Real graph stores live at `<application data>/intelligence/projects/<project-id>/knowledge/`. The application uses its existing data directory, including `SABLE_HOME` when configured.

Opening a graph starts one dedicated process with one writer and one reused connection. Four graph owners can be resident. Each accepts up to 24 operations including the running operation. A waiting or active operation has a 5.5-second deadline. Idle owners checkpoint and exit after 30 seconds. Shutdown closes the parent IPC channel and the owner checkpoints after its current operation. The OS releases the writer lock when the child exits. Timeouts can terminate an unresponsive worker and later opens replay the database WAL.

Schema 1 applies restartable uniqueness constraints and indexes, then publishes its version marker. Each multi-step graph write awaits every query on one explicit transaction. The application returns a tool success after commit. It leaves locked, incompatible or damaged stores in place and reports initialization failure. Restore a copy from a backup with all owners stopped if a store needs recovery.

## Packaging

The pinned RelateDB Node.js client is 1.5.0. It supports Node.js 18 and later and loads its platform library through Koffi. The lockfile resolves Koffi 3.4.0. The prebuilt Koffi binding supports the tested Node and Electron runtimes without a local compiler.

Electron builds the owner as an externalized CommonJS entry. The packaging script copies the client, the matching RelateDB platform library, Koffi and its matching Node-API binding into real files under `resources/intelligence/`. The Electron executable runs the owner in Node mode. The pnpm installation supports running the same owner from standalone and development processes. The worker drops inherited `RELATE_LIB` and uses a validated app-owned library in packaged execution. Builds use the matching CPU architecture of the build machine.

The npm RelateDB package is Apache-2.0 and the Koffi runtime is MIT. The packaged resources carry the RelateDB license and the published Koffi license materials. The upstream Devpilot application attribution and license remain in the repository.

The native smoke matrix covers Linux x64 and arm64, Windows x64, and both Mac architectures. See the testing report for actual runs.

## Future extensions

The Codebase graph attaches commit-scoped file revisions, TypeScript declarations and import relationships to the existing File nodes. Handover can select the most relevant task, decision and evidence nodes. Conflict detection can compare parallel Task and Commit neighborhoods. Failure learning can add verified outcome links while retaining disputed historical hypotheses. Routing can use measured project task outcomes with separate consent. A graph view can render these same relationships through a scoped read endpoint. The Context rail and database owner support these additions. [Codebase graph](CODEBASE.md)
