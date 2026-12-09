# Handover implementation audit

The continuation starts at `009e88e`, the latest commit on `origin/feature/codebase-production`. `2a15239` and `acda4c8` are ancestors. The checkout was clean before creating `feature/intelligent-agent-handover`.

## Existing boundaries

- `server/core/agent-switch.ts` selects provider legs and calculates what the returning leg already knows. `App.switchAgent` checks for active turns, delivery, background agents and account moves. It detaches the existing writer, records the switch in the timeline, and updates `SessionMeta.agents`. It does not send user input. A switch undo removes the unused notice.
- `App.sendWithHandover` is the shared provider path. `withHandover` reserves the existing textual summary, lost-task reports and account note. Claude confirms personal input by native UUID. Codex uses turn/start or turn/steer RPC receipts. OpenCode uses its supported ACP input path. Provider callbacks feed the existing release, uncertainty and acceptance logic.
- `server/accounts/handover.ts` renders bounded recent exchanges, open todos and observed changed-file lists. Same-provider account moves retain the existing transcript when `conversation-files.ts` can safely carry it. `move-context.ts` controls supplemental notes and pending work. The current limit decision selects existing accounts and reset policies before considering any new transition.
- `SessionRuntime.beginTurn` and `endTurn` provide settled event and lifecycle boundaries. `store.ts`, `session-file.ts` and `state-recovery.ts` keep the user journal and registry authoritative. The session record is distinct from the graph commit. Delegate journals already reserve and reconcile child reports. Handover should use identifiers and scoped metadata alongside that mechanism.
- `Intelligence` owns project identity, local/remote access, memory policy and a shared serialized `DatabaseOwners` pool. Phase 2 exposes committed and effective worktree generations through `CodeIntelligence`. File and symbol anchors already connect memory across the graph. The current native client is RelateDB 1.5.0, with transaction and parameterized query support. [RelateDB JavaScript reference](https://relatedb.ai/docs/reference/api/javascript/)
- `knowledge-tool.ts` feeds both Claude's in-process MCP registration and Codex dynamic tools. OpenCode's ACP setup uses no workspace MCP transport. Its existing prompt boundary can carry the same structured supplement.
- `ContextTab.tsx` already hosts project memory and code structure. Desktop-only RPC allowlists and the shared tool privacy classifier are the relevant extension points.

## Baseline

The following command passed all 343 tests across 22 files before implementation.

```sh
TEMP=/tmp pnpm exec vitest run --maxWorkers=3 tests/intelligence tests/agent-switch.test.ts tests/prompt-suggest.test.ts tests/lanes.test.ts tests/lanes-app.test.ts tests/race.test.ts tests/spare.test.ts tests/moves-stable.test.ts
```

## Implementation plan

Checkpoint settled turn data and explicit reports into the same project RelateDB store with an additive migration. Use a stable session- and worktree-scoped task identity, versioned user requirements and content-aware workspace fingerprints. Keep the original switching and delivery callbacks authoritative. Store a compact pointer in session metadata, record a bounded provider offer in RelateDB before dispatch, then reconcile acceptance or uncertainty. Compose current memory references under delivery budgets. Worktree checks and memory lifecycle are evaluated when building a provider offer. Add desktop inspection, a controlled provider replay, failure injection and a packaged restart check.
