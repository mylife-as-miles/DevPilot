# Shot list

The agreement between the capture agents and the scene agents. A scene uses a capture by its name through `clip()`
(`src/clip.ts`); until the capture exists the clip shows a striped placeholder, so scenes are built before the
footage is there. Names are fixed; regions are named here and measured by the capture agent. A capture agent who
cannot make a shot honestly says so in its notes instead of faking it, and may add shots (prefix kept).

Every capture: the real app (`node scripts/dev-test.mjs`-style server on a throwaway profile or the UI smokes' own
`startServer`/`createStaticServer`), 1440x900 at device scale 2, Demo agent or the smokes' controlled provider,
real RelateDB stores written through the app's own RPC methods. Nothing personal, no Claude model identifiers.

## Relate (owner: capture-relate; used by scenes-relate)

The four RelateDB features live in the side panel's Context tab (`src/features/rail/ContextTab.tsx`). Seed them as
`docs/intelligence/DEMO.md` and the UI smokes (`scripts/*-ui-smoke.ts`, `intelligence-ui-smoke.ts`) do: the checkout
fixture, a decision saved by one agent and found by the other.

| Name | Kind | What | Regions |
| --- | --- | --- | --- |
| `relate-context` | still | A chat with the side panel open on Context: the four sections visible (memory, codebase, handover, failures) | `rail`, `memory`, `codebase`, `handover`, `failures`, `chat` |
| `relate-enable` | seq ≤4 s | Enabling project memory in Context (the click and the panel coming alive) | `button`, `panel` |
| `relate-memory` | still | Project memory with real saved memories: an architectural decision by one agent, a rule by the other; one opened showing session, agent, timestamp and affected file | `list`, `row-decision`, `row-rule`, `detail`, `provenance` |
| `relate-memory-search` | seq ≤6 s | A search in project memory typed and its results appearing | `field`, `results` |
| `relate-delivered` | still | A new chat of the OTHER agent where Context shows the memories delivered to it, beside the conversation | `delivered`, `chat`, `agent-mark` |
| `relate-codebase` | still | Codebase graph built for the sample project: status, files and symbols counted | `panel`, `status`, `counts` |
| `relate-codebase-build` | seq ≤6 s | Building the codebase graph (progress to done) | `panel` |
| `relate-codebase-explore` | still | The code graph explorer on a symbol: its callers, callees or impact | `explorer`, `symbol`, `impact` |
| `relate-codebase-impact` | seq ≤6 s | Moving through the explorer: symbol → impact or history | `explorer` |
| `relate-handover` | still | Intelligent handover: a task with its checkpoint (objective, todos, files, tests) | `panel`, `task`, `checkpoint` |
| `relate-handover-preview` | still | The preview of what the next agent receives | `preview` |
| `relate-handover-continue` | seq ≤6 s | The other agent continuing the task (the controlled provider's reply landing) | `chat`, `panel` |
| `relate-failures` | still | Engineering experience: a recorded failure (command, error) and what fixed it | `panel`, `failure`, `fix` |
| `relate-failures-search` | seq ≤6 s | Finding a past failure by search | `field`, `results` |

## The app (owner: capture-app; used by scenes-story)

| Name | Kind | What | Regions |
| --- | --- | --- | --- |
| `app-home` | still | Home: the field, the composer, the sidebar with a few Demo chats in projects | `composer`, `sidebar`, `send`, `mark` |
| `app-type` | seq ≤4 s | Typing a prompt on home | `composer` |
| `app-send` | seq ≤4 s | The send: the signal leaves the key, home hands over to the chat | `composer`, `send` |
| `app-turn` | seq ≤8 s | A live turn with checkpoints (Demo `refactor`): live line, steps folding | `timeline`, `live` |
| `app-done` | still | The finished turn: the "Worked" line, changed files, the answer, the acts row | `worked`, `answer`, `acts` |
| `app-models` | still | The composer's model panel open with both agents' models (Demo models only, no Claude ids) | `panel`, `phrase` |
| `app-rail` | still | The side panel open on Changes with a diff | `rail`, `diff` |
| `app-m-<id>` | still or seq ≤3 s | One per montage feature in `src/copy.json` (`montage.<id>`): race, widget, check, subagents, phone, accounts, usage, review, triage, until, compare, lanes, pulls, browser, terminal, navigator, customize, and from the website's list: spare (`/spare` holding a message), away (the "While you were away" card on home), stopall ("Stop all chats" in the palette and the stopped chats' Resume), tracked (a tracked job's row and the chat's working line, Demo `night`), steer (a queued message in the tray and a steered one waiting at the turn's end). Each frames that feature in use, honestly. Phone: a capture of the phone app's web build at phone width if it can be built here, else Settings › Phone with the pairing code (say which) | `focus` (the feature's own rectangle) |
