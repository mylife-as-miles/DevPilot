# Handover performance and packaged verification

Measured on Linux x64 with four available AMD EPYC 9V74 CPUs, Node.js 24.22.3, Git 2.56.1 and RelateDB 1.5.0. The benchmark ran against `ec31d1a51d3fd48e3099c979529fdfdf51b1c7f4`. The sparse fixture creates 250 small TypeScript files with a chain of imports and calls. The DevPilot dataset uses a temporary local clone of the committed checkout. Both runs build the committed code graph before timing the handover flow.

```sh
pnpm handover:benchmark 250
pnpm handover:benchmark --repo .
pnpm handover:demo
```

The benchmark alternates 12 manual switches between controlled Claude Code and Codex sessions. It times the explicit checkpoint RPC, a preview that groups workspace inspection, graph lookup and manifest assembly, the existing switch RPC, and a personal prompt through to the persisted acceptance receipt. The receive time includes structured serialization and polling. A separate session performs memory reads concurrently. The text-only timing runs the existing summary formatter over the unread range for the incoming provider leg. Store sizes were collected after shutdown both before and after the timed workload. The sample captures the local App backend and database owner. Live-model latency and Electron rendering use separate workloads.

## Sparse and dense graphs

The generated graph contained 250 files, 250 symbols and 498 relationships with complete coverage. The DevPilot checkout contained 1,206 files, 67,640 symbols and 168,085 relationships with partial semantic coverage.

Values are p50 / p95 / p99 in milliseconds. Twelve observations place p95 and p99 at the same rank for the switch workload.

| Operation | Generated 250 | DevPilot checkout |
| --- | ---: | ---: |
| Manual checkpoint RPC | 299.88 / 592.85 / 592.85 | 342.36 / 454.40 / 454.40 |
| Preview, including retrieval and assembly | 278.25 / 353.94 / 353.94 | 337.17 / 578.67 / 578.67 |
| Existing provider switch RPC | 38.69 / 55.78 / 55.78 | 31.94 / 81.52 / 81.52 |
| Prompt submission through receipt | 293.54 / 559.47 / 559.47 | 357.62 / 570.89 / 570.89 |
| Existing text summary formatter | 0.16 / 0.76 / 0.76 | 0.10 / 0.66 / 0.66 |
| Memory search before switching | 13.28 / 21.37 / 35.09 | 15.97 / 31.17 / 32.42 |
| Memory search during switching | 17.99 / 66.28 / 219.11 | 16.86 / 77.44 / 300.03 |

| Coverage and contention | Generated 250 | DevPilot checkout |
| --- | ---: | ---: |
| Confirmed structured transfers | 12 / 12 | 12 / 12 |
| Accepted native-leg deltas | 10 | 10 |
| Median text / structured bytes | 304 / 1,572 | 304 / 1,899 |
| Previews with workspace verification omitted | 10 | 12 |
| Previews with optional code lookup omitted | 0 | 1 |
| Previews with optional memory lookup omitted | 0 | 1 |
| Concurrent memory reads / errors | 158 / 0 | 179 / 0 |
| Backend event-loop delay p99 | 34.80 ms | 45.84 ms |
| Physical store before / after shutdown | 239,458 / 252,155 bytes | 86,358,001 / 39,933,981 bytes |

Checkpoint medians exceeded the 200 ms target. The dense preview median exceeded 300 ms. Both submit-and-receipt p95 values were below 750 ms. The preview reports skipped optional lookups explicitly. The workspace deadline frequently left freshness unverified during contention, while the receipt still captured each accepted bounded packet. Storage includes the shared graph, owner checkpointing and database log files. The physical size swing in the dense run makes it unsuitable for estimating the incremental storage cost of handover records.

## Controlled provider comparison

The authentication replay runs a local unit test and integration test against the fixture and records their actual exit codes. A simulated provider limit leaves the original task incomplete. The graph follows `Checkpoint → File ← Task → Memory → Evidence` and retrieves an older architectural decision. The local text formatter produced 602 bytes and omitted that decision. The accepted structured packet was 4,057 bytes and included the decision, one observed passing command and one observed failing command, source provenance and outstanding work. Those passing and failing results occurred in the fixture tests. The providers in this replay are controlled, and the run has no measurements of native model quality, token usage or coding time.

## Linux x64 package

The production Electron 45.3.2 build and native RelateDB persistence smoke passed. The TypeScript compiler remains outside the app archive in its isolated worker. The desktop smoke opens three packaged application processes under Xvfb. It saves project memory and a code graph, detects a real same-size worktree change, checkpoints the changed workspace, stages a provider switch and exits. The final process retrieves the same task, checkpoint and transfer IDs, delivers one structured packet through the real Codex adapter backed by a controlled local app-server, inspects the persisted receipt, and sends a second prompt to the same thread. The fixture observed the structured transfer ID once across both prompts. [Package reproduction instructions](HANDOVER.md)
