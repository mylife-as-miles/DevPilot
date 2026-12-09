# Learning from past failures

DevPilot keeps engineering experience in the existing project RelateDB store. A local agent can recover a previous failed approach and the observed check that passed after a later attempt. The stored evidence is available across provider conversations and application restarts in the same project, branch and worktree.

## Use it

1. Open **Context → Engineering experience** in a local coding session and enable failure learning. Settled command capture is enabled with the feature. Automatic advisories have a separate opt-in.
2. Run a supported check through the agent's existing tools. Open an episode to see observations, attempts, provenance and the original exit code. Search by a diagnostic or a project-relative file. Codebase graph file and symbol views can also look up related episodes.
3. Ask the agent to propose an attempt against the episode before making the change. After rerunning the relevant check, the agent can link the observed result by its timeline item or observation ID. An unrelated success leaves the episode unverified.
4. Use **Correct diagnosis**, **Confirm resolution**, **Dispute**, **Archive** or **Delete episode** to manage the history. **Clear project experience** applies across the project's worktrees after confirmation.

When advisories are enabled, an exact recent symptom or a task or file association can contribute a small historical advisory to a later local prompt. The recipient sees its provenance and applicability. A manual provider handover can include unresolved task episodes and related experience within the existing prompt budget. The Context panel displays an advisory after the provider's existing acceptance callback. It describes delivery, with no outcome attributed to that delivery.

## Evidence and applicability

- Automatic capture accepts settled foreground Bash outcomes with an explicit exit code and a supported simple test, type check, build, install, packaging or Git invocation. Provider errors, missing exit codes, background steps, permission refusals and cancelled commands are outside automatic capture. Structured patterns distinguish TypeScript diagnostics, named test failures, several module and native loader errors, and Git conflicts. A safe generic category remains available when a recognized command exits without a supported diagnostic.
- Version 1 fingerprints hash the diagnostic category and a short normalized signature. Normalization removes volatile paths, timestamps, run IDs and process numbers. It retains relevant codes, supported package identifiers and test names. A matching signature identifies a repeated symptom. Different underlying causes can share one symptom.
- Separate writable agent tools can record a bounded hypothesis as an agent-reported observation or propose an attempt. Only a later observed run from the attempt's session, using the same invocation and compatible recorded environment, can verify it. Test verification also requires a recognized passing-test result in the command output. A zero-test run or an exit without sufficient test evidence leaves the attempt inconclusive. A newer failure blocks or reopens verification based on the time of the passing check, including when the failure arrives late. A failed comparable run records a failed attempt. User confirmation is represented separately.
- The host platform, architecture and DevPilot Node major are environment labels. Capture hashes bounded declarative inputs such as package manifests, known lockfiles and the command directory's `tsconfig.json` when they are safely readable. The graph compares that fingerprint when present. Full toolchain, environment variables, dependency installation state, flaky-test attribution and arbitrary command semantics are outside this evidence model.
- A successful check establishes its own observed result. The recorded commit and relevant files provide provenance. A commit match leaves open the possibility of dirty source changes. A changed revision and incompatible configuration are labeled during retrieval. Within an episode, a later failure reopens the case. Across sessions, a new occurrence of a previously resolved symptom can link to its predecessor.

## Architecture

```mermaid
flowchart LR
  Runtime["Local settled command event"] --> Capture["Normalize and scope the observation"]
  Capture --> Graph[("Project RelateDB owner")]
  Graph --> Search["Exact fingerprint, file, task and code graph lookups"]
  Search --> Agent["Claude and Codex tools, bounded local advisories"]
  Search --> UI["Context panel and codebase explorer"]
  Evidence["Later comparable check"] --> Graph
```

Schema 5 adds `FailureSignature`, `FailureEpisode`, `FailureObservation`, `ResolutionAttempt`, `FailureRetired` and `FailureFence`. The existing owner serializes reads and runs writes in its existing transaction boundary. Uniqueness constraints protect stable identifiers. Fingerprint lookups start at the signature's unique index. Episode scope and command evidence fields have indexes. A project holds up to 300 episodes, with up to 64 observations and 20 attempts per episode. A full store requires removing an episode before opening a new one. Resource limits and timeouts leave normal provider work available.

Observed command IDs are derived from project, session and timeline item identity. Episodes group a signature, known command, environment and work item or session in the trusted scope. A successful check can be linked to an earlier episode from a different session through a scoped attempt. Graph edges retain file, work item, commit, originating session and verification references. Symbol retrieval follows the currently published committed generation to a shared file anchor. Related-file lookups can also follow a committed direct import.

Examples from the production query paths use bound values.

```cypher
MATCH (:FailureSignature {id:$fingerprint})<-[:MATCHES_SIGNATURE]-(e:FailureEpisode)
WHERE e.scope=$scopeKey AND NOT e.state IN ['archived','disputed']
RETURN DISTINCT e.payload AS payload, e.updatedAt AS at
ORDER BY at DESC LIMIT $limit
```

```cypher
MATCH (v:SemanticView {id:$view})
MATCH (g:SemanticGeneration {commit:$commit, state:'published'}) WHERE v.active=g.id
WITH g
MATCH (g)-[:HAS_SEMANTIC_ENTRY]->(entry:SemanticEntry)-[:USES_ARTIFACT]->(:SemanticArtifact)
      -[:DECLARES_SEMANTIC]->(:SemanticDeclaration)-[:REPRESENTS]->(:SemanticIdentity {id:$symbol})
MATCH (entry)-[:ANCHORS_FILE]->(:File)<-[:AFFECTS_FILE]-(e:FailureEpisode)
WHERE e.scope=$scopeKey AND NOT e.state IN ['archived','disputed']
RETURN DISTINCT e.payload AS payload, e.updatedAt AS at
ORDER BY at DESC LIMIT $limit
```

| Provider | Search, inspection and reports | Automatic advisory delivery | Phase 5 verification |
| --- | --- | --- | --- |
| Claude Code | Shared MCP definitions | Existing local prompt path | Controlled replay through the shared dispatcher. Claude was signed out. |
| Codex | App-server dynamic tools. Newly created native threads get the updated list. | Existing local prompt path | Controlled replay and packaged capture through the production native adapter and controlled app-server. A live request rejected the credential. |
| OpenCode | Native failure tools unavailable in the current ACP integration | Existing ACP prompt path | Live verification outstanding. The executable was absent. |

[Verification and measurements](TESTING.md#learning-from-past-failures)

## Privacy and deletion

The experience store retains concise diagnostic metadata, references and categorical outcomes. Raw logs, command arguments, credentials, environment values, source bodies and private provider reasoning stay outside this store. Diagnostic text is filtered before hashing or storage. Redaction is best-effort. Paired web and phone clients have no failure-history RPC access. Agent writes use the existing local and read-only checks. Advisory content is escaped as untrusted supplemental data. Historical resolutions provide no permission to execute a command or apply a change.

Deleting an episode removes its observations and attempts and leaves content-free observation IDs to stop replay. Linked verification is invalidated when supporting evidence is removed. Clearing project experience uses a durable timestamp fence. Phase 1 memory, Phase 2 code and Phase 3 handover records keep their own lifecycles. Failure advisories are rebuilt at send time, and the app holds only the latest accepted advisory for local inspection in memory. Native provider transcripts, existing command history and backups can retain previously collected data. Deletion is logical.

Phase 4 has no implementation at the verified checkpoint. Confirmed coordination outcomes can later pass through the same observation boundary. The current implementation never derives an actual failure from a conflict prediction. Phase 6 can use explicitly linked, independently verified outcomes and environmental applicability as input to routing evaluation. Provider quota, consent and transport interruptions are kept outside engineering outcome data.

## Coverage limits

Current advisories arrive on the next eligible local prompt. They use exact symptoms, named files or the active handover task. Native tool retrieval also supports bounded lexical lookup, committed symbols and direct imports. Experience follows the branch and worktree boundary, including during handover. There is no automatic branch promotion, automatic fix execution, full dependency or CI log ingestion, fuzzy root-cause diagnosis, or validated flaky-test detector. Available provider metadata varies by adapter. Failure capture can skip readings without sufficiently clear exit evidence or when the bounded queue is full. The UI shows only the latest accepted advisory, tied to its revision, provider leg and workspace.

## Reproduce

```sh
pnpm typecheck
pnpm failures:demo
pnpm failures:benchmark
pnpm failures:benchmark --repo .
TEMP=/tmp pnpm exec vitest run tests/intelligence tests/web-desk.test.ts
pnpm build
DEVPILOT_FAILURE_SCREENSHOT=/tmp/devpilot-engineering-experience.png pnpm exec tsx scripts/failures-ui-smoke.ts
pnpm desktop:build
pnpm exec electron-builder --linux dir --publish never --config.directories.output=release-intelligence
xvfb-run -a node scripts/intelligence-desktop-smoke.mjs release-intelligence/linux-unpacked/devpilot
```

The deterministic replay uses controlled Claude and Codex identities, real Git, real local test commands and real RelateDB. It checks failure, an unsuccessful attempt, an unrelated passing command that cannot verify a resolution, a later comparable pass, persistence and recurrence after restart. A declaration query recovers the original episode even though the diagnostic has no file name. The replay measures context bytes and lookup time. Live-provider efficiency and coding quality require authenticated runs.

[Measured replay and shared-database performance](FAILURE-LEARNING-BENCHMARK.md)
