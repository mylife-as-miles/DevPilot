# How the team works

Six agents build this film at once under a director (the lead session). Read this file, `design/DECISIONS.md`,
`src/timeline.json` and your brief before you touch anything.

## The one clock

`src/timeline.json` holds the sections and their times on a 120 BPM grid (a bar is 2 s, a beat 0.5 s). Scenes,
music and sound all use it. Only the director changes section times; ask in your report if you need a change.

## Who owns what

| Agent | Owns (write only these) | Reads |
| --- | --- | --- |
| capture-relate | `scripts/capture/relate-*.ts`, `public/footage/relate.manifest.json`, footage named `relate-*` | the app's code and docs |
| capture-app | `scripts/capture/app-*.ts`, `scripts/capture/rig.ts`, `public/footage/app.manifest.json`, footage named `app-*` | the app's code and docs |
| scenes-story | `src/scenes/{open,title,app,montage,end}.ts`, `src/kit/story-*.ts`, `src/css/story.css`, `design/sync-story.json` | everything in src |
| scenes-relate | `src/scenes/{relate,memory,codebase,handover,failures,graph}.ts`, `src/kit/graph*.ts`, `src/kit/relate-*.ts`, `src/css/relate.css`, `design/sync-relate.json` | everything in src |
| sound | `audio/` (but `audio/out/` is ignored output), `scripts/audio-*` | timeline, sync files |
| copy | `src/copy.json` (text only, never ids), `design/FACTS.md`, `design/RESEARCH.md`, `publish/` | the repo's README, CLAUDE.md, docs |

The director owns `src/main.ts`, `src/stage.ts`, `src/clip.ts`, `src/scenes/index.ts`, `src/timeline.json`,
`scripts/render.mjs` and this folder's other files. Need a change there? Make the smallest fix only if you are
blocked, and say so in your report; otherwise ask. Never edit another agent's files. Never edit the desktop app's
own source (`src/`, `server/`, `shared/`, `electron/` at the repository root): capture what is there.

## Rules for this machine (4 cores, 15 GB, no swap)

- **One heavy job at a time, across all agents.** Wrap every heavy command in the shared lock:
  `flock /tmp/claude-0/s/651551482268/scratchpad/heavy.lock <command>`. Heavy: a headless browser session longer
  than a few seconds (captures, renders), `pnpm build` or any Vite build, Stable Audio, earshot's listening models,
  ffmpeg encodes of more than a few seconds. Keep each locked command to a few minutes, then release, so others get
  a turn. Light things (editing, type-checking one package, short probes) need no lock.
- Scratch files go in `/tmp/claude-0/s/651551482268/scratchpad/<your agent name>/`. Never point TEMP or a test
  profile inside a git work tree. Kill every process you start before you finish.
- **No git writes.** Never commit, push, checkout, stash, reset or rebase: the director commits. `git status` and
  `git diff` are fine.
- No new dependencies. No network installs.
- **No real agents.** Never start a turn with a signed-in Claude Code, Codex or OpenCode: they cost the owner's
  quota. Use the Demo agent (`SABLE_DEMO=1`, `sable.demo(...)`, scenarios in `server/providers/demo-scenarios.ts`).
  Point `SABLE_HOME`, `CLAUDE_CONFIG_DIR` and `CODEX_HOME` (and `HOME` for the server if needed) at empty temporary
  folders for every capture, so nothing personal can appear.
- **Nothing private on screen.** No real names, emails or paths of the owner; Demo accounts are made-up people. No
  Claude model identifiers on screen (Opus, Sonnet, Haiku or Fable with a version): use the Demo agent's models, or
  hide that chip's text before a capture and note it in the manifest.

## Truth

Every claim in the film comes from the repository's README.md, CLAUDE.md or docs/intelligence/*.md, or from Relate's
own docs as `design/FACTS.md` cites them. No invented figures, testimonials, users or comparisons. Footage shows the
real app; the Demo agent and sample projects are said so on the end card. If a feature cannot be captured honestly,
say so in your report rather than faking it.

## Determinism (scenes)

Every frame is a pure function of t: no `Math.random`, no `Date`, no CSS transitions or animations, no
requestAnimationFrame of your own, no timers. Seeded noise and the eases come from `@devpilot/cines`. Build DOM once
in `build()`, write only styles per frame. Pictures go through `clip()` so renders wait for them.

## The look (read twice)

Devpilot's design language is in the repository's CLAUDE.md, section "Design language": monochrome ink and ivory,
colour only in the dither field and the agent marks, flat precise controls, calm glass with one even hairline rim,
Inter for words (sentence case, no uppercase labels, no kickers), Geist Mono only for code. Motion: purposeful, fast,
soft, transform and opacity, dither dissolves (the 4x4 ordered dither, `maskedLayer` / `dissolveOrder` in
`@devpilot/cines`). The website (`apps/landing`) shows the same language on paper: reuse its helpers (`field.ts` for
the dither field, `icons.ts` for the mark and icons) by importing them.

Shared visual vocabulary for the graph (both scene agents use it so the open and the Relate part rhyme):
- a node is a small square of dither cells (4 or 6 px cells) with its label beside it in Inter 500, 18 to 22 px;
- an edge is a 1.2 px ivory hairline (on paper: ink), drawn on by a bright head with a tail that thins in dither
  steps, as the website's send trace does;
- agents are marked by colour dots only: Claude Code #d97757, Codex ivory #f2f1ee (on paper #141414);
- labels name real things from the app's world (a decision, `checkout.ts`, a test, a task, a commit, an account).

## Footage format

Captures are of the app at a 1440x900 window and device scale 2. A still: `public/footage/<name>.png`
(2880x1800). A sequence: `public/footage/<name>/f00001.jpg …` at 30 fps, JPEG quality 90, at most 8 s each. Every
capture has an entry in its owner's manifest (`src/clip.ts` `Footage`: name, kind, w 1440, h 900, scale 2, fps,
frames, about, regions). `regions` name the rectangles a scene will zoom to or mark (the Context panel, a memory row,
the Enable button), in CSS pixels of the 1440x900 view: measure them from the page with `getBoundingClientRect()`
while capturing, never guess.

## Reporting

Keep notes as you go in `design/notes-<agent>.md` (what you made, how to run it again, what is missing). Finish with
a short report: what is done, what is not, what the director must decide, and the exact commands to reproduce it.
