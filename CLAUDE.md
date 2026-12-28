# Devpilot

A desktop ADE (agentic development environment) for Claude Code and Codex, and OpenCode where it is installed. Vite + React 19 + TypeScript, shipped as an Electron app for Windows. One process serves the UI and hosts the bridge. A phone app and a website live in the same repository.

This file is the index. The notes themselves are in `docs/agents/`, one file per area.

## Which notes to read

Find your task in the table and read that file before you change anything there, and a second one only when the task really crosses into it. Never read them all: together they are longer than a whole session should spend.

| You are working on | Read |
| --- | --- |
| Commands, tests, screenshots, films, the packaged app off-screen, the Demo agent | [development](docs/agents/development.md) |
| Any visible change | [design](docs/agents/design.md) |
| Anything that floats, the composer's outline, a button or a chip | [design-glass](docs/agents/design-glass.md) |
| Anything that moves, the backdrop, the veil, speed of the window | [design-motion](docs/agents/design-motion.md) |
| The store, stage, sidebar, top bar, palette, home, toasts, notifications, changing chats | [window](docs/agents/window.md) |
| Timeline, turns and checkpoints on screen, the navigator, prompt cards, widgets | [conversation](docs/agents/conversation.md) |
| The composer, its panel, the queue tray, Enter and Ctrl+Enter | [composer](docs/agents/composer.md) |
| Changes, Agents, Browser, Terminal: the side panel and the agents' browser tools | [side-panel](docs/agents/side-panel.md) |
| The bridge while an agent works: turns, queue, steering, modes, switching agents | [turns](docs/agents/turns.md) |
| Sub-agents, delegated tasks, background commands, reports, wake-ups | [background-work](docs/agents/background-work.md) |
| Session files, long chats, snapshots, saving, recovery | [storage](docs/agents/storage.md) |
| Accounts, sign-in, limits, usage, moving a chat | [accounts](docs/agents/accounts.md) |
| Claude Code, Codex or OpenCode in particular; models, effort, the prompt Devpilot adds | [providers](docs/agents/providers.md) |
| API gateways, keys, the relay, the balancer, the ChatGPT plan | [gateways](docs/agents/gateways.md) |
| Project checks, proof cards, task briefs, looking back (`/recall`, `/learn`), proposed skills, Devpilot's own tools | [checks](docs/agents/checks.md) |
| Lanes, race, Brigade, workflows (`/poteto-mode`), until, Spare, pull requests, search, export, titles, previews, Customize | [features](docs/agents/features.md) |
| Electron, start-up, quitting, updates, Mac builds, starting programs | [desktop](docs/agents/desktop.md) |
| `mobile/` and pairing | [phone](docs/agents/phone.md) |
| Devpilot in a browser (`WEB_SHIPS`, `--web`) | [web](docs/agents/web.md) |
| Project memory, handovers, the code index, failure learning (Relate) | [docs/intelligence](docs/intelligence/ARCHITECTURE.md) |

For one fact, search instead of reading: `grep -rn "limitWait" docs/agents` finds every note about it. Blocks are in the order they were written; where two differ, the lower one holds.

## Where things are

- `shared/protocol.ts` is the contract. The bridge owns all state; the UI is a view that calls RPC methods and applies events. Every agent is normalized into one timeline model, and the UI never branches on the provider's id except for its mark and colour.
- `server/` is the bridge: `app.ts` (RPC, sessions, accounts), `core/` (the runtime of a chat, queue, limits, files), `providers/` (one adapter per agent, and Devpilot's own tools), `services/` (git, terminal, phone, web, updates), `accounts/`, `intelligence/` (Relate).
- `src/` is the window: `state/` (store, actions, hooks), `features/<area>/` with its own CSS file, `styles/tokens.css`, `ui/` primitives, `icons/`, `art/`, `app/`. Never call `bridge.call` from a component: use or add an action.
- `electron/` is the shell, `mobile/` the phone app, `apps/landing` the website, `packages/cines` its motion engine, `apps/launch-film` the launch film. Nothing in the desktop app imports the last three.
- `tests/` holds one file per rule. The name of the thing you change usually finds its test.

## Commands

- `pnpm dev` runs on the owner's real profile (`~/.sable`). For tests and screenshots use `node scripts/dev-test.mjs` (a throwaway data folder). A dev server is usually already running on 5173 or 5174: reuse it, never start a second.
- `pnpm exec tsc --noEmit -p tsconfig.json` and `pnpm exec vitest run [file]` need `mobile/`'s packages once (`npm install --prefix mobile`). Type-check before you finish.
- `node scripts/shot.mjs …` takes headless screenshots; look at them critically.

## Rules that hold everywhere

- Real agent turns cost the owner's quota, the smoke scripts too: each needs their say-so. Build and test against the Demo agent.
- Stay inside the files you were given. `shared/`, `src/state`, `src/styles`, `src/ui`, `src/icons`, `src/art` and `src/app` belong to the lead: change them only when the brief says so, otherwise report what you need.
- The machine must stay responsive: no parallel heavy processes, kill what you start by its own id, no new dependency without a strong reason.
- Never open a file that holds a sign-in, never log a key, an email, a path or a prompt. Auth and limits are asked of the agents' own CLIs.
- Never touch `release-sable/` or `%TEMP%/sable-update`, and never point `TEMP` inside a git work tree.
- A new RPC method is closed to a phone and a browser until someone decides: `WEB_DESK` (`server/services/web-desk.ts`) needs a line with its reason, and a test fails without one.
- A field cleared on `SessionMeta` travels as `null`; one the phone keeps must also stand in `PHONE_CLEARABLE`.
- Text Devpilot itself gives an agent is known in `shared/synthetic.ts`, or it shows as the person's own words.
- Every claim on the website comes from these notes and the README: no invented figures, testimonials or comparisons.

## The look, in short

The whole of it is in [design](docs/agents/design.md); read that before a visible change.

- Monochrome: ink surfaces, ivory text, tokens only. Colour lives in the backdrop and the agents' marks, plus amber for "waiting on you", red for an error, green and red in diffs.
- Quiet, flat and precise. No uppercase labels, no kicker above a heading, no emoji, no gradient or bevel on a control, no helper sentence that restates a label, no badge without information. Glass only for what floats.
- Inter for the interface; the mono font only for code, diffs and terminal output. Sentence case.
- Copy is plain, specific and short: no exclamation marks, no em dashes, no marketing voice.
- Every control has hover, active and focus-visible states, a name and a key. Motion is short, on transform and opacity only, and respects reduced motion.
- Streaming never renders settled items again. Never write a `:has()` before a combinator.

## Keeping these notes

A note goes into the file of its area, as the last block, under the version it came with: what holds now, why, the file and function it lives in, and the test that guards it. This file only changes when an area, a command or a rule for everyone does, and stays under 12 KB (`tests/agent-notes.test.ts`): every session loads it whole. A correction that a lint rule, a type or a test can hold belongs there, not here.
