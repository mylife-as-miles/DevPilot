# Devpilot

Devpilot is a desktop app for working with coding agents. It runs the Claude Code and Codex CLIs you already have installed and signed in (and OpenCode, where you have it), and gives them one calm place to work: a conversation that shows what the agent is doing without drowning you in tool calls, answers that can hold charts and small interactive views, a side panel with your changes, files, a browser, a terminal and the agent's sub-agents, and a phone app to follow and steer your chats from anywhere. Devpilot has no model or account of its own. Your agents do the work; Devpilot shows it.

## Setup and run

**No-login demo for judges.** Run the checkout replay with Git, Node.js 24, and pnpm 11. It uses scripted Claude Code and Codex sessions with the real Relate database and DevPilot tool handlers. No provider accounts, API keys, or provider CLIs are needed. Tested on Linux x64.

```sh
git clone https://github.com/mylife-as-miles/DevPilot.git
cd DevPilot
pnpm install --frozen-lockfile
pnpm intelligence:demo --inspect
pnpm intelligence:demo --keep-store
```

The `--inspect` command opens the included sample read-only and prints the Cypher query and its result. The replay then creates a fresh store across three separate processes. Look for **Keep the checkout response compatible · via task · claude** in the Codex output. Copy the printed **Reopen read-only** command to inspect the graph the replay just created.

[82-second demo video](https://raw.githubusercontent.com/mylife-as-miles/DevPilot/main/docs/intelligence/DevPilot-Relate-demo.mp4) · [Replay details](docs/intelligence/DEMO.md#deterministic-replay)

## Use case

A new coding session can miss decisions made earlier by another agent. Devpilot connects those decisions to the work that produced them. When Codex starts a checkout task, it can follow `src/checkout.ts` to the earlier task, recover Claude Code’s compatibility decision, and inspect the session that recorded it.

## How it uses Relate

- **Mode:** Directory, with a separate embedded Relate store for each enabled project.
- **Why:** Decisions persist after the app and its database process exit. Keeping each project in its own local directory lets agents share context without a database server or cloud account.
- **What connects:** A file links to the tasks that modified it. Tasks link to memories, and evidence links each memory to its source session and agent. The same graph connects code symbols, calls, and tests with handover checkpoints and recorded failures.

## Where the data lives

- [`docs/intelligence/sample-store/`](docs/intelligence/sample-store) contains the checkpointed Relate directory from the checkout fixture, ready to open after cloning.
- `--keep-store` writes a separate store under `.relate-demo/checkout-*/profile/intelligence/projects/<project-id>/knowledge/` and prints its exact path.
- Devpilot keeps your own project graph under `~/.sable/intelligence/projects/<project-id>/knowledge/` by default, or under the profile root configured through `SABLE_HOME`.

## Download DevPilot 0.2.72 Preview 1

- [Windows x64 installer (.exe)](https://github.com/mylife-as-miles/DevPilot/releases/download/v0.2.72-preview.1/Devpilot-Setup-0.2.72.exe)
- [Windows x64 portable (.zip)](https://github.com/mylife-as-miles/DevPilot/releases/download/v0.2.72-preview.1/DevPilot-0.2.72-windows-x64-portable.zip)
- [Linux x64 (.AppImage)](https://github.com/mylife-as-miles/DevPilot/releases/download/v0.2.72-preview.1/DevPilot-0.2.72-linux-x64.AppImage)

This is a preview, not a stable release. The Windows installer is unsigned and has not been tested on Windows. See the [release notes and checksums](https://github.com/mylife-as-miles/DevPilot/releases/tag/v0.2.72-preview.1).

![DevPilot home with the demo project and a new-session composer](docs/home.png)

## What is different

**A conversation you can follow.** While a turn runs you see one live line (what the agent is doing now, the time, how many steps) and the agent's own short reports as they come in. The steps fold behind that line and open with one click, in their places. A message you send while the agent works is answered right below it, and the work goes on. When the turn ends, the line becomes a summary with the time it took and the files it changed, above the answer.

![A live turn and the Changes panel](docs/live.png)

**Two agents that work together.** Each agent can hand a task to the other as a sub-agent: a Claude Code session can ask Codex, and the other way round, and the sub-agent's steps show under the step that started it. Under a finished turn that changed files, "Check with Codex" (or Claude Code) lets the other agent review the changes read-only and puts its findings in your composer. Switch a chat from one agent to the other in place: each keeps its own conversation, and the one coming in gets a short handover. And `/race <task>` gives the same task to both at once, each in its own copy of the repository, side by side; keep the better result with one click.

![A race: two models on one task, side by side, each ready to keep](docs/race.png)

**The agent can answer with an interface.** Both agents get a `show_widget` tool. When a chart, a diagram, a small form or a simulation explains something better than prose, the agent draws it and it appears inline in the answer. Widgets run in a sandboxed frame with no network access and no access to Devpilot or your files. Answers also draw `mermaid` diagrams, preview `html` and `svg` code blocks, and lay out wide tables properly. Files the agent hands you show up as cards you can open.

![A DevPilot answer with an interactive route latency chart](docs/session.png)

![An answer with two files handed over as cards](docs/files.png)

**Your phone as a remote.** The Android app pairs with Devpilot by QR code and shows your chats, their live progress and everything that waits on you. Answer permissions and questions, send or steer messages, start new chats, and get a notification when a turn finishes or needs you. It talks to your computer directly over your home network (or [Tailscale](https://tailscale.com) when you are away); nothing goes through a server of ours.

**Several accounts per agent, and their limits in view.** Add as many Claude Code or Codex accounts as you use and switch between them from the sidebar, which shows how much of each plan window is used. Accounts are listed in the order to use them: the one whose unused week ends soonest first, so the least quota expires unused (or your own order, if you prefer). Set a cap per account ("use this one up to 90%"), and when a turn hits a cap or a plan limit, Devpilot continues the same conversation on the next account. A big conversation is compacted on the account it leaves first, where that is cheaper, and the switch line says what the move did to its context. Spare quota that would expire unused can run queued work (`/spare`), and a chat stopped at a limit can continue by itself when the window resets. When Claude Code has a limit reset for you, Devpilot opens Claude Code's own reset dialog in a window of its own (on a Mac, it gives you the command), you confirm there, and Devpilot reads the limits again; it never touches your sign-in.

![The account switcher with one account's limits](docs/accounts.png)

**Usage you can read.** Settings › Usage shows each account's plan windows with when they reset and whether you are on pace, plus the tokens your agents used by day, model, project and session, read from the transcripts the agents already keep on disk.

![Settings, Usage](docs/usage.png)

## Persistent project memory

Enable **Context → Project memory** in a project session to share local knowledge across Claude Code, Codex and their accounts. Devpilot stores a knowledge graph on your computer for each enabled project. A fresh chat about checkout, for example, can follow the file back to the task that changed it and recover the decision to keep both total and currency in the response. You can inspect the session that recorded the decision, even after a restart. OpenCode can receive the same bounded context through ACP.

The project opts in before capture or retrieval. You can search by category or agent, inspect the source, confirm a fact, record a correction, archive it or delete it. Choose **Settings** within Project memory to disable capture, retrieval or the whole feature.

![DevPilot Project memory showing a decision and its recorded evidence](docs/intelligence/screenshots/project-memory.png)

Run `pnpm intelligence:demo` for a repeatable Claude-to-Codex and Codex-to-Claude transfer using the local project graph. [Demonstration and desktop walkthrough](docs/intelligence/DEMO.md)

Open **Context → Codebase graph** to index TypeScript and JavaScript. Search declarations, follow imports and calls, trace impact to related tests, and find project memories through the same local graph. Choose a committed revision or a captured worktree overlay. [Codebase graph setup and limits](docs/intelligence/CODEBASE.md)

Enable **Context → Intelligent handover** to checkpoint an open task. A provider switch can carry the objective, observed verification, pending work and related decisions to the next agent. Devpilot records acceptance and shows unfinished transfers after restart. Run `pnpm handover:demo` to replay a Claude-to-Codex transfer using Git, the local project graph and controlled provider responses. [Handover setup and verification](docs/intelligence/HANDOVER.md)

Use **Context → Engineering experience** to learn from observed test and build failures. Inspect unsuccessful attempts, later comparable verification, and historical applicability before repeating an investigation. Run `pnpm failures:demo` for the controlled recurrence workflow. [Failure learning and privacy](docs/intelligence/FAILURE-LEARNING.md)

<details>
<summary>See codebase relationships, handover, and failure evidence in DevPilot</summary>

![Codebase graph with a selected TypeScript symbol](docs/intelligence/screenshots/codebase-symbol.png)

![Dependency paths showing which symbols call the selected function](docs/intelligence/screenshots/dependency-paths.png)

![Git history for a file in the codebase graph](docs/intelligence/screenshots/file-history.png)

![Codebase graph with the working tree selected](docs/intelligence/screenshots/working-tree.png)

![The Context panel showing an agent handover and its evidence](docs/intelligence/screenshots/agent-handover.png)

![A preview of the context prepared for the receiving agent](docs/intelligence/screenshots/handover-preview.png)

![Engineering experience showing a recorded failure and the verification evidence](docs/intelligence/screenshots/failure-evidence.png)

</details>

## Workflows for one message

Choose the stack icon beside the permission control, or type `/poteto-mode <task>`. DevPilot routes review requests, measurable improvements and autonomous tasks to the matching workflow. Other tasks sent through the command use Rigorous. You can choose explicitly with `/poteto-mode optimization Reduce checkout latency without changing the API`. The alias `/pstack:poteto-mode` also works.

| Choice | What happens |
| --- | --- |
| Standard | Send an ordinary message. This is the default for each new draft. |
| Rigorous | Ask the agent to inspect relevant project context and dependencies, reproduce the issue, plan a change, check regressions and leave evidence for the next session. |
| Autonomous | Ask for up to three reversible steps in the current turn, with a checkpoint after each. Stop on success, a blocker, a lack of progress or the iteration limit. |
| Optimization | Ask for a reproducible baseline, fixed constraints and up to three measured candidates. Reject regressions and report the best verified result with the evidence still needed. |
| [Verified Coding](docs/verified-coding.md) | Check a local Bend proof against the original project laws after a coding turn. See approved project checks separately. |
| Independent Review | Use `/poteto-mode review Check the last change for missing tests` in a chat with finished edits. Confirm before a separate read-only agent reviews those changes. Claude Code and Codex check each other. OpenCode has no independent reviewer here. Demo uses a scripted reviewer. |

These workflows adapt [Pstack](https://github.com/cursor/plugins/tree/main/pstack) without installing an agent plugin. The selection follows the draft through queueing and retries. The message shows your task and workflow name. Verified Coding adds an expandable record of the proof and project checks. Project memory, handover and prior failure context still follow your project settings.

The bridge supplies instructions for one turn. The agent performs the experiments and reports measurements. DevPilot does not enforce the experiment count inside a model response, run a benchmark by itself, change permissions or start a second agent automatically. For a separate, enforced test loop, explicitly send a trusted check such as `/until --rounds 3 pnpm test` in the chat. That runs the command locally and can spend agent credits on follow-up turns. Stop it with `/until off`.

<details>
<summary>See the workflow menu and review confirmation in Demo</summary>

![Workflow menu in the DevPilot composer](docs/workflows.png)

![Confirmation before a read-only Demo review](docs/review-confirm.png)

</details>

## Brigade

[Autonomous Scheduling](docs/autonomous-scheduling.md) is off by default. In **Brigade → Backlog**,
add Markdown skills to a local backlog. Review eligible jobs by priority and approve each worker
in the usual launch form. Dependencies require a successful local landing.

**Project memory** starts off and works independently of scheduling. From a local project
chat, open **Brigade → Memory** or **Settings → Memory**.
Enable learning to keep up to 200 entries per project in the local profile’s `agent-memory.sqlite`.
The inbox records the unit name, the assignment ID,
a failure category or a revision, and a suggested follow-up. Raw diagnostics stay out
of this store. Keep sensitive information out of titles and lessons.

- Failures are observations. A successful local landing proposes guidance linked to
  the checked Git tree that landed. A failure on the same assignment can supply a suggested check.
  Verify the proposed change against the original worker and reviewer evidence.
- Use **Add lesson** to import a previous finding with a citation. Check the source yourself.
  Compare competing versions under the same topic, edit the proposed guidance and approve
  only what you want shared with future workers and their configured providers.
- **In use** lists approved lessons. Search uses local concept vectors and word overlap.
  Try `force` for a note about pressure or `login` for authentication. Vocabulary is bounded.
  Up to three relevant lessons accompany new local worker assignments as advisory text.
  The original skill, launch permissions, acceptance tests and review gates stay intact.
- In **History**, restore an earlier version. **Forget** removes an entry after confirmation.
  Turning learning off pauses capture and recall. Previously sent prompts remain in chat history.
  Refresh to see changes from other windows. No extra model calls or vector service are required.


Open a project chat in a Git checkout. Choose the tree icon beside the workflow menu or type `/brigade`. Use **Plan units** to draft suggestions in the coordinator chat, or create a named unit for each independent assignment and choose its agent and model. Each worker has a separate worktree and a normal chat for questions, approvals and follow-ups.

The board tracks work, review findings and local test results across restarts. You can opt into one automatic read-only review, then queue a verified change for local landing. [Set up two computers, review a unit and manage the queue](docs/brigade.md).

## Everything else

Review comments on diffs: comment on lines in the Changes tab or an edit step, then send all of them to the agent as one review.

![Two review comments on a diff, and the review bar above the composer](docs/review.png)

- Gateway accounts (Settings › Gateways): run Claude Code or Codex through an endpoint you run or use (CLIProxyAPI with API keys, LiteLLM, OpenRouter, Ollama, LM Studio, or any server that speaks Anthropic Messages, OpenAI Responses or Chat Completions). Devpilot reads the gateway's models and what they can do, keeps its keys in the operating system's credential store, balances several keys (a chat keeps its key, so the provider's prompt cache is kept) or a group of gateways, and works on this computer, your network or your tailnet. Each gateway says who pays for it; Subscription Only keeps anything automatic off a separately billed source, and a chat on a gateway never moves to another source by itself. Sign in with ChatGPT adds a ChatGPT plan through OpenAI's programme for open-source, locally run apps, and Codex runs on it. Your agents' own sign-ins are unchanged. See [docs/gateways.md](docs/gateways.md).
- Checks and proof (Settings › Checks): a project's own rules, kept in `.devpilot/checks.json`. After each turn Devpilot looks at the lines the agent added; what breaks a rule, or a command that fails, goes back to the agent with the exact places, two rounds at most in a row. "Make it a check" on your own message turns a correction into a rule, which you add or leave on a card. A command from a repository runs only once you allowed it on this computer. Agents can show proof of a change instead of asking you to read the diff: a picture or a recording of the Browser tab, or a command's real result, each recorded by Devpilot itself. See [docs/checks.md](docs/checks.md).
- Task briefs: `/brief <task>` has the chat's agent write down what a task takes: the files to start with, the steps, the result and one command that proves it. Start it in a new chat from the card, and the work begins with that page instead of everything the old chat has read; the command runs after each turn until it passes. Where a project's memory is on, Devpilot adds what it holds about the task. See [docs/briefs.md](docs/briefs.md).
- Looking back: `/recall <topic>` has the chat's agent read this project's earlier chats and tell you what was decided, tried and left open, with the chats it was told from one click away. `/learn` has it find what you keep correcting and propose a check or a skill for it; nothing is written until you add it. See [docs/recall.md](docs/recall.md).
- Agents that think before they decide: whenever one plans or chooses between ways, Devpilot asks it to look at the question from first principles, by inversion, for second-order effects, across industries, counterfactually, radically and as a system. It happens by itself, in the agent's own thinking; the reply says what it chose and why.
- Claude Code (through the Claude Agent SDK), Codex (through `codex app-server`) and, where it is installed, OpenCode (through `opencode acp`, on its free models or the providers you signed it in to) in one timeline: messages, thinking, commands, file edits with diffs, searches, sub-agents and workflows, MCP tools, plans and todos.
- A navigator for long conversations along the right edge: your messages gathered into runs, and an index of every one of them (rest on the rail or Ctrl+G, type to filter). Alt+Up/Down steps through them.
- A message sent while the agent works is answered first, in a sentence or two, before it goes on (Claude Code and Codex).
- Sub-agents that keep working after a turn ends show in the sidebar and under the conversation, and the computer stays awake and updates wait until they finish.
- Customize Devpilot: ask an agent (`/customize`, or Settings › Customize) to change how Devpilot looks. It writes your own stylesheet, applied live and kept across updates; a stylesheet that would load anything from the internet is not applied. Start with `--original` (or hold Shift) for Devpilot's own look.
- Project scripts in the Terminal tab ("Run dev"), and a local address a dev server prints opens in the Browser tab with one click.
- A triage deck (Ctrl+I) with every permission and question waiting across all chats, answered by keyboard.
- `/until <check>`: the agent keeps going until your check passes (tests, a build, a linter), within a number of rounds and a usage budget.
- Before and after: a local page in the Browser tab is captured before and after a turn that edits files, with the changed regions marked and a compare slider.
- Lanes (optional): a chat that starts in a git folder where another chat is working gets its own worktree and branch, and the Changes tab says whether it lands cleanly before you land it.
- Projects that group folders, chats without a folder, and a sidebar you arrange by drag.
- Permission cards with diff previews, question cards, queueing and steering, slash commands and skills (`/`), file mentions (`@`), shell commands (`!`), attachments and images.
- Model, permission mode, thinking level and speed per session, including Ultracode for Claude and the ultra level for Codex.
- Side panel: git changes, file tree, a browser with tabs next to the conversation, a terminal, tasks, context usage, the agents of the chat, and an Android device or emulator for app work.
- Pull requests from the Changes tab: once the working tree is clean, "Create pull request" shows the branch, every address it is pushed to, the commits that go and the repository it opens in, then pushes exactly that and opens it with the GitHub CLI (`gh`). Once the branch has a pull request the tab shows it: its state, the review and its checks in one row that opens it on GitHub; when checks fail they are named, and "Send failures to chat" puts the end of the failed logs into your draft for you to read and send. Git, `gh` and the terminal's shell are never run from inside the project folder. A commit message can be drafted from the changes by the chat's own agent and account (one small request, on your click).
- A toast when an agent's plan window nears or reaches its limit, once no other account of that agent has room. Pictures in answers and messages open larger on click. On home, the branch chip switches between a repository's worktrees.
- History: browse and resume the conversations your agents keep on disk. Rewind to an earlier message, optionally restoring files.
- A profile of you (`~/.sable/profile.md`) that both agents read and can add short facts to.
- Long chats stay fast: chats of hundreds of megabytes open in seconds and stream without slowing the app.
- The computer does not go to sleep while an agent works, or while a paired phone may need it and it is plugged in.
- Background tasks, agents and slash commands Claude Code writes into a chat show as quiet lines with their result, not as raw text.
- Calm frosted glass on what floats (the composer, menus, dialogs) and flat controls, over a dithered backdrop that reacts when you send, when a turn ends and when something fails, and goes still when you stop. Presets, your own image and a live editor in Settings › Appearance.

![Settings, Appearance](docs/appearance.png)

The DevPilot screenshots use demo projects, sample accounts, and controlled runs of the intelligence features.

## Install

### Windows

On Windows, run `pnpm desktop:dist` and open `release/Devpilot-Setup-<version>.exe`. It installs for your user only, with no admin prompt, and opens Devpilot when it finishes.

The installer is not code-signed, so Windows SmartScreen warns on first run: choose "More info", then "Run anyway".

### macOS (experimental)

On macOS, run `pnpm desktop:dist:mac`. Open the `Devpilot-<version>-mac-<arch>.dmg` in `release-mac/` and drag Devpilot into Applications. The app is signed ad hoc and not notarized by Apple, so macOS blocks the first start:

1. Open Devpilot from Applications once. macOS says it cannot verify the app. Choose "Done".
2. Open System Settings › Privacy & Security, find the message about Devpilot, choose "Open Anyway" and confirm. This is needed once per installed version.

Or, in a terminal, once: `xattr -dr com.apple.quarantine /Applications/Devpilot.app`.

On a Mac, closing the window keeps Devpilot in the Dock with your agents still working, and Cmd replaces Ctrl in every shortcut. Devpilot finds Claude Code, Codex and your tools through your login shell. The Mac build was written and checked without a Mac and has not been tried on many yet: please open an issue with your macOS version and chip if something is off.

Devpilot keeps its data in `~/.sable`. The uninstaller leaves that folder alone.

### The phone app

1. In `mobile/`, run `npm run apk`. Copy `../release-mobile/devpilot-mobile-debug.apk` to your Android phone and open it. Android asks once to allow installs from that source (the app is not on the Play Store).
2. In Devpilot on your computer, open Settings › Phone, turn phone access on and choose "Pair a phone". Scan the code with the app and allow the phone on the computer.
3. The phone reaches the computer on the same Wi-Fi. To use it away from home, install [Tailscale](https://tailscale.com) on both, signed in to the same account, and open the app once at home afterwards: it learns the computer's Tailscale address by itself. Keep the computer on and plugged in (closing a laptop's lid usually puts it to sleep).

A newer APK installs over the old one and keeps the pairing.

## Requirements

- Windows 10 or 11, or a recent macOS (experimental).
- Claude Code and/or the Codex CLI, installed and signed in (OpenCode is optional). Devpilot uses their own sign-in and never sees your password or tokens: plan limits are asked of the agents themselves, and usage is counted from their transcripts.
- For the phone app: Android 7 or newer.

## Development

You need Node 22 or newer and pnpm.

```sh
pnpm install
pnpm dev                  # http://localhost:5173, with the bridge attached
pnpm test                 # vitest
pnpm typecheck            # everything, the tests too
pnpm desktop:dist         # Windows installer in release/
pnpm desktop:dist:mac     # on a Mac: disk image and zip for this Mac's chip
```

For the desktop UI, run `pnpm dev` and open the printed local URL. With a signed-in Claude Code or Codex session, enable **Context → Project memory** for your project. [Replay details and desktop walkthrough](docs/intelligence/DEMO.md)

The Mac app can only be built on a Mac. The "macOS build" workflow (`.github/workflows/mac.yml`) builds both chips on GitHub's Macs, checks the signature and the bundled agent, starts the app once, and can attach the files to a release.

The tests also cover the phone app's code, so `pnpm test` and `pnpm typecheck` need its packages once: `npm install --prefix mobile`. Building the desktop app does not.

`pnpm dev` runs on your real profile (`~/.sable`). For experiments, `node scripts/dev-test.mjs` starts the same server on a throwaway folder. `pnpm desktop:pack` builds `release/win-unpacked/Devpilot.exe` without an installer.

In a dev build the scripted Demo agent is available, so you can work on the interface without spending quota. In the browser console, `sable.demo('refactor the session module')` opens a Demo session and sends a prompt; keywords in the prompt pick what the Demo does, for example `chart`, `form`, `dashboard`, `agent`, `progress`, `fleet` or `marathon`.

The phone app lives in `mobile/` (Capacitor and React). `npm install` and `npm run apk` there build a debug APK (needs the Android SDK and a JDK 21); `npm run dev` serves it in a browser for quick work.

The repository is a pnpm workspace. The desktop app is the root package; the website for the released app lives in [`apps/landing`](apps/landing) (`pnpm landing:dev`, http://localhost:5190) and its motion engine, a port of [cines-engine](https://github.com/mylife-as-miles/cines-engine)'s film engine, in [`packages/cines`](packages/cines). `.github/workflows/landing.yml` publishes the site to GitHub Pages from `main`.

[CLAUDE.md](CLAUDE.md) is the index to the architecture notes, conventions and design rules in [`docs/agents`](docs/agents).

### Optional Brigade verification

`pnpm verify:blood` is a developer check for Linux x64. Application installs, startup,
ordinary tests and builds require no Blood tools. Keep the existing `pnpm verify:bend`
check for independent proof verification.

Use Node 22.18+, pnpm, tar, Clang 16+, Blood 0.0.30, Bend 2.0.41 and Lean 4.34.0.
After installing dependencies, set `BLOOD_CORE_TGZ` to the absolute path of the
private `@brigade/blood-core` 0.1.0 archive, or place `brigade-blood-core-0.1.0.tgz`
in `tools/blood/`. The runner checks its SHA-256 against `tools/blood/package.json`
before loading it. The first run fetches the locked Blood verify library.
For manual CI, configure `BLOOD_CORE_URL` as a repository secret containing a
direct HTTPS download URL to the same private archive. Only run on trusted revisions.

Set `BRIGADE_REPORT` to a new file path to record versions, all 16 dispatch results,
state counts and failure traces for injected defects. The bounded two-task model
checks a contested slot and two independent slots. Four synthetic scenarios run
through the local Brigade service with controlled provider boundaries. A dispatch
decision does not grant tool access. The permission model uses synthetic grants
and leaves provider-specific lifetimes to the host.

## How it is built

Devpilot is one process. Vite serves the interface, and a **bridge** (the `server/` folder) is attached to the same process. The bridge owns all state. The interface is a view: it calls RPC methods and applies the events the bridge sends back over a WebSocket at `/__sable`.

```
Electron shell (electron/)        window, menus, updates, keep-awake
        |
Bridge (server/)                  sessions, accounts, limits, providers, services
   |  providers/   claude.ts (Claude Agent SDK), codex.ts (codex app-server),
   |               opencode.ts (opencode acp), demo.ts (scripted)
   |  core/        runtime (timeline, prompts, queue, background work), limit policy,
   |               account moves, reset dialog, lanes, race, check, commit draft
   |  services/    files, git, pull requests, terminal, usage, limits, phone, devices,
   |               updates, customize
        |  WebSocket /__sable, RPC methods defined in shared/protocol.ts
Interface (src/)                  React 19 + TypeScript + zustand
   |  state/       store, actions (everything the UI may ask the bridge), hooks
   |  features/    one folder per area (timeline, composer, rail, sidebar, settings...)
   |  ui/, icons/, art/, styles/   primitives, icons, backdrop and motion, tokens
Phone app (mobile/)               Capacitor + React, talks to the bridge's phone service
```

Every agent is normalised into one timeline model (`TimelineItem`: user, text, thinking, tool, notice, turn). The interface never branches on the provider except for marks and colour.

| Concern | Where |
| --- | --- |
| Shared contract (RPC methods, types) | `shared/protocol.ts` |
| Bridge, RPC handlers, sessions | `server/app.ts` |
| Session timeline and queue | `server/core/runtime.ts` |
| Limits and account switching | `server/core/limit-policy.ts`, `server/accounts/folders.ts` |
| Account order (use first) | `shared/use-first.ts`, `src/features/accounts/order.ts` |
| Moving a chat to another account | `server/core/move-context.ts`, `server/accounts/handover.ts` |
| Limit reset in Claude Code's dialog | `server/core/reset-console.ts`, `server/util/console.ts` |
| Claude Code, Codex, OpenCode, Demo | `server/providers/claude.ts`, `codex.ts`, `opencode.ts`, `demo.ts` |
| Pull requests, commit draft | `server/services/pulls.ts`, `server/core/commit-draft.ts` |
| Customize Devpilot | `server/services/custom.ts`, `src/features/customize/` |
| Conversation view (turns, steps, live line, navigator) | `src/features/timeline/` |
| Store and actions | `src/state/store.ts`, `src/state/actions.ts` |
| Design tokens and primitives | `src/styles/tokens.css`, `src/styles/ui.css`, `src/ui/` |
| Phone app | `mobile/src/` |

## Notes for agents working on this repo

Read [CLAUDE.md](CLAUDE.md) first: it says which file of [`docs/agents`](docs/agents) holds the notes for your task, the working rules and the design language (monochrome surfaces, no new colours, no emoji, sentence case, no decoration on controls). The rules that matter most:

- **One dev server.** One is usually already running on `http://localhost:5173` (or 5174): reuse it. `pnpm dev` uses the real profile in `~/.sable`; for tests and screenshots use `node scripts/dev-test.mjs`, which uses a throwaway folder.
- **The Demo agent, not real turns.** Real Claude Code, Codex or OpenCode turns spend the owner's quota, and so do the smoke scripts in `scripts/`: run them only with an explicit go-ahead.
- **Shared files need a reason.** `shared/`, `src/state`, `src/styles`, `src/ui`, `src/icons`, `src/art` and `src/app` are shared; change them only when the task calls for it.
- **The store, narrowly.** Subscribe to what you show (`useStore(s => s.data[id]?.items[itemId])`). Items are immutable: change one by replacing it. Use `rev` or `changedSince`, never item identity, to see changes.
- **Platform guards.** Windows-only and macOS-only calls sit behind a `process.platform` check. Never touch signing identities.
- **Check before you finish:** `pnpm typecheck` and `pnpm test`. For interface work, look at the result: `node scripts/shot.mjs` takes headless screenshots, and `http://localhost:5173/?gallery` shows every control in every state.

## Trademarks

Devpilot is an independent project and is not affiliated with or endorsed by Anthropic or OpenAI. Claude and Claude Code are trademarks of Anthropic; OpenAI and Codex are trademarks of OpenAI. The Claude and Codex marks shown next to each agent come from [`@lobehub/icons-static-svg`](https://github.com/lobehub/lobe-icons) (MIT) and are used only to identify those products. OpenCode is an independent open-source project; its mark in Devpilot is plain geometry, used only to identify it.

## License

[MIT](LICENSE)
