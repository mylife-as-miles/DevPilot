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
- **Blanked: one Claude model family's week.** The Demo's "near" account (Side project) has a third window named for
  a Claude model family ("Weekly · Opus"; the Usage table's column of that name). No version, but it is a Claude model
  name, so before `app-m-accounts` and `app-m-usage` the script hides that window's row in the limits beside the menu,
  and that column's header and its one figure in the table (`blankModelNames` in `app-montage.ts`; hidden, nothing
  written in its place; each manifest entry says so). Every montage still is checked for the four family names before
  it is taken (`checkModelNames`), and none is in any other shot. Plan words ("Max", "Pro") are left as the Demo
  gives them.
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

Every entry in `public/footage/app.manifest.json`, at 1440x900 CSS px and scale 2 (stills 2880x1800 PNG,
sequences 2880x1800 JPEG q90 at 30 fps). "About" is the manifest's own line. Extra shots beyond SHOTS.md:
`app-turn-early` (the first 8 s of the same turn, for a cut that wants the start), and an "-end" or "-still"
beside a few montage shots (the same feature a few seconds later, or a sequence's still).

| Name | Kind | Frames | Regions | What it shows |
|---|---|---|---|---|
| `app-home` | still | 1 | `composer`, `sidebar`, `send`, `mark` | Home: the dither field, the composer on relay-api, the sidebar with a project of two folders and a few chats (Demo agent as Claude Code and Codex). |
| `app-type` | seq | 77 | `composer` | Typing "Refactor session expiry and test it" into the composer on home (Demo agent as Claude Code, relay-api). |
| `app-send` | seq | 114 | `composer`, `send` | The send: the signal leaves the key, home hands over to the chat, the live line says Thinking. |
| `app-turn` | seq | 240 | `timeline`, `live`, `worked`, `answer` | The last 6.5 s of a live turn (Demo agent as Claude Code refactoring session expiry) and its end: the live line, checkpoints, everything gathering into the Worked line and the answer. |
| `app-turn-early` | seq | 240 | `timeline`, `live` | The first 8 s of the same turn after the send: thinking, the reply under the message, the first checkpoint, the first checkpoint closing. |
| `app-done` | still | 1 | `worked`, `answer`, `acts` | The finished turn: "Worked 17s · 9 steps" with 2 files +42 -12, the answer, the acts row with Check with Codex. |
| `app-models` | still | 1 | `panel`, `phrase` | The composer's model panel: effort slider, speeds, both agents' models (the Demo's: Demo Large, Deep, Fast, Mini under Claude Code; Demo Deep, Fast under Codex). |
| `app-rail` | still | 1 | `rail`, `diff` | The side panel on Changes: the two files the turn changed in relay-api, src/auth/middleware.ts open on its diff. |
| `app-m-accounts` | still | 1 | `focus`, `menu`, `trigger` | Several accounts of one agent (made-up Demo accounts under the Claude Code mark): the switcher's menu with each account's 5-hour and weekly use, the pointed-at account's limits beside it. Blanked before the capture: that account's third window, a week for a single Claude model family. |
| `app-m-away` | still | 1 | `focus`, `composer` | While you were away: home after the last sign of presence was moved 7h 20m back (the ledger's clock only; every row is what really happened in the chats since). Turns finished, files changed, a chat waiting on you in amber, one failed, one still working. |
| `app-m-browser` | still | 1 | `focus`, `rail`, `page` | The Browser tab beside the chat: relay-web's status page from its own dev server (localhost), opened from the Terminal tab's address. |
| `app-m-check` | still | 1 | `focus`, `findings` | Check with Codex: the other agent (Demo as Codex) reviewed the turn's changes read-only; its findings under the turn, ready for the composer. |
| `app-m-compare` | seq | 69 | `focus` | Before and after: the Demo agent (as Claude Code) restyled a real local page; Devpilot captured it headless before the first edit and after the turn, outlined what changed, and the slider compares them. |
| `app-m-compare-still` | still | 1 | `focus` | Before / after at rest, the handle just past the old heading: the old page (blue) on its left, the new heading and accent (orange) on its right, the five changed areas outlined. |
| `app-m-customize` | seq | 90 | `focus`, `sidebar`, `stage` | Customize the look: Settings › Customize as the person's own stylesheet (a warmer ink, written to ~/.sable/custom/styles.css) is saved; the app takes it at once, no reload, and the dialog closes onto the restyled window. focus is the dialog (first 1.6 s), then the whole window. |
| `app-m-customize-end` | still | 1 | `focus`, `sidebar`, `stage` | The window in the person's own warmer ink (Settings › Customize, ~/.sable/custom/styles.css). |
| `app-m-lanes` | still | 1 | `focus`, `lane`, `mark`, `rail` | Lanes: a second chat in relay-api while another works there got a worktree on a branch of its own (the lane mark in the header); the Changes tab forecasts its landing and offers Land (Demo agents as Claude Code and Codex). |
| `app-m-navigator` | still | 1 | `focus`, `rail`, `index` | The navigator of a long chat: the rail at the conversation's right edge and its index of every prompt (Ctrl+G), the one in view marked. |
| `app-m-phone` | still | 1 | `focus`, `qr` | Phone remote (fallback: the phone app's web build cannot be built here): Settings › Phone with phone access on and the one-time pairing code. |
| `app-m-pulls` | still | 1 | `focus` | Pull requests: after the agent's work was committed from the Changes tab on a branch of its own, "Create pull request" shows exactly what happens: where git pushes origin, the commit and the commits it brings, title, body, draft. Nothing was pushed (the origin is a made-up address). |
| `app-m-race` | still | 1 | `focus` | Race: one task (/race) given to Claude Code and Codex (the Demo agent standing in for both), each in a lane of its own, side by side while they work. |
| `app-m-race-end` | still | 1 | `focus` | The race at its end: both answers side by side, "Keep this one" under each (lands that lane, discards the other). |
| `app-m-review` | still | 1 | `diff`, `bar`, `comments`, `focus` | Review comments: two comments on lines of the diff in the Changes tab, gathered in the review bar above the composer, to go as one message. |
| `app-m-spare` | still | 1 | `focus`, `strip`, `tray`, `composer` | /spare: a message held in the queue with its hand mark until an account has weekly quota that would otherwise expire unused (Demo agent as Claude Code). |
| `app-m-steer` | still | 1 | `focus`, `tray`, `steered`, `steerLine`, `composer` | Queued or steered: while a turn runs (Demo agent as Claude Code), Enter queued "Then add a test for the admin guard" in the tray, Ctrl+Enter steered "Keep the old body for one release", which waits at the turn's end ("Steered · at the next step"). |
| `app-m-stopall` | seq | 90 | `focus`, `palette`, `strip`, `sidebar` | "Stop all chats" in the palette: the first Enter arms it ("Stop N chats"), the second stops every chat that works; each stopped chat gets its pause mark in the sidebar and a Stopped strip with Resume (Demo agents as Claude Code and Codex). |
| `app-m-stopall-end` | still | 1 | `focus`, `strip`, `sidebar` | After "Stop all chats": the Stopped strip with Resume and "Resume all" above the composer, the pause marks on the stopped chats' rows. |
| `app-m-subagents` | still | 1 | `focus`, `rail`, `timeline` | Sub-agents across agents: the Demo agent (as Claude Code) runs four agents at once, one delegated to Codex with delegate_to_codex; the Agents tab lists who works now, each with its model and time. |
| `app-m-terminal` | still | 1 | `focus`, `rail` | Terminal and scripts: the Terminal tab runs relay-web's package.json scripts (npm test, then npm run dev); the local address the dev server prints offers Open in the Browser tab. |
| `app-m-tracked` | still | 1 | `focus`, `rail`, `tail`, `row` | Tracked work: the agent (Demo as Codex) started a detached job and handed it to Devpilot with track_work; the job is a real process. Its row, the chat's working line and the Agents tab say what runs now and its last log line. |
| `app-m-triage` | still | 1 | `focus`, `card` | The triage deck: every permission and question waiting across chats (Demo agent as Claude Code and Codex) as one stack of cards, answered by key. |
| `app-m-until` | still | 1 | `focus`, `strip`, `composer`, `timeline`, `check`, `live` | /until it passes: the check (node check.mjs, a real script in the chat's own folder) ran after the turn and failed; its failure went back to the agent (Demo as Claude Code), which works on round 2; the strip above the composer says what it loops on. |
| `app-m-until-end` | still | 1 | `focus`, `composer`, `timeline`, `checks`, `end` | The /until loop at its end: failed in round 1 and 2, the agent fixed what each failure named, passed in round 3 ("Green after 3 rounds"). |
| `app-m-usage` | still | 1 | `focus`, `dialog` | Limits in view: Settings › Usage, every account's 5-hour and weekly windows with their use and resets (made-up Demo accounts under the Claude Code and Codex marks). The Activity card below reads empty: the Demo writes no transcripts to count. Blanked before the capture: the column of one account's week for a single Claude model family (its header and its one figure). |
| `app-m-widget` | still | 1 | `focus` | A widget in an answer: the Demo agent (as Codex) charts p95 latency by route; the chart is the widget the agent drew, live in its sandboxed frame. |
