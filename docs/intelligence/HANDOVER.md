# Intelligent Agent Handover

Devpilot can transfer an open task between provider conversations using a durable checkpoint. The receiving agent can see the original objective, unresolved work, observed changes, test outcomes and graph-linked decisions. The session retains the user's original message and each provider retains its native conversation.

## Use it

1. Open a coding session and expand **Context → Intelligent handover**. Enable it for the project. Project memory and Codebase graph have independent controls.
2. Send a task or select **Start task** to set an explicit objective and acceptance criteria. Use the requirement editor to record an explicit clarification. Subsequent personal prompts with unclear task boundaries remain candidates until the user records a clarification or starts another task.
3. Work as usual. Devpilot captures bounded progress at settled turn boundaries and can take a manual checkpoint. Todo and agent reports describe claimed progress. Tool exit codes are separate observations with their own provenance.
4. Use the existing agent picker. A successful structured preparation adds an inspection link to the switch notice. The next explicit user prompt carries the package. Switching by hand leaves the team idle until the user sends a prompt. Undo is available through the same controls.
5. Open the handover history to inspect the receipt, checkpoint and current references. A prepared transfer remains recoverable after restart. A submission whose acceptance is unknown is shown as uncertain. Review the conversation before deciding whether to continue by hand.

The optional fallback list applies after a normalized personal usage-limit refusal. Devpilot checks ordinary same-provider rotation and configured reset waiting first. It requires an eligible installed, signed-in destination and an affirmative quota reading. The limit budget is durable per task. The separate **Continue automatically** setting authorizes resubmission through the existing refusal handler, after checking Stop, queue state and destination limits again. When the structured package is unavailable, automatic resubmission waits for the user. Normal manual switches fall back to the existing textual handover.

## Architecture

```mermaid
flowchart LR
  Input["User objective and normalized turn"] --> Work["Work item and revision"]
  Work --> Checkpoint["Durable checkpoint and observed outcomes"]
  Git["Bounded Git and worktree inspection"] --> Checkpoint
  Checkpoint --> Graph[("Project RelateDB store")]
  Graph --> Select["Bounded memory and code graph selection"]
  Select --> Switch["Existing provider transition and prompt boundary"]
  Switch --> Receipt["Native acceptance or uncertainty"]
  Receipt --> Graph
  Receipt --> Journal["Existing session journal and recovery"]
```

`IntelligentHandover` runs through the existing `Intelligence` service and serialized database owner. It sets time budgets independently for workspace, memory and code enrichment. Code enrichment uses direct committed file lookups. The provider envelope has one handover block and a configurable 8–16 KiB byte cap. It prioritizes objective, user requirements, failures and workspace compatibility. A structured package takes the place of the textual, automatic memory and automatic code context blocks for that prompt. The existing account and lost-work notices remain available through their own delivery paths.

The package records references and source applicability. Sender and receiver use the trusted session's project, branch and worktree. A committed graph contributes exact-generation code references and labels partial coverage. A source fingerprint requires a complete bounded workspace capture. If its comparison is unavailable, the package treats recorded paths and outcomes as historical. Tool outcomes with exit codes are observable. Their applicability to a specific source revision requires matching fingerprint evidence. A plausible related test is a structural association.

Workspace verification examines up to 320 eligible files, with a 384 KiB file limit, a 6 MiB capture limit and at most 32 reported changes. Handover preparation allows 650 ms for obtaining a checkpoint and prepared record. The delivery offer has a separate 735 ms deadline. Committed code lookups, workspace verification and memory candidates can time out independently. Handover avoids the dense graph's multi-hop impact query on the prompt path. Context refers to the current commit and captured locations. Nested symbols, call impact and longer Git history remain available through their existing code exploration tools.

## Storage and recovery

Schema 4 adds the following entities in the Phase 1 and 2 project store. Existing schemas migrate additively under the same version marker. Open older versions with a correspondingly older profile backup.

| Entity | Purpose |
| --- | --- |
| `HandoverSession` | Digest of project, trusted branch/worktree and Devpilot session identity. Points to the current task. |
| `WorkItem`, `WorkItemRevision` | Stable task identity, exclusive provider owner, durable automatic transition count and immutable snapshots of user requirements. |
| `HandoverCheckpoint` | Bounded turn or explicit report anchored to a work item revision, source session, files, validated symbols and commit. |
| `CheckpointEvidence` | Typed observed exit outcomes and source item IDs. |
| `Handover` | A transfer identifier, source and destination providers, checkpoint and delivery state. Stores a receipt with memory references and revisions. |

The evidence path below is part of the real graph query. A separate bounded join retrieves evidence IDs for authorized candidates. The decision can qualify even if its text has no reference to the modified path.

```cypher
MATCH (s:HandoverSession {id:$session})-[:TRACKS_WORK]->(:WorkItem)
      -[:HAS_CHECKPOINT]->(c:HandoverCheckpoint {id:$id})
MATCH (c)-[:REFERENCES_FILE]->(:File)<-[:MODIFIED]-(:Task)-[:PRODUCED_MEMORY]->(m:Memory)
WHERE m.lifecycle = 'active' AND m.verification <> 'disputed'
  AND (m.scope = 'project' OR (m.scope = 'branch' AND m.branchKey = $branchKey)
       OR (m.scope = 'worktree' AND m.worktree = $worktree AND m.branchKey = $branchKey))
RETURN DISTINCT m.id AS id, m.title AS title, m.updatedAt AS updatedAt
ORDER BY updatedAt DESC, id LIMIT $limit
```

The session journal remains authoritative for user messages, native provider conversation identity and the pending transfer pointer. RelateDB owns graph records and compare-and-set transitions. The two stores have independent durability boundaries. A provider offer claims one submission ID in the graph before dispatch. A confirmed provider receipt advances the recorded responsibility. An explicit native refusal that proves input was unissued may release its claim. Restart or ambiguous transport failure leaves uncertainty for inspection. The graph is never a reason to replay a user request on startup. A receipt describes input acceptance. Task completion and verification are separate.

History stores the actual byte count, checkpoint and task revisions, memory IDs and revisions, code generation, paths and omission metadata. Desktop inspection of a past receipt reconstructs current references from the graph. It avoids keeping an extra copy of the provider prompt. On returning to a native provider conversation, a matching destination digest permits revision-aware delta selection. A fresh conversation receives available context again. The existing provider conversation resumption remains in charge.

The project controls retained checkpoints and transfer history. Old unreferenced snapshots are removed within configured retention and owner caps. Checkpoints still referenced by retained transfers remain inspectable. Project memory deletion removes its own records. Handover receipts retain historical identifiers, and current preview and delivery resolve only present, active memory.

## Provider coverage

| Capability | Implementation and verification |
| --- | --- |
| Manual Claude Code and Codex switch | Existing writer lifecycle, package on the next prompt and native receipt hooks. Controlled replay and MCP/dynamic tool tests use the production bridge or adapters. |
| Same-provider account transfer | Existing transcript transfer remains preferred. The handover supplement applies to a summary fallback. The account regression suite exercises native transfer behavior. |
| Usage limit | Explicit fallback order, known-quota gating and durable per-task cap. Normal reset and account options have precedence. Authentication failure and speculative provider health do not trigger a cross-provider transition. |
| Delegation | Parent keeps ownership. Same-worktree children can receive bounded parent requirements. A separate lane receives context scoped to its own checkout. A saved child report contributes a bounded observation. |
| Resume and restart | Native provider conversations still resume. Verified delivery uses provider-specific confirmation. An unfinished offer remains inspectable with uncertain status. |
| OpenCode | Structured prompt uses the existing ACP channel. Native checkpoint and inspection tools require an authenticated, scoped MCP transport and remain outstanding. |

The existing CLI integrations drive live provider calls. An existing Codex thread retains the dynamic tool list supplied when it was created. Updated tools are available to newly created threads. Claude Code was signed out in the test environment. Codex reported a login locally, and an actual provider request rejected its credential. OpenCode's executable was absent. Authenticated Phase 3 behavior remains unverified.

## Reproduce

```sh
pnpm typecheck
pnpm handover:demo
TEMP=/tmp pnpm exec vitest run tests/intelligence tests/agent-switch.test.ts tests/moves-stable.test.ts tests/web-desk.test.ts
pnpm build
pnpm exec tsx scripts/handover-ui-smoke.ts
pnpm handover:benchmark 250
pnpm handover:benchmark --repo .
pnpm desktop:build
pnpm exec electron-builder --linux dir --publish never --config.directories.output=release-intelligence
xvfb-run -a node scripts/intelligence-desktop-smoke.mjs release-intelligence/linux-unpacked/devpilot
```

The deterministic demo uses real Git, test commands, the TypeScript compiler and RelateDB. It simulates a refusal with controlled Claude/Codex identities and exercises Devpilot's switch and submission path. The final replay produced 602 bytes of legacy text and 4,056 bytes of structured context on the same recorded task. The structured packet recovered one additional architectural decision through the graph, included one passing and one failing execution, and received exactly one acceptance across restart and a follow-up prompt. It measured about 166 ms for preview and 325 ms from submitting the continuation to observing the receipt. No live token consumption or task success comparison was measured.

The synthetic and real-checkout measurements include checkpoint latency, provider receipt timing, resumed-leg deltas, contention and omissions. [Performance measurements](HANDOVER-BENCHMARK.md)

For a signed-in demonstration, open a project with an authentication controller, session service and tests. Index it and save an authentication contract decision in an earlier session with a linked relevant file. Start a different Claude conversation to implement token refresh, leave an integration todo open, and run a test. Switch to Codex and ask it to continue through the existing composer. Inspect the past decision, its evidence path and the receipt. Keep usage-limit simulation labeled when showing the deterministic replay.

Work-item revisions, exclusive provider ownership, scoped workspace identifiers, observed activity and evidence paths create the inputs for a future conflict detector. The current implementation confines itself to continuity and provenance. It operates across provider conversations of one Devpilot session, with separately recorded delegated contributions. Transferring the active owner to an arbitrary unrelated Devpilot chat remains outside the current workflow.

## Implementation map

| Area | Files |
| --- | --- |
| Shared contracts | `shared/handover.ts`, `shared/protocol.ts` |
| Task, scope and provider envelope | `server/intelligence/handover-service.ts`, `handover-capture.ts`, `handover-package.ts` |
| Workspace inspection | `server/intelligence/handover-workspace.ts`, `code-git.ts` |
| Graph and migration | `server/intelligence/handover-graph.ts`, `graph.ts`, `schema.ts` |
| Switch, account, limits and delegation | `server/app.ts`, `server/core/sub-agent.ts`, `state-recovery.ts` |
| Desktop and agent tools | `server/services/intelligence.ts`, `server/providers/knowledge-tool.ts`, `src/features/knowledge/HandoverPanel.tsx` |
| Replay, UI, package and performance | `scripts/handover-demo.ts`, `handover-ui-smoke.ts`, `intelligence-desktop-smoke.mjs`, `handover-benchmark.ts` |
