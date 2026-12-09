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
  Context panel do ("12 saved · RelateDB 1.5.0", `src/features/knowledge/MemoryPanel.tsx`). The captions and publish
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
| Building on an existing project is allowed "as long as the work you submit for judging is new" | announcement | ok. Devpilot is based on Sable: the publish texts say what is new |
| Where the video must be hosted (YouTube, Vimeo) and whether it must be public | not found in an official source | unconfirmed: check the Rules tab on relate.devpost.com when signed in |

## The film's captions

| Copy id | Claim | Source | Status |
| --- | --- | --- | --- |
| open.1 | (a question) "What did your agents learn yesterday?" | none needed | ok |
| open.2 | A new chat starts without what earlier chats learned | DEMO.md line 13: "The disabled comparison yields zero memory context"; README line 41 (memory exists "so a fresh conversation can retrieve relevant constraints even after Devpilot restarts") | careful: framing of the problem without Devpilot's memory; an agent's own instruction files are not counted |
| open.3a to 3c | An agent's work holds decisions, the files they touch, failed tests | SCHEMA.md lines 7 to 20 (Memory, File, Task, Evidence); FAILURE-LEARNING.md line 3 | ok |
| open.5 | Connected, those things reach a new chat | SCHEMA.md line 41: "A request naming only a file can reach a decision through a task that modified the file" | ok |
| title.2 | Devpilot connects context with Relate by Neo4j | README lines 39 to 51; ARCHITECTURE.md | ok |
| app.1 | One calm place for Claude Code and Codex | README line 3: "gives them one calm place to work" | ok (OpenCode too where installed; not mentioned, not denied) |
| app.2, app.3 | Your agents do the work. Devpilot shows it. | README line 3, verbatim | ok |
| relate.1 | "One graph, shared": Claude Code and Codex share one graph | README line 41: "share local knowledge across Claude Code, Codex and their accounts"; ARCHITECTURE.md line 28: "The active project-wide graph is shared by all opted-in local agents and accounts" | careful: one graph per project, after the project opts in (SECURITY.md line 3: "Memory is off for new projects") |
| relate.2 | Relate, embedded, on your machine | see Relate above; ARCHITECTURE.md line 32: stores live under the app's data folder | ok |
| memory.2 | Claude Code records a decision linked to `checkout.ts` | DEMO.md walkthrough step 2: "Ask it to record the architectural decision through its project memory tool and cite `checkout.ts`"; README line 41: "connects decisions and conventions to tasks, files and evidence" | ok (in the footage the agent's turn is a scripted replay: see end.notice) |
| memory.3 | After a restart, a new Codex chat receives it | DEMO.md steps 3 and 4: "Quit and restart Devpilot. Start a fresh Codex conversation… The Context panel shows the memories delivered"; README line 41 | ok. Draft said "finds it": delivery is automatic, so "receives" |
| codebase.1 | (a question) "What depends on this function?" | CODEBASE.md line 9: "Analyze impact traces incoming and outgoing relationships" | ok |
| codebase.2 | The graph holds declarations, imports, calls, tests and Git history | CODEBASE.md line 3: "connects declarations, imports, call sites, likely related tests, Git history and Phase 1 project memory in the same RelateDB store" | ok |
| codebase.3 | Follow the calls to the related tests | README line 47: "follow imports and calls, trace impact to related tests"; CODEBASE.md line 50: the graph reports a test as "a likely association" | ok. Draft said "the test it affects": the graph does not claim a test is affected, so "related" |
| handover.2 | A switch carries the objective, open work, test results and decisions | README line 49: "can carry the objective, observed verification, pending work and related decisions to the next agent"; HANDOVER.md line 3: "test outcomes and graph-linked decisions" | ok |
| handover.3 | An unfinished handover survives a restart | README line 49: "shows unfinished transfers after restart"; HANDOVER.md line 11: "A prepared transfer remains recoverable after restart" | ok |
| failures.2 | It keeps what failed, what was tried and what passed | README line 51: "Inspect unsuccessful attempts, later comparable verification"; FAILURE-LEARNING.md line 3: "a previous failed approach and the observed check that passed after a later attempt" | ok |
| failures.3 | Found before an agent investigates again | README line 51: "before repeating an investigation" | ok |
| graph.1 | One graph for Claude Code and Codex and all their accounts | ARCHITECTURE.md line 28; README line 41; four features in one store: CODEBASE.md line 3, SCHEMA.md lines 65 and 69 | careful: per project. Draft said "Every agent": OpenCode only receives bounded context (ARCHITECTURE.md line 3), so "Two agents" |
| montage.race | `/race` gives one task to both agents, each in its own copy of the repo | README line 21; CLAUDE.md line 47 | ok |
| montage.widget | Agents can answer with widgets (charts, diagrams, forms) in the answer | README line 25 (`show_widget`) | ok |
| montage.check | "Check with Codex" has the other agent review a turn's changes | README line 21; CLAUDE.md line 112 | ok |
| montage.subagents | Each agent can hand a task to the other as a sub-agent | README line 21; CLAUDE.md line 33 | ok |
| montage.phone | An Android app follows and steers chats | README line 29 | ok |
| montage.accounts | Several accounts per agent, their limits in view | README line 31 | ok (Demo accounts in the footage are made up: CLAUDE.md line 357) |
| montage.usage | Plan windows, their resets and whether you are on pace | README line 35 | ok |
| montage.review | Review comments on diffs, sent as one review | README line 55; CLAUDE.md line 46 | ok |
| montage.triage | One deck of every permission and question waiting | README line 65; CLAUDE.md line 35 | ok |
| montage.until | `/until <check>`: the agent keeps going until the check passes | README line 66; CLAUDE.md line 37 | ok (within rounds and a usage budget) |
| montage.compare | A page captured before and after a turn, compare slider | README line 67; CLAUDE.md line 36 | ok |
| montage.lanes | A chat started where another works gets its own worktree and branch | README line 68; CLAUDE.md line 38 | ok (optional) |
| montage.pulls | Pull requests from the Changes tab, with their checks | README line 73 | ok |
| montage.browser | A browser with tabs next to the conversation | README line 72 | ok |
| montage.terminal | Project scripts in the Terminal tab | README line 64 | ok |
| montage.navigator | A navigator for long conversations | README line 60; CLAUDE.md line 60 | ok |
| montage.customize | Ask an agent to restyle Devpilot (`/customize`) | README line 63 | ok |
| end.2 | Built with Relate by Neo4j | README lines 39 to 51; root `package.json` line 193 | ok. Draft said "Built on": the project intelligence is built on Relate, the app as a whole is not |
| end.3 | The code is at github.com/mylife-as-miles/DevPilot | `gh api repos/mylife-as-miles/DevPilot`: `"private": false`, `"visibility": "public"`, license MIT (checked 9 Dec 2026) | ok |
| end.notice | Agent turns are scripted (the Demo agent, and controlled stand-ins for Claude Code and Codex) on sample projects and accounts; the Relate stores and searches are real | DECISIONS.md "Footage"; SHOTS.md ("Demo agent or the smokes' controlled provider", "real RelateDB stores written through the app's own RPC methods"); TEAM.md "No real agents"; CLAUDE.md line 357 (Demo accounts are made-up people with made-up limits) | ok if the captures keep to SHOTS.md. Capture agents: say so in your notes if any shot breaks it |

## The publish texts (beyond the captions)

| Claim | Source |
| --- | --- |
| Devpilot runs the Claude Code and Codex CLIs you have installed and signed in, and OpenCode where installed; it has no model or account of its own | README line 3 |
| Devpilot is based on Sable (MIT) | README line 206; repository license MIT |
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
| memory.3 | "Codex finds it." | the memory is delivered, not searched for | "Codex receives it." |
| codebase.3 | "the test it affects" | the graph reports a likely association, not an effect | "the related tests" |
| graph.1 | "Every agent." | OpenCode gets bounded context, not the graph's tools | "Two agents." |
| end.2 | "Built on Relate by Neo4j." | the app is based on Sable; its intelligence is built with Relate | "Built with Relate by Neo4j." |
| everywhere | token savings, faster or better coding | the docs say no live token or task comparison was measured (DEMO.md line 13, HANDOVER.md line 95) | never claimed |
| publish texts | anything about signed-in Claude Code or Codex runs of the intelligence features | unverified (TESTING.md line 23) | said as a limitation |
