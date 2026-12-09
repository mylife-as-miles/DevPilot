# Notes: capture-relate

Every `relate-*` shot of `SHOTS.md`, plus `relate-memory-save`, made by one script against the real app.

## Run again

From the repository root (the browser groups take the heavy lock themselves, a few minutes at a time):

    node_modules/.bin/tsx apps/launch-film/scripts/capture/relate-capture.ts

- `--only relate-memory,relate-failures`: capture only these. The whole story is still seeded first (about two
  minutes without lock waits), and the manifest keeps the other entries.
- `--keep`: keep the run's folder (`<scratch>/capture-relate/run`: home, project, profile) for a look afterwards.
- `--rebuild`: build the UI again (`vite build` under the lock into `<scratch>/capture-relate/dist`); otherwise the
  build there is reused.
- `RELATE_SCALE=1.5`: device scale for a slower machine; the manifest records the real `scale`.

Everything lives in `/tmp/claude-0/s/651551482268/scratchpad/capture-relate/` (HOME, `SABLE_HOME`,
`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, TMPDIR, the browser profile); `SABLE_NO_GITHUB=1`, `TZ=America/Los_Angeles`. The run
folder is removed at the end unless `--keep`. The script stops the bridge and every browser it starts.

## What is real and what is staged

Real, the app's own code on a real store:

- The bridge (`server/serve.ts`, `server/bridge.ts`) serving the built UI, with RelateDB under the temporary
  `SABLE_HOME`. Every memory, the delivery, the codebase graph, the failure episode with its verified attempt, the
  task, its checkpoint and the transfer package are written and read by the app's own services, through its own
  RPC methods and its own knowledge tools (`ctx.knowledge`, the same dispatch the real agents' MCP tools use).
- The project: `checkout`, a small TypeScript service in a git repository (`relate-fixture.ts`). The failing and
  the passing test are real `node --test` runs in that folder; the failure is captured from the real exit code and
  output, and the fix is verified by the later passing run, as the failure service requires.
- The panels, the timeline, the explorer, the search: the built UI in Chromium at 1440x900, device scale 2.

The titles follow the website's project-memory path (`apps/landing`, `#project-memory`) and the graph scenes
(`src/kit/relate-world.ts`): the task that touched `checkout.ts` is the chat "Update the checkout response", and the
decision recorded during it is "Keep total and currency for older clients". In RelateDB the decision is linked to
`checkout.ts` and `v1.ts` as its affected files. The store has no `MODIFIED` edge from that task to the file: observed
edits reach RelateDB only through the turn observation (`intelligence.policy` capture), which the rig turns off so that
Project memory lists only the agents' own memories. The edit itself is real (the chat shows it, git has it).

Staged:

- The agents. No real Claude Code or Codex turn is started (they cost the owner's quota). Two Demo providers are
  dressed as `claude` and `codex` (ids, names, marks), and each turn is scripted: its words, which files it reads
  and edits, which knowledge tools it calls with what. The models are the Demo's ("Demo Large" and its kin), so no
  Claude model identifier is on screen; the script refuses to save a frame that shows one.
- The accounts are the Demo's made-up people. The git author is "Demo".

The story, in the order the script seeds it:

1. "Update the checkout response" (Claude Code): reads `src/checkout.ts` and `src/legacy/v1.ts`, marks `total` and
   `currency` in `src/checkout.ts` as read by the old app (a one-line comment), saves the architectural decision
   "Keep total and currency for older clients" (they stay at the top level for the mobile app before 4.0) and the
   convention "Money stays in whole cents".
2. "Add discount codes to checkout" (Codex, a new chat): Project memory delivers the decision with the first
   message. Codex adds `discountFor`, the test "a 15% code rounds the discount to whole cents" fails (a real run),
   then it looks up earlier failures, proposes rounding first, fixes it, the test passes and verifies the attempt,
   and it saves the rule "Round the discount first". Commit "Add discount codes".
3. The codebase graph is built over the committed project.
4. "A code for large orders" (Claude Code, a new chat): it finds Codex's verified episode by the failing test's file,
   reads what fixed it and plans the next code on top of it.
5. "Discounts in the mobile checkout" (Claude Code, handover on): the first message becomes the task, Claude Code
   changes `src/legacy/v1.ts`, runs the tests, keeps its todos and saves a checkpoint; a requirement is added to the
   task; the chat switches to Codex, the transfer is prepared and inspected, and Codex continues from it.

## Shots

All at 1440x900 CSS pixels, device scale 2: stills 2880x1800 PNG, sequences 2880x1800 JPEG q90 at 30 fps, resampled
by the screencast's own timestamps (each output frame is the last painted frame at or before its tick; the page paints
about 15 to 45 frames a second on this machine, so a held frame now and then is the capture, not the app). Chromium
runs with `--force-device-scale-factor` as well as the emulated scale: with emulation alone the screencast sends
frames in CSS pixels (1440x900). Regions are measured with `getBoundingClientRect()` and clipped to the viewport. The
side panel is widened to 540 px.

SHOT_TABLE

## Changed from the list, and why

- `relate-memory-save` is extra: Claude Code's turn saving the decision and the row arriving in Project memory.
- `relate-memory`: the decision's detail shows its session, agent, time, affected files and evidence. The evidence
  rows name the session by its id, as the panel does.
- `relate-failures-search`: the search finds the one episode the project has; before the search the list already
  shows it as the recent episode, so the sequence shows the search narrowing to it and its detail opening, not a list
  filling from nothing.
- `relate-handover`: the task's revision is 2 and the checkpoint's 1 (a requirement was added after the
  checkpoint), which is what the panel says of a task that moved on after its checkpoint.
- No mouse pointer is drawn in headless frames. A click shows only by its effect; `relate-enable` gives the button's
  region so a pointer can be drawn over it in the film if wanted.

## Known

- Times on screen are the capture's own (Los Angeles time of the run).
- The codebase graph counts the fixture's files and symbols; the counts are small because the project is.
