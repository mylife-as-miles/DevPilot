# Notes: capture-app

What the app's footage is, how it was made, and what in it is not what a real person's screen would show.

## How to make it again

From the repository root, one group per run, each under the heavy lock (each is one to three minutes):

```
flock /tmp/claude-0/s/651551482268/scratchpad/heavy.lock node_modules/.bin/tsx apps/launch-film/scripts/capture/app-capture.ts main
flock /tmp/claude-0/s/651551482268/scratchpad/heavy.lock node_modules/.bin/tsx apps/launch-film/scripts/capture/app-montage.ts desk
flock /tmp/claude-0/s/651551482268/scratchpad/heavy.lock node_modules/.bin/tsx apps/launch-film/scripts/capture/app-montage.ts work
flock /tmp/claude-0/s/651551482268/scratchpad/heavy.lock node_modules/.bin/tsx apps/launch-film/scripts/capture/app-montage.ts lanes
flock /tmp/claude-0/s/651551482268/scratchpad/heavy.lock node_modules/.bin/tsx apps/launch-film/scripts/capture/app-montage.ts web
```

Each group starts from nothing: a fresh profile under `/tmp/claude-0/s/651551482268/scratchpad/capture-app/run/<group>/`
(`HOME`, `~/.sable`, `~/.claude`, `~/.codex` empty), the sample projects written and committed, the dev server
(Vite in middleware mode with the bridge attached, the same as `pnpm dev`) on its own port (5283 main, 5284 desk, 5285
work, 5286 lanes, 5287 web), headless Chrome at 1440x900 and device scale 2, and it closes all of it at the end.
Every footage file and every manifest entry is written again; contact sheets of each go to
`/tmp/claude-0/s/651551482268/scratchpad/capture-app/sheets/` and a DOM outline and screenshot of each moment to `.../look/`.

Files: `scripts/capture/rig.ts` (server, browser, regions, manifest, the sequence recorder, contact sheets),
`scripts/capture/app-lib.ts` (sample projects, seeded chats, page helpers), `app-capture.ts` (the app section),
`app-montage.ts` (the montage). Regions in `public/footage/app.manifest.json` are `getBoundingClientRect()` in CSS px,
clipped to the 1440x900 view, measured at the moment of the still (for a sequence, at the moment named in `about`).

Sequences are recorded with the DevTools screencast (JPEG q90 at scale 2, about 45 to 50 painted frames a second
while things move) and resampled to 30 fps by time: frame N is the newest painted frame at or before N/30 s.

## What is not what it seems

- **The agents are the Demo agent.** No real agent turn ran. The bridge's own Demo provider is registered twice, under
  the ids and names of Claude Code and Codex (the pattern the UI smokes use, `scripts/handover-ui-smoke.ts`
  `controlled`), so the sidebar, the composer and the cards show the Claude Code and Codex marks and words, while every
  turn, step, answer, limit and account is the Demo's scripted one. The models read "Demo Large", "Demo Deep", "Demo
  Fast", "Demo Mini": no Claude model identifier appears anywhere. The Codex stand-in's list is cut to Demo Deep and
  Demo Fast so the two agents do not show the same list. Decide whether the film may show the Demo under those marks
  (it is the product's real interface; the work it shows is scripted) or wants the Demo's own mark instead (one line in
  `rig.ts`, `standIn`).
- **The Demo writes its edits for real.** The Demo only writes files inside lanes; the rig lets it write in the chat's
  own folder too, with the same rule (only a file that is missing or still holds what the step started from), so the
  diffs, the "Worked" line's figures, the Changes tab, Commit and the pull request dialog read real files in a real
  repository (`~/code/relay-api`, the Demo's own sample codebase, committed first).
- **Scripted words that do not match their prompt.** The Demo picks a scenario by keyword and its texts are fixed, so a
  few answers are about something else than the prompt above them: in `app-m-navigator` every "Search the docs ..."
  answer is the same graceful-shutdown note, and in `app-m-triage` the "Retry policy page" chat asks which logging
  library to use.
- **The away report's clock.** `app-m-away`: the ledger the window keeps (`sable.away.v1`) was read from the page
  while every seeded chat was at rest, then, after real work in the chats, written back with only its `lastTouch`
  moved 7h 20m into the past, and the page reloaded. Every row is what really happened in between (turns finished, a
  chat waiting on a permission, files changed, work still running); only the length of the absence is made up.
  Reports and limit cards counted from events in between are not in it (the ledger was replaced), so no row says
  "report".
- **Customize.** `app-m-customize` writes a small stylesheet (`--shell` and `--sheet` in a warmer ink) to
  `~/.sable/custom/styles.css`, as the Customize chat's agent would; the app picks it up live. The Customize chat itself
  was not used: the Demo has no scenario for it.
- **Phone: the fallback.** The phone app's web build cannot be built here (`mobile/` has no packages installed and
  installing is not allowed), so `app-m-phone` is Settings › Phone with phone access on and a real one-time pairing
  code. The address shown is the sandbox's, 192.0.2.2 (a documentation range), and the code pairs nothing.
- **Pull requests stop at the dialog.** `app-m-pulls` shows "Create pull request" after the agent's work was committed
  from the Changes tab on a branch of the person's (made in the script with `git checkout -b`). The origin is a made-up
  address (`https://git.example.com/relay/relay-web.git`) and nothing was pushed. GitHub was not reachable and the
  server ran with `SABLE_NO_GITHUB=1`, so the pull request row with its checks ("Checks running", "2 of 5 failed")
  could not be shown honestly: the montage line "Pull requests and checks" is only half covered.
- **Usage's activity.** Settings › Usage's Activity card reads "No usage in the last 14 days.": it counts the agents'
  own transcripts, which the Demo does not write. `app-m-usage`'s `focus` is the Limits card only.
- **Accounts.** The extra accounts are the Demo's made-up people (labelled "Work" and "Side project" here) with the
  Demo's made-up limits; the default one's plan word reads "Demo".
- **Sub-agents across agents.** `app-m-subagents` is the Demo's `crew`: four agents, one of them handed to the other
  agent with `delegate_to_codex`. Its Codex child is labelled with the Demo's made-up model "GPT-6.2 Astra".
- **Tracked work** uses the Demo's single `tracked` job (a real sleeping Node process that writes a log), not the
  `night` scenario named in SHOTS.md: one job reads more clearly than two at once and the rows are the same.

- **Lanes are on for app-m-lanes.** Automatic lanes are the person's choice and off by default
  (`AppSettings.autoLanes`); the `lanes` group switches them on, as the person would in Settings, before the second
  chat in relay-api starts. Branch names carry the app's own prefix: `sable/session-expiry`,
  `sable/race-refactor-session-claude` (the lane mark in the header and the Changes tab read without it). If "sable"
  must not be seen, crop or blank those lines; the app has no setting for it.
- **The race runs one model twice.** Both columns read "Demo Large": the Demo has one default model for both stand-ins
  and their answers are the same scripted words (the `flagship` scenario), so the two columns read alike, which is the
  Demo's limit, not the feature's. `app-m-race` is mid-race (both working, "Run the test suite"), `app-m-race-end`
  both done with "Keep this one" under each.
- **Stop all chats counts what it stopped.** In `app-m-stopall` the toast says "Stopped 6 chats" and the strip "Resume
  all 5": the tracked job's chat ("Sign-in refresh fix") is counted but keeps its spinner, since Devpilot only watches
  a tracked process and never ends it. That is the app's behaviour as it is.
- **Until green ends fast.** The Demo fixes one file per round, so the loop goes failed, failed, passed in about ten
  seconds: `app-m-until` is round 2 at work (the strip above the composer reads "Round 2 of 5 · 3 failing"),
  `app-m-until-end` the three check rows and "Green after 3 rounds".
- **Before / after.** The page is the Demo's own little site (`server/providers/demo-site.ts`, served on a random
  local port, `localhost:NNNNN` in the dialog's title); Devpilot captured it before the first edit and after the
  turn for real. The heading and accent change, so any position of the handle shows half of one heading and half of
  the other: that is how the slider looks.
- **The terminal ran npm.** `app-m-terminal` runs relay-web's own scripts with the machine's npm (`npm test` with
  Node's spec reporter, then `npm run dev`, a 30-line Node server on port 4319 that the Browser tab opens). npm's
  update notice is switched off in the environment; nothing was installed.
- **The mark.** The app's mark was being changed while this footage was made (the robot mark, `src/art/`, in the
  working tree from about 22:05). Every group was run again after that, so every shot shows the robot mark in the
  sidebar and on home. If the mark changes again, run all five groups again (about eight minutes in all).

## Shots
