# Facts

Every factual claim the film and the publish texts make, with its source. Line numbers are those of this checkout
(README.md, CLAUDE.md and `docs/intelligence/*.md` at the repository root). Relate's own facts cite Neo4j's and
Relate's official pages, read on 9 Dec 2026, and the `@relate/relate` package as installed
(`node_modules/@relate/relate/README.md`, `package.json`). A claim with no source is cut, and is listed at the end.

Status: **ok** the claim matches its source as written; **careful** true with the condition in the note, which the
publish texts state and the film leaves to its end notice.

## Naming

- The product is **Relate**, "Relate by Neo4j" in Neo4j's own words. Its site is relatedb.ai and its code is at
  github.com/relatedb/relate. Neo4j's pages never call it "RelateDB" as a product name. Devpilot's docs and the app's
  Context panel do ("12 saved · RelateDB 1.5.0", `src/features/knowledge/MemoryPanel.tsx`). Since 9 Dec the
  README no longer names the store: it says "a knowledge graph on your computer" (line 41) and "the local project
  graph" (lines 45 and 49). `docs/intelligence` still documents RelateDB as the store (ARCHITECTURE.md lines 15 and
  40 to 44, SCHEMA.md lines 1 to 3, DEMO.md line 13), so the technology is cited there. The captions and publish
  texts say **Relate** (and "Relate by Neo4j" where the sponsor is named). The footage may show "RelateDB 1.5.0" in
  the panel's status line, which is the app's real label and is left as it is.
  - https://neo4j.com/blog/news/meet-relate-by-neo4j-an-embedded-database-for-ai-agents/ (title "Meet Relate by
    Neo4j: An Embedded Database for AI Agents", 11 Nov 2026)
  - https://neo4j.com/labs/genai-ecosystem/relate/ ("Relate: The Embedded, Agent-Native Graph Database")
- The theme is "Context, Connected". Captions write it in sentence case ("Context, connected"), as the type rules ask.

## Relate (official sources)

| Claim | Source | Status |
| --- | --- | --- |
| Relate is an embedded graph database | Neo4j blog, "Meet Relate by Neo4j": "an open-source, embedded graph database that keeps the connections along with the facts". relatedb.ai: "an open-source embedded database for AI agents". `@relate/relate` README line 3: "An embedded graph database for Node.js" | ok |
| Written in Rust | Neo4j Labs page: "an embedded, in-memory property-graph engine written in Rust". Neo4j blog: "Relate is a new Rust implementation, built on twenty years of Neo4j graph experience". github.com/relatedb/relate README | ok |
| Speaks Cypher 25 | Neo4j Labs page: "the Cypher 25 dialect (superset of GQL and openCypher)". relatedb.ai: "It runs openCypher, GQL and Cypher 25, and is tested against the openCypher TCK". Neo4j blog: "more than 30k test scenarios for openCypher, Cypher 25 and GQL" | ok |
| Apache-2.0 | Neo4j Labs page: "Relate is open source (Apache License 2.0)". github.com/relatedb/relate README: "Apache-2.0". `@relate/relate` `package.json` `"license": "Apache-2.0"`. Shipped with Devpilot as `docs/intelligence/licenses/Relate-Apache-2.0.txt`; ARCHITECTURE.md line 44 | ok |
| Runs in-process, no server | `@relate/relate` README line 3: "Query it in Cypher, in-process, no server, no network, nothing to deploy" (an em dash in the original). relatedb.ai: "relate runs inside your application". Neo4j blog: "there's no server to deploy", it "starts and stops with your application" | ok |
| In Devpilot it runs in a dedicated owner process per project graph, not in the window's process | ARCHITECTURE.md line 34: "Opening a graph starts one dedicated process with one writer and one reused connection"; line 42: "The Electron executable runs the owner in Node mode" | ok. So the film says "embedded" and "on your machine", never "inside the window" |
| The package is `@relate/relate`, pinned at 1.5.0 | Neo4j Labs page: "npm install @relate/relate". Root `package.json` line 193 `"@relate/relate": "1.5.0"`. ARCHITECTURE.md line 40 | ok |
| Its Node client loads the native library through Koffi | `@relate/relate` `package.json` description "Relate Node.js client (C ABI via koffi)"; ARCHITECTURE.md lines 40 to 42 | ok |
| 1.5.0's handles have no public close methods | IMPLEMENTATION.md line 39 | ok |

## The hackathon (official source)

Devpost refuses automated reads of relate.devpost.com (HTTP 403), so these come from Neo4j's announcement:
https://neo4j.com/blog/graph-database/announcing-the-relate-by-neo4j-hackathon-2026-build-ai-agents-on-an-embedded-graph-database/
and https://neo4j.com/?p=437988 (Neo4j's event page, 11 Nov 2026).

| Claim | Source | Status |
| --- | --- | --- |
| Name: Relate by Neo4j Hackathon 2026, on Devpost (relate.devpost.com) | announcement | ok |
| Theme "Context, Connected": "agents that understand how your data connects" | announcement | ok |
| Submissions close Fri 11 Dec 2026, 6 PM Pacific; judging closes 16 Dec; winners 17 Dec | announcement; event page | ok |
| Judged equally on creativity, usefulness, completeness, clarity, effective use of connected context, and how fully it leverages AI and agentic capabilities | announcement | ok |
| Asked for: a project description, "a link to your public GitHub repo with a README that shows others how to set it up", "a 1-2 minute demo video (a screen share is fine)", "working code, or the prompts you used with Relate" | announcement | ok |
| Building on an existing project is allowed "as long as the work you submit for judging is new" | announcement | ok. The repository starts from the import of an existing app (commit `e4eb997`): DEVPOST.md says which work was done for judging, and its paragraph on the app's origin awaits the author |
| Where the video must be hosted (YouTube, Vimeo) and whether it must be public | not found in an official source | unconfirmed: check the Rules tab on relate.devpost.com when signed in |

## The website's lines

The launch beats take the website's own words (`apps/landing/index.html`, `apps/landing/src/content.ts`, at this
checkout). The website's own rule (`content.ts` lines 1 to 4) is that its lists say only what Devpilot does today,
from the README and CLAUDE.md; each line below is checked again against those.

| Website line | Where on the site | Behind it |
| --- | --- | --- |
| "Your coding agents, in one calm place." | `index.html` line 53, the h1 | README line 3: "gives them one calm place to work" |
| "Everything the CLIs can do, finally in view." | line 115, the features' h2 | README line 3 (a conversation that shows what the agent is doing, a side panel with changes, files, browser, terminal, sub-agents); README lines 59 to 77 |
| "Sub-agents work on. You're pinged when it matters." | line 129 | README line 62 (sub-agents keep working after a turn ends); README line 29 (a notification when a turn finishes or needs you); CLAUDE.md line 122 ("This chat needs you") |
| "Built for chats that run all night." | line 174 | README line 77 (long chats stay fast); CLAUDE.md line 334 (0.2.67: "he runs long autonomous nights") |
| "$0. No account. No markup." | line 228 | README line 3 ("no model or account of its own"); README line 206 (MIT); `content.ts` lines 67 and 71 (no markup, no credits; free and open source under MIT, no account to create) |
| "Everything is included." | line 282, h3 over the tiles | `index.html` line 283 ("No tiers and no trial"); README line 206 (MIT) |
| "Your whole desk, in your pocket." | line 312 | README line 29 (the phone follows and steers your chats) |
| "Give your agents one calm place." | line 337, the last h2 | README line 3 |
| "Free and open source." | line 338 | README line 206 (MIT); `content.ts` line 71 |
| "Why did we build it this way?" | line 95, the h2 of `#project-memory` (added 9 Dec) | README line 41; DEMO.md lines 30 to 32 |
| "Devpilot keeps a local knowledge graph on your computer. It connects decisions to the tasks, files and sessions they came from." | line 96 | README line 41 ("Devpilot stores a knowledge graph on your computer for each enabled project"); ARCHITECTURE.md line 32 (stores under the app's data folder); SCHEMA.md lines 7 to 20 |
| "Say Claude Code records why checkout must return both total and currency. When you ask Codex to add discounts in a fresh chat, it can find that decision through the checkout file, even after you restart Devpilot." | line 97 | README line 41 ("can follow the file back to the task that changed it and recover the decision … even after a restart"); DEMO.md lines 30 to 32 |
| The figure "How a checkout decision is found": File `checkout.ts` → Task that touched this file → Decision recorded during the task → Source of the decision, the original Claude Code session | lines 100 to 105 | SCHEMA.md lines 26 to 41 (the retrieval path `(:File)<-[:MODIFIED]-(:Task)-[:PRODUCED_MEMORY]->(m:Memory)`; "A request naming only a file can reach a decision through a task that modified the file"); README line 41 ("You can inspect the session that recorded the decision"); DEMO.md line 31 |
| Feature names: "A navigator for long chats", "/until it passes", "Race two agents", "Lanes", "The triage deck", "Before and after", "Review comments", "Spare quota" | `content.ts` lines 15 to 22 (`FEATURES`) | per montage row below |
| Tile names: "Phone remote", "Several accounts", "Limits in view", "Widgets in answers", "Customize the look" | `content.ts` lines 107 to 116 (`TILES`) | per montage row below |
| Release names: "While you were away", "Stop all chats", "Queued or steered", "Tracked work" | `content.ts` lines 35, 36, 45, 46 (`CHANGELOG`) | per montage row below |

No line frames Relate, or anything else, as new: no "new", "now with", "introducing" or "latest" (the author, 9 Dec:
Relate is a feature like the rest and the film's main highlight). The film never mentions the hackathon.

## The film's captions

| Copy id | Claim | Source | Status |
| --- | --- | --- | --- |
| open.1 | (a question) "What did your agents learn yesterday?" | none needed | ok |
| open.2 | A new chat starts without what earlier chats learned | DEMO.md line 13: "The disabled comparison yields zero memory context"; README line 41 (with memory, "A fresh chat about checkout, for example, can follow the file back to the task that changed it and recover the decision") | careful: framing of the problem without Devpilot's memory; an agent's own instruction files are not counted |
| open.3a to 3c | An agent's work holds decisions, the files they touch, failed tests | SCHEMA.md lines 7 to 20 (Memory, File, Task, Evidence); FAILURE-LEARNING.md line 3 | ok |
| open.5 | Connected, those things reach a new chat | SCHEMA.md line 41: "A request naming only a file can reach a decision through a task that modified the file" | ok |
| title.2 | "Your coding agents, in one calm place." (the website's h1) | README line 3: "gives them one calm place to work"; `index.html` line 53 | ok |
| app.1 | "Everything the CLIs can do, finally in view." (the website's h2) | README line 3: Devpilot runs the agents' own CLIs and shows what they do (a conversation that shows what the agent is doing, changes, files, a browser, a terminal, sub-agents); README line 59: messages, thinking, commands, edits with diffs, searches, sub-agents and workflows, MCP tools, plans and todos in one timeline; `index.html` line 115 | careful: a launch line, not a feature-by-feature promise; the app shows what the CLIs report, which is the claim |
| app.2, app.3 | Your agents do the work. Devpilot shows it. | README line 3, verbatim | ok |
| relate.1 | "Context, connected.": the theme as Devpilot's project intelligence does it, decisions connected to the tasks, files and sessions they came from | README line 41 ("Devpilot stores a knowledge graph on your computer for each enabled project"); `index.html` line 96 ("It connects decisions to the tasks, files and sessions they came from"); SCHEMA.md line 41; the theme's wording from Neo4j's announcement (above) | ok. It echoes open.5 "Unless they are connected." The shared graph is said by graph.1 |
| relate.2 | Relate by Neo4j, embedded, on your machine | see Relate above (embedded, in-process, no server); README line 41 ("a knowledge graph on your computer"); the store is RelateDB in `docs/intelligence`: ARCHITECTURE.md line 40 (the pinned RelateDB Node.js client 1.5.0) and line 32 (stores under the app's data folder), DEMO.md line 13 ("a real RelateDB store") | ok. "Embedded", never "inside the window": the graph runs in an owner process of its own (ARCHITECTURE.md line 34) |
| memory.1 | (a question, the website's project-memory h2) "Why did we build it this way?" | `index.html` line 95 | ok |
| memory.2 | "Claude Code records why, during the task.": the decision is recorded during the task, by Claude Code | `index.html` line 97 ("Say Claude Code records why…") and line 104 ("Decision recorded during the task"); DEMO.md line 30 ("Ask it to record the architectural decision through its project memory tool and cite `checkout.ts`"); SCHEMA.md lines 7 to 20 (`Task` -[:PRODUCED_MEMORY]-> `Memory`) | ok (in the footage the agent's turn is a scripted replay: see end.notice) |
| memory.3 | "After a restart, Codex finds it through checkout.ts." | README line 41 ("can follow the file back to the task that changed it and recover the decision … even after a restart"); `index.html` line 97 ("it can find that decision through the checkout file, even after you restart Devpilot"); SCHEMA.md line 41; DEMO.md lines 31 and 32 (restart; a fresh Codex conversation asked to add discounts to `checkout.ts`; "The Context panel shows the memories delivered") | careful: Devpilot's retrieval follows the file and delivers the decision into Codex's chat; "finds" is the website's word, as the scene shows the lookup walking that path |
| codebase.1 | (a question) "What depends on this function?" | CODEBASE.md line 9: "Analyze impact traces incoming and outgoing relationships" | ok |
| codebase.2 | The graph holds declarations, imports, calls, tests and Git history | CODEBASE.md line 3: "connects declarations, imports, call sites, likely related tests, Git history and Phase 1 project memory in the same RelateDB store" | ok |
| codebase.3 | Follow the calls to the related tests | README line 47: "follow imports and calls, trace impact to related tests"; CODEBASE.md line 50: the graph reports a test as "a likely association" | ok. Draft said "the test it affects": the graph does not claim a test is affected, so "related" |
| handover.2 | A switch carries the objective, open work, test results and decisions | README line 49: "can carry the objective, observed verification, pending work and related decisions to the next agent"; HANDOVER.md line 3: "test outcomes and graph-linked decisions" | ok |
| handover.3 | "Switch agents mid-task. Codex starts from the checkpoint.": a switch of agent during an open task, and the receiving agent starts from the durable checkpoint | HANDOVER.md line 3: "Devpilot can transfer an open task between provider conversations using a durable checkpoint. The receiving agent can see the original objective, unresolved work …"; README line 49: "A provider switch can carry the objective, observed verification, pending work and related decisions to the next agent" | ok. Replaced "An unfinished handover survives a restart" (README line 49, HANDOVER.md line 11, still true and still shown by the restart's picture) in the third judges' round: memory.3 already said "restart" |
| feature.memory, feature.codebase, feature.handover, feature.failures | The four features' own names over their sections: "Project memory", "Codebase graph", "Intelligent handover", "Engineering experience" | the app's Context tab names them so: HANDOVER.md line 7 ("**Context → Intelligent handover** … Project memory and Codebase graph have independent controls"); README lines 47, 49 and 51 ("**Context → Codebase graph**", "**Context → Intelligent handover**", "**Context → Engineering experience**") | ok |
| failures.2 | It keeps what failed, what was tried and what passed | README line 51: "Inspect unsuccessful attempts, later comparable verification"; FAILURE-LEARNING.md line 3: "a previous failed approach and the observed check that passed after a later attempt" | ok |
| failures.3 | Found before an agent investigates again | README line 51: "before repeating an investigation" | ok |
| graph.1 | One graph for Claude Code and Codex and all their accounts | ARCHITECTURE.md line 28; README line 41; four features in one store: CODEBASE.md line 3, SCHEMA.md lines 65 and 69 | careful: per project. Draft said "Every agent": OpenCode only receives bounded context (ARCHITECTURE.md line 3), so "Two agents" |
| montage.race | `/race` gives one task to both agents, each in its own copy of the repo | README line 21; CLAUDE.md line 47 | ok |
| montage.widget | Agents can answer with widgets (charts, diagrams, forms) in the answer | README line 25 (`show_widget`) | ok |
| montage.check | "Check with Codex" has the other agent review a turn's changes | README line 21; CLAUDE.md line 112 | ok |
| montage.subagents | Each agent can hand a task to the other as a sub-agent | README line 21; CLAUDE.md line 33 | ok |
| montage.phone | "Phone remote" (website tile): an Android app follows and steers chats | README line 29 ("Your phone as a remote"); `content.ts` line 107 | ok |
| montage.accounts | "Several accounts" (website tile): several accounts per agent, the chat continues on the next at a limit | README line 31 ("Several accounts per agent, and their limits in view"); `content.ts` line 108 | ok (Demo accounts in the footage are made up: CLAUDE.md line 357) |
| montage.usage | "Limits in view" (website tile): each account's plan windows, their resets and the pace | README line 31 ("their limits in view"), line 35 (Settings › Usage); `content.ts` line 109 | ok |
| montage.review | Review comments on diffs, sent as one review | README line 55; CLAUDE.md line 46 | ok |
| montage.triage | "The triage deck" (website feature): every permission and question waiting across chats | README line 65; CLAUDE.md line 35; `content.ts` line 19 | ok |
| montage.until | "/until it passes" (website feature): the agent keeps going until the check passes | README line 66; CLAUDE.md line 37; `content.ts` line 16 | ok (within rounds and a usage budget) |
| montage.compare | A page captured before and after a turn, compare slider | README line 67; CLAUDE.md line 36 | ok |
| montage.lanes | "Lanes" (website feature): a chat started where another works gets its own worktree and branch | README line 68; CLAUDE.md line 38; `content.ts` line 18 | ok (optional) |
| montage.pulls | Pull requests from the Changes tab, with their checks | README line 73 | ok |
| montage.browser | A browser with tabs next to the conversation | README line 72 | ok |
| montage.terminal | Project scripts in the Terminal tab | README line 64 | ok |
| montage.navigator | "A navigator for long chats" (website feature) | README line 60; CLAUDE.md line 60; `content.ts` line 15 | ok. Five words, one over the montage's four, kept as the website names it |
| montage.customize | "Customize the look" (website tile): ask an agent to restyle Devpilot (`/customize`) | README line 63; `content.ts` line 116 | ok |
| montage.spare | "Spare quota" (website feature): `/spare` holds a message until an account has weekly quota that would expire unused | README line 31 ("Spare quota that would expire unused can run queued work (`/spare`)"); CLAUDE.md line 41 (Spare); `content.ts` line 22 | ok |
| montage.away | "While you were away": after a long absence one card on home says what finished, what changed and what waits | CLAUDE.md line 335 (0.2.67); `index.html` line 132; `content.ts` line 35 | ok |
| montage.stopall | "Stop all chats": one command stops every running turn and its background work; each chat can resume | CLAUDE.md line 336 (0.2.67); `content.ts` line 36 | ok (servers keep running) |
| montage.tracked | "Tracked work": builds and test runs an agent starts outside its own tools show as work | CLAUDE.md lines 201 and 202 (0.2.41, `track_work`); `content.ts` line 46 | ok (Claude Code and Codex, not OpenCode) |
| montage.steer | "Queued or steered": a message sent mid-turn is queued for the next turn or steered into this one | README line 70 ("queueing and steering"); CLAUDE.md line 232 (0.2.45); `content.ts` line 45 | ok |
| montage.ch1 | "Everything is included." (website h3) | `index.html` lines 282 and 283; README line 206 (MIT) | ok. Taken because app.1 uses the features' h2 |
| montage.ch2 | "Sub-agents work on. You're pinged when it matters." (website h2) | see The website's lines | ok |
| montage.ch3 | "Built for chats that run all night." (website h2) | see The website's lines | ok |
| montage.ch4 | "Your whole desk, in your pocket." (website h2) | see The website's lines | ok |
| end.2 | "Give your agents one calm place." (the website's last h2) | README line 3; `index.html` line 337 | ok |
| end.3 | The code is at github.com/mylife-as-miles/DevPilot | `gh api repos/mylife-as-miles/DevPilot`: `"private": false`, `"visibility": "public"`, license MIT (checked 9 Dec 2026) | ok |
| end.4 | Free and open source; built with Relate by Neo4j | free and open source: README line 206 (MIT), `index.html` lines 228 and 338, `content.ts` line 71; Relate: ARCHITECTURE.md lines 40 to 44 and root `package.json` line 193 (README lines 39 to 51 describe the four features without naming the store) | ok. "Built with", not "Built on": the project intelligence is built with Relate, the app as a whole is not |
| end.notice | "Agent turns are scripted. Projects and accounts are samples. The Relate stores and searches are real." Every agent turn on screen, whether the Demo agent's or a controlled stand-in for Claude Code or Codex, is scripted | DECISIONS.md "Footage"; SHOTS.md ("Demo agent or the smokes' controlled provider", "real RelateDB stores written through the app's own RPC methods"); TEAM.md "No real agents"; CLAUDE.md line 357 (Demo accounts are made-up people with made-up limits) | ok if the captures keep to SHOTS.md. Capture agents: say so in your notes if any shot breaks it |

## The publish texts (beyond the captions)

| Claim | Source |
| --- | --- |
| Devpilot runs the Claude Code and Codex CLIs you have installed and signed in, and OpenCode where installed; it has no model or account of its own | README line 3 |
| (DEVPOST.md only, its wording awaiting the author) The repository starts from the import of an existing MIT app | commit `e4eb997` ("Initial Devpilot import"); LICENSE ("Copyright (c) 2026 Leonxlnx"); ARCHITECTURE.md line 44. The README and the website footer no longer name Sable (commit `01a40be`, 9 Dec), and neither does YOUTUBE.md or the film |
| Free and open source under MIT, no account to create, no markup | README line 206; `content.ts` lines 67 and 71; `index.html` lines 228 and 338 |
| It runs on the plans you already pay for | `index.html` line 139; `content.ts` line 67; README line 118 (the agents' own sign-in) |
| Windows and Linux today; macOS is experimental; this is a preview, the Windows installer unsigned | `index.html` lines 167 and 348; `content.ts` lines 75 and 79 |
| The rest of the app (everything not built on Relate) came with the import (`shared/away.ts`, `server/core/track.ts`, `QueueTray.tsx` first appear in `e4eb997`) | `git log` on those files |
| The project intelligence starts from commit `e4eb997`, the import of the existing app, on 6 Dec 2026 | IMPLEMENTATION.md line 5; `git log` (the clone is shallow: the author should confirm the history before the import) |
| Memory is off for new projects; the project opts in before capture or retrieval | SECURITY.md line 3; README line 43 |
| Search by category or agent, inspect the source, confirm, correct, archive, delete | README line 43 |
| Project, branch and worktree scopes | ARCHITECTURE.md line 28; SCHEMA.md lines 31 to 33 |
| Claude Code gets the tools through an in-process MCP server, Codex as app-server dynamic tools, OpenCode receives bounded context through ACP | ARCHITECTURE.md lines 3 to 5; CODEBASE.md lines 54 to 58 |
| 17 agent tools, named in DEVPOST.md | `server/providers/knowledge-tool.ts` (`name:` entries) |
| Schema version 6 on Relate 1.5.0; unique id constraints and indexes | SCHEMA.md lines 3 and 22 |
| The quoted retrieval query is part of the real path | SCHEMA.md lines 26 to 39 |
| One owner process per graph, one writer; four resident; 24 operations each; 5.5 s deadline; idle exit after 30 s | ARCHITECTURE.md line 34 |
| Codebase: TypeScript and JavaScript; restricted compiler host in a short-lived child process; staged generation published atomically; depth capped at five | CODEBASE.md lines 3, 34, 50 |
| Codebase limits: 8,000 files, 48 MiB per build, a four-minute deadline | CODEBASE.md line 87 |
| Prompt context of the code graph: 230 ms wait limit, 3,200-byte envelope | CODEBASE.md line 91 |
| Handover envelope 8 to 16 KiB; 650 ms for a checkpoint, 735 ms for the offer | HANDOVER.md lines 30 and 34 |
| Handover replay: 602 bytes of legacy text against 4,056 bytes of structured context on the same task; one more architectural decision recovered through the graph; exactly one acceptance across restart and a follow-up; about 166 ms preview and 325 ms to the receipt; no token or task-success comparison measured | HANDOVER.md line 95 |
| A resolution counts only with a later observed run of the same invocation; tests need a recognised passing result | FAILURE-LEARNING.md line 18; SCHEMA.md line 73 |
| Up to 300 failure episodes per project | FAILURE-LEARNING.md line 34 |
| No raw transcripts, source bodies, command output or credentials in the graph; phone and paired browsers have no intelligence RPC access | SECURITY.md lines 5 to 7 and 19; FAILURE-LEARNING.md line 69 |
| An unavailable graph leaves sends and agents working | SECURITY.md line 29 |
| Memory search, warm p95 5.43 to 6.69 ms at 250 and 1,000 memories (controlled benchmark, one machine) | BENCHMARK.md line 35 |
| All 114 intelligence tests passed in the final full run | TESTING.md line 11 |
| Packaged Linux x64 Electron smokes passed; Windows, macOS and Linux arm64 jobs did not run (GitHub billing lock) | TESTING.md lines 7, 38 |
| Signed-in provider runs are unverified (Claude Code signed out, a Codex request rejected its credential, OpenCode absent) | TESTING.md line 23; HANDOVER.md line 78 |
| Deterministic replays: `pnpm intelligence:demo`, `codebase:demo`, `handover:demo`, `failures:demo` | README lines 45, 49, 51; root `package.json` lines 34 to 39 |
| Future work: conflict detection, a graph view, routing from measured outcomes, more languages, native OpenCode tools | ARCHITECTURE.md line 50; CODEBASE.md line 48; HANDOVER.md line 76 |
| The release v0.2.72-preview.1 exists with Windows and Linux builds | `gh api repos/mylife-as-miles/DevPilot/releases`; README lines 5 to 11 |
| Trademark notice | README lines 200 to 202 |

## Cut or changed

| Where | Draft | Why | Now |
| --- | --- | --- | --- |
| open.3c | "The test that failed on Tuesday." | an invented day | "The test that failed." |
| relate.2 | "RelateDB, embedded." | not the product's official name | "Relate, embedded." |
| memory.3 | "Codex finds it." | the memory is delivered, not searched for | "Codex receives it."; since 9 Dec "Codex finds it through checkout.ts", the website's own words for the same path |
| codebase.3 | "the test it affects" | the graph reports a likely association, not an effect | "the related tests" |
| graph.1 | "Every agent." | OpenCode gets bounded context, not the graph's tools | "Two agents." |
| end.2 | "Built on Relate by Neo4j." | the app as a whole is not built on Relate; its intelligence is | "Built with Relate by Neo4j.", now on end.4 |
| title.2 | "Context, connected, with Relate by Neo4j." | the film is first Devpilot's launch: the title takes the website's h1 | "Your coding agents, in one calm place."; the theme moved to relate.1 |
| app.1 | "One calm place for Claude Code and Codex." | "one calm place" is now title.2 and end.2; a third time was too many | the website's "Everything the CLIs can do, finally in view." |
| relate.1 | "One graph, shared." | the bridge carries the theme | "Context, connected." (the shared graph stays in graph.1) |
| montage labels | "Phone as a remote", "Accounts and limits", "Usage and pace", "Everything waiting, one deck", "Until your check passes", "Lanes for parallel chats", "Navigate long chats", "Restyle it by asking" | the website's names lead where it has one | "Phone remote", "Several accounts", "Limits in view", "The triage deck", "/until it passes", "Lanes", "A navigator for long chats", "Customize the look" |
| end.notice | 26 words naming the Demo agent and the stand-ins for Claude Code and Codex | needed 7.1 s, the card holds it about 5 s | 16 words: "Agent turns are scripted" covers every turn, the Demo's and the stand-ins' alike |
| memory.1 to 3 | "Can Codex know what Claude Code decided?", "Claude Code records it, linked to checkout.ts.", "After a restart, Codex receives it." | the website's project-memory section (9 Dec) tells this story: a decision found through the file it touched | "Why did we build it this way?", "Claude Code records why, during the task.", "After a restart, Codex finds it through checkout.ts." |
| YOUTUBE.md | "Devpilot is based on Sable (MIT)." | removed from the README and the website footer (9 Dec) | removed |
| everywhere | "new", "now with", "introducing", "latest" about Relate or the app | the author: Relate is a feature like the rest, the film's main highlight, never announced as new | never said |
| everywhere | token savings, faster or better coding | the docs say no live token or task comparison was measured (DEMO.md line 13, HANDOVER.md line 95) | never claimed |
| publish texts | anything about signed-in Claude Code or Codex runs of the intelligence features | unverified (TESTING.md line 23) | said as a limitation |
