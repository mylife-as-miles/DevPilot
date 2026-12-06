# Phase 1 regression triage

The Phase 1 freeze run passed 5,045 tests, failed 30 and skipped 29 on Linux x64 with Node.js 24.22.3, Git 2.56.1, UTC and an en-US ICU default locale. A rerun of the affected suites at upstream Sable revision `029c7884b60947054e07e49691fa49f7d688778a` passed 316, failed 30 and skipped 3. Joining both Vitest JSON reports by test file basename and full assertion name gives 30 matches, with zero failures unique to either report.

The largest reproducible product issue affects Linux Git lanes. Devpilot shares dependencies by linking `node_modules` from the base checkout, but Git's common `node_modules/` rule excludes a directory and leaves the resulting POSIX symlink untracked. This makes fresh lanes look dirty and can block landing. In a disposable worktree, `git add -A` staged the link and a direct `git merge --ff-only` replaced the base checkout's installed dependencies with a self-referential link. The Phase 1 investigation left product code and assertions intact.

| Affected test file | Failures | Cause and impact |
| --- | ---: | --- |
| `lanes.test.ts` | 15 | Linux lane behavior. A default rerun again passed 22 and failed 15. A per-process Git exclude matching the symlink made all 37 pass. The default rerun also reported `ELOOP` on a Git command after merging a branch that staged the symlink. The direct Git control reproduced the symlink loop, and its subsequent branch switch succeeded. |
| `composer-recovery.test.ts` | 4 | Node test environment. Node 24 exposes `navigator.locks`. The draft owner holds its lock until browser window destruction. The tests simulate a reload with module resets while keeping the same process and lock alive. All five tests passed when the Node global was disabled. The test with its own browser-lock stub still exercised lock ownership. |
| `contain.test.ts` | 3 | Containment test setup. The assertions expect the fallback filesystem walk's retry, refusal on repeated directory changes and timestamp-settling delay. The fixture selects the normal `/proc/self/fd` strategy on Linux, where containment checks the opened handle's path. All three passed when a scratch copy selected `walk`. The separate Linux handle-path test passed under the Linux default. |
| `chat-markdown.test.ts` | 2 | Foreign path fixture. Both expect `relay-api` from the Windows-style `C:\work\relay-api` path. Linux `path.basename` keeps the whole string. All nine tests passed when a scratch copy supplied matching native paths for the session folder and its edited files. Foreign-platform `cwd` metadata could expose an absolute path in an exported chat. Cross-platform import was outside this investigation. |
| `crash-recovery.test.ts` | 1 | Missing history. Both checkouts fail `git show 5b51fd3b14600f0fbc428080fac5f685a8852135:server/core/session-file.ts`. The compatibility assertion never runs. Devpilot's fresh import lacks the upstream revision and the upstream comparison checkout is shallow. |
| `customize-phone.test.ts` | 1 | Windows casing fixture. Uppercasing an absolute temp path produces `/TMP/...` on this Linux host. `mkdirSync` fails before the uppercase-path RPC is called. All three tests passed in a scratch copy that omitted the case-insensitive alias and retained the native path and symlink checks. |
| `limit-background.test.ts` | 1 | Timezone fixture. The provider notice says `6pm (Europe/Berlin)`. The assertion uses the host-local `Date.getHours()` and saw 17 in UTC for the December run. The target assertion passed with `TZ=Europe/Berlin`. |
| `limit-reset-console.test.ts` | 1 | Windows console fixture. An uppercase `.CMD` from `PATHEXT` is used to look for a lowercase `tool.cmd` on a case-sensitive filesystem. All 22 tests passed in a scratch copy with matching extension case. This control exercises lookup on Linux. Actual console launching requires Windows. |
| `web-settings.test.ts` | 1 | Locale fixture. The application follows the system clock style. The test expects `09:35` from a 24-hour formatter and the en-US host produces `9:35 AM`. All 14 tests passed with the en-GB locale. |
| `web-tailscale.test.ts` | 1 | Windows-only feature fixture. The test expects the Windows missing-CLI message. A direct probe of the production message selector returned the Windows-only feature message for Linux and the missing-CLI message for Windows. |

## Reproduce the controlled checks

Run from the repository root on a Linux host with Node.js 24. The Git exclude is scoped to the command and serves only to diagnose the lane failures.

```sh
export TEMP=/tmp
pnpm exec vitest run --maxWorkers=1 tests/lanes.test.ts
exclude=$(mktemp)
printf 'node_modules\n' > "$exclude"
GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.excludesFile GIT_CONFIG_VALUE_0="$exclude" \
  pnpm exec vitest run --maxWorkers=1 tests/lanes.test.ts
rm "$exclude"
NODE_OPTIONS=--no-experimental-global-navigator \
  pnpm exec vitest run --maxWorkers=1 tests/composer-recovery.test.ts
LC_ALL=en_GB.UTF-8 LANG=en_GB.UTF-8 \
  pnpm exec vitest run --maxWorkers=1 tests/web-settings.test.ts
TZ=Europe/Berlin pnpm exec vitest run --maxWorkers=1 tests/limit-background.test.ts \
  -t 'a turn cut mid-work by the limit'
```

For the containment control, use a scratch checkout with dependencies available. Set `CONTAIN.how = 'walk'` in the test fixture's `beforeEach` and select the three walk-specific cases.

```sh
TEMP=/tmp pnpm exec vitest run --maxWorkers=1 tests/contain.test.ts \
  -t 'a write in a folder on the way|a folder that keeps changing|a folder changed a moment ago'
```

The 30 matched assertions failed in both the upstream comparison and the freeze run. Controlled Vitest runs accounted for 28. Source-level probes accounted for the remaining two, which require Windows for the Tailscale assertion and the historical revision for the reader compatibility assertion. The comparison found no failure in the set that appeared in just one report. The Linux lane behavior warrants a separate product fix. The Markdown behavior warrants a fix if Devpilot accepts cross-platform session metadata.

## Lane hardening follow-up

The landing guard checks the lane snapshot and proposed result tree. It checks the resulting commit again before changing the base checkout, including when the result comes from a rebase or a fallback merge. A new lane shares an installed dependency directory only if Git ignores the link itself. With a directory-only ignore rule, the lane can install its own dependencies.

The regression run also found a timestamp issue in lane forecasts. The temporary Git index used for a forecast must retain the original index's timestamp. A newer timestamp can hide a same-size edit that Git detects with the original index. The regression fixture constructs that case and checks both the forecast and the untouched original index.
