# Verification and measurements

## Learning from past failures

The Phase 3 checkpoint passed all 137 selected tests before the migration. The final Phase 5 focused run passed 142. It covers normalization, recurrence, reopening, verification evidence, cross-project and worktree isolation, deletion replay, read-only sessions and paired-client restrictions. The controlled replay runs actual failing and passing test commands, rejects an unrelated pass as verification, and finds a historical episode via a code symbol after opening the project independently. The browser smoke uses built application assets and verifies enablement, evidence inspection, diagnosis correction and deletion through the real bridge. [Design and reproduction](FAILURE-LEARNING.md)

The Linux x64 Electron 45.3.2 package passed its RelateDB and compiler-placement smokes. A fourth desktop launch recovered a real failed check posted through the production Codex adapter with a controlled app-server transport. The sequence also exercised Phase 1 memory and Phase 2 same-size code edits, then accepted the restored Phase 3 handover once. The real-provider preflight found Claude signed out, the Codex credential rejected by a live request and OpenCode unavailable. Windows x64, macOS x64 and arm64, and Linux arm64 await native execution. GitHub rejected all five jobs before execution due to its account billing lock. [GitHub Actions run](https://github.com/mylife-as-miles/DevPilot/actions/runs/47706691619)

Warm exact lookup measured 36.80 ms p95 on a generated 250-file repository and 63.32 ms p95 on the DevPilot checkout. Related-file lookup measured 53.88 ms and 72.71 ms p95 respectively. The concurrent writer completed all 113 sampled writes across the two projects. [Benchmark workloads, tail latency and contention](FAILURE-LEARNING-BENCHMARK.md)

The final full run on application source `a2093a9` passed 5,160 tests in 433 files, with 29 skipped and 15 failures. Every failure matches the named Phase 3 baseline at `8709149`. All 114 intelligence tests passed. The first full run also had a Demo file-review timeout in `seen.test.ts`. That test passed unchanged both in isolation and in the final full rerun. [Regression baseline](REGRESSION.md)

```sh
TEMP=/tmp pnpm exec vitest run --maxWorkers=3 --reporter=json --outputFile=/tmp/devpilot-failure-regression.json
```

## Intelligent handover

The Phase 3 contribution baseline passed all 343 selected tests at `009e88e`. The final packed Linux x64 application used Electron 45.3.2 and RelateDB 1.5.0. It passed the native loader and compiler-placement smoke, then ran three independent desktop launches under Xvfb. The third launch recovered a prepared handover and its checkpoint, preserved Phase 1 and Phase 2 data, and accepted one structured packet through the production Codex adapter with a controlled app-server. The earlier launch captured a same-size working edit and distinguished it from observed Demo-agent edits. [Handover design and reproduction](HANDOVER.md)

The Chromium smoke used the production bridge, real Git and RelateDB, and controlled agents with native-shaped receipts. It verified policy opt-in, objective and constraints, checkpoint evidence, switch preview, restart, one accepted context on two sends, and cancellation. The controlled limit suite used actual account-selection and limit-decision paths with fresh readings from controlled providers. It covered manual default, same-provider priority, stale quota, scoped automatic continuation, limits on repetition, and Stop during destination startup checks.

Authenticated provider support remains unverified. Claude was signed out, a Codex provider request rejected its credential, and the OpenCode CLI was absent. The tested desktop smoke uses a controlled local app-server process. Other native platforms remain outstanding.

All 24 recorded transfers were accepted in the sparse and dense benchmark runs. Both datasets produced 10 resumed-leg deltas. Backend event-loop delay reached 34.8 ms p99 on the sparse fixture and 45.8 ms on DevPilot. [Benchmarks, contention, and omissions](HANDOVER-BENCHMARK.md)

The final full run on production source `ec31d1a` passed 5,155 tests across 432 files, with 29 skipped and 15 failures. All 15 failures match the named Phase 2 baseline. All 109 intelligence tests passed, including all 31 tests in the dedicated handover files. The first full run had one additional Demo queue failure. That test observed the second prompt in the timeline before its queue assertion, then passed both in isolation and in the unchanged full rerun.

```sh
TEMP=/tmp pnpm exec vitest run --maxWorkers=3
TEMP=/tmp pnpm exec vitest run tests/demo.test.ts -t 'holds a message sent during a turn'
```

## Production codebase intelligence

The production continuation starts from `2a15239` and retains Phase 1's checkpoint at `acda4c8`. The contribution baseline passed all 169 targeted tests before changes. The production tests cover schema 1 and 2 migration, staged generations, cancellation, partial coverage, shared file and symbol anchors, project and worktree isolation, path filtering after restart, scheduler pause and resume, case-specific semantic resolution and prompt delivery. [Codebase architecture and commands](CODEBASE.md)

The Linux x64 Electron 45.3.2 package passed the isolated native-resource smoke and the desktop restart smoke. It recovered a TypeScript-to-JavaScript call site and its linked memory, indexed a same-size and same-mtime worktree edit, and retained the original committed view. The Chromium smoke exercised real Git and RelateDB through Devpilot’s bridge, including history, evidence freshness, and the actual delivered code context.

The new developer command `pnpm codebase:demo` is a deterministic replay. It uses Claude and Codex session identities and the production tool dispatcher. Live authenticated provider behavior and native runs on Windows, macOS and Linux arm64 remain outstanding.

The native loader, production build, Linux package, both deterministic demos and the workflow syntax check passed. The Phase 2 benchmark reports complete coverage on generated repositories and partial semantic coverage on the Devpilot checkout. [Capacity, latency and shared-store contention](CODEBASE-BENCHMARK.md)

The full suite on source revision `325e526` ran 5,163 tests in 427 files. It passed 5,119, failed 15 and skipped 29. All 15 failures match named tests from the recorded Phase 1 baseline. Previously failing lane tests passed in this run. The Phase 2 regression check for a failing graph activation also passed and confirms that a graph activation error leaves provider window notifications operational. All 74 tests under `tests/intelligence` passed. The wider group including lanes, races, tracking, desktop permissions and window notifications passed 174 tests. [Baseline failures](REGRESSION.md)

The Codebase graph context was delivered and inspectable in Chromium. A run alongside the full regression suite skipped automatic graph context while the ordinary prompt and memory flow continued. The graph context path is best-effort and has a 230 ms deadline.

```sh
TEMP=/tmp pnpm exec vitest run --maxWorkers=3
pnpm typecheck
pnpm codebase:demo
```

## Phase 1 verification and baseline

### Reproduce the Phase 1 checks

```sh
pnpm typecheck
pnpm intelligence:smoke
pnpm intelligence:demo
pnpm exec vitest run tests/intelligence tests/track-tool.test.ts
pnpm desktop:build
pnpm exec tsx scripts/intelligence-ui-smoke.ts
pnpm exec tsx scripts/intelligence-benchmark.ts 250
```

The Chromium smoke uses an isolated profile and the standalone server with bundled assets. Set `DEVPILOT_CHROMIUM` to the local browser executable if needed. The packaged smoke takes the actual packaged Electron executable path and runs two independent native workers using the packaged resources.

```sh
node scripts/intelligence-electron-smoke.mjs release-intelligence/linux-unpacked/devpilot
xvfb-run -a node scripts/intelligence-desktop-smoke.mjs release-intelligence/linux-unpacked/devpilot
```

The native smoke created a parameterized graph, committed a relationship, rolled back a separate write, exited, reopened and queried the same store. Graph tests verified migration on reopen, evidence merging, file-to-task-to-decision traversal, tombstones, corrections, branch and worktree isolation, independent clones, in-volume relocation and competing writer handling. The invalid-store test preserved the original bytes and let normal prompt preparation continue.

The adapter tests execute Claude's actual registered MCP handlers and Codex's actual dynamic tool request handler with controlled transport responses. Both write to real RelateDB. The Codex test also captures the provider-bound prompt from an independent Devpilot session and checks that the rendered user card retains the original text. The Chromium smoke verifies the Context rail's enablement, empty state, creation, provenance, filtering, archive, deletion and disablement.

The final focused run passed 83 tests. It includes the knowledge worker, provider paths, delegation, remote permission checks and timeline privacy. The timeline tests write a session file and verify that built-in knowledge payloads stay outside it while unrelated calls preserve their data.

The Linux x64 bundle and unpacked package were built with Electron 45.3.2. An isolated copy of the packaged resources loaded its own native libraries, stored a graph, exited and retrieved it after a second launch. The full packaged application also created and searched a memory through its real bridge after a GUI restart under Xvfb with the app's sandbox settings. The standalone application and Context rail were exercised in Chromium. The Windows x64, macOS x64 and arm64, and Linux arm64 jobs are configured in `intelligence.yml` for native and packaged smoke verification.

The feature branch triggered the five-job matrix. GitHub rejected the jobs before checkout because the account was locked due to a billing issue. The workflow passed actionlint locally. Windows x64, macOS x64 and arm64, and Linux arm64 still need native execution. [GitHub Actions run](https://github.com/mylife-as-miles/DevPilot/actions/runs/47611475569)

### Provider evidence

| Provider | Native search and evidence | Native writes | Automatic context | Verification |
| --- | --- | --- | --- | --- |
| Claude Code | SDK MCP | SDK MCP | Personal input and delegated task | Registered MCP handlers executed with real storage. Live sign-in unavailable. |
| Codex | Dynamic tool RPC | Dynamic tool RPC | Personal input and delegated task | Dynamic RPC handler and provider-bound prompt verified with real storage. Live attempt reached the CLI and failed on token refresh. |
| OpenCode | ACP prompt context | Future adapter work | Personal input | Adapter prompt delivery and original message preservation verified with a mocked ACP transport. OpenCode binary unavailable for live verification. |

The controlled replay preserved one Claude memory for Codex and two active memories for the later Claude session. The context blocks measured 677 and 1,022 bytes in the initial run. The disabled replay delivered 0 bytes. Token counts were not available for the replay.

A [live adapter smoke](DEMO.md#live-adapter-smoke) checks both transfer directions and separates sign-in failures from graph and tool failures. The preflight reported that Claude Code was signed out in the Cloud test environment. Codex's local login status reported a session. The earlier adapter attempt failed on token refresh, and a fresh standalone provider request also failed authentication. Bidirectional live verification remains open.

### Regression baseline

Before changes, the six targeted provider, synthetic-message and remote permission suites passed 356 tests. The final full run with `TEMP=/tmp` passed 5,045 tests, failed 30 and skipped 29. The 30 failures matched the original checkout test for test. These tests cover platform-dependent paths, console availability, worktrees, locale, filesystem timing and an upstream historical revision absent from this repository's fresh Git history.

[Baseline failure investigation](REGRESSION.md)

### Initial local benchmark

Linux x64 Cloud environment with four available CPUs on AMD EPYC 9V74. The workload contains 250 synthetic project facts with file links, 25 warm searches and 25 fresh-session preparations in a non-Git folder. Latencies include the asynchronous backend, worker IPC and any identity resolution for that folder.

| Metric | Measured |
| --- | --- |
| Cold enable, native open and schema | 412.56 ms |
| Memory write p50 / p95 | 12.20 / 42.96 ms |
| Graph search p50 / p95 | 4.47 / 49.74 ms |
| Prompt preparation p50 / p95 | 6.49 / 16.46 ms |
| Context packing p95 | 0.24 ms |
| Bridge event-loop delay p99 / peak | 39.78 / 72.94 ms |
| Bridge RSS | 70.25 MiB |
| RelateDB owner RSS | 75.39 MiB |
| Bridge CPU during the run | 2,091.11 ms |
| Owner CPU average during the run | 46.9% of one CPU |

The event-loop monitor samples every 10 ms. The benchmark is a local workload measurement. Heavy parallel work, cold owners and Git metadata discovery can change these numbers.

The same benchmark with 1,000 memories measured 159.45 ms cold enable, 16.92 ms write p95, 4.55 ms search p95 and 6.81 ms preparation p95. The bridge and owner used 91.94 MiB and 90.08 MiB RSS respectively. The bridge event-loop delay was 13.05 ms p99 and 61.83 ms peak. The owner averaged 44.9% of one CPU during the workload.

A separate 250-memory run concurrent with regression tests measured 82.56 ms search p95 and a 172.23 ms peak bridge event-loop delay. The measurements show scheduling variation on the shared host and should not be read as a scaling curve.

[Controlled matched-workload benchmark](BENCHMARK.md)
