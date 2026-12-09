# Devpilot

**Tagline** (Devpost's one line): Your coding agents, in one calm place. Claude Code and Codex share one local graph
of decisions, code, handovers and past failures, built with Relate by Neo4j.

**Links**
- Code: https://github.com/mylife-as-miles/DevPilot (public, MIT)
- Preview builds: https://github.com/mylife-as-miles/DevPilot/releases/tag/v0.2.72-preview.1 (Windows x64 installer
  and portable, Linux x64 AppImage; a preview, not a stable release, and the Windows installer is unsigned)
- Video: (YouTube link), Devpilot's launch video, which is also this demo

> Every claim below has its source in `apps/launch-film/design/FACTS.md`. Before submitting, the author checks the
> lines marked "author:" and removes these notes.

## Inspiration

Coding agents learn a lot inside one conversation: why a decision was made, which file it touched, which test failed
and what finally made it pass. Start a new chat, switch from Claude Code to Codex in the middle of a task, or move
to another account at a plan limit, and that knowledge is gone or flattened into a summary.

Those pieces are related. A decision is about a file. The file was changed by a task. A failure was resolved by a
later check that passed. "Context, Connected" named the problem exactly: keep the relationships, not just the text,
and give them to whichever agent works next.

## What it does

Devpilot puts your coding agents in one calm place. It is a free, open-source desktop app (MIT, no account to
create) that runs the Claude Code and Codex CLIs you already have installed and signed in (and OpenCode, where you
have it), on the plans you already pay for. It has no model or account of its own: your agents do the work; Devpilot
shows it.

At its heart is project intelligence on Relate by Neo4j: one local graph per project, shared by Claude Code, Codex
and all their accounts. Memory is off for new projects; a project opts in from the Context side panel, and each
part has its own switch.

- **Project memory.** Decisions and conventions are stored linked to the tasks, files and evidence they came from,
  so a fresh conversation can retrieve the relevant constraints, even after Devpilot restarts. You can search by
  category or agent, inspect the source (session, agent, time, file), confirm a fact, record a correction, archive
  it or delete it. Memories can apply to the project, a branch or a worktree.
- **Codebase graph.** Devpilot indexes TypeScript and JavaScript into the same graph: declarations, imports, call
  sites, likely related tests, Git history and the project's memories. Search a declaration, follow imports and
  calls, and trace impact to related tests, with a source location for every hop. Choose a committed revision or a
  captured overlay of the worktree.
- **Intelligent handover.** Devpilot checkpoints an open task. When you switch agents, the next one can receive the
  objective, the observed test results, the pending work and the related decisions from the graph. Devpilot records
  whether the next agent accepted it and shows unfinished transfers after a restart.
- **Engineering experience.** Devpilot learns from observed test and build failures: what failed, which attempts
  did not work, and the later comparable check that passed. A fix counts only when a later run of the same command
  is observed to pass. An agent can find the episode by diagnostic, file or code symbol before it repeats an
  investigation.

The agents use the graph themselves. Claude Code gets 17 tools through an in-process MCP server and Codex gets the
same as app-server dynamic tools: `search_project_memory`, `remember_project_decision`, `remember_project_memory`,
`get_project_context`, `get_memory_evidence`, `search_code_symbols`, `get_code_file`, `get_code_symbol`,
`get_code_impact`, `get_code_history`, `get_active_task`, `save_task_checkpoint`, `get_handover_context`,
`find_previous_failures`, `get_failure_experience`, `record_failure_observation` and `record_failure_attempt`.
OpenCode receives the same bounded context in its prompt.

Everything else in the app comes from the desktop app Devpilot is based on (see "The work done for this hackathon"
below), under the names its website gives them: a conversation that folds the agent's steps behind one live line, a
navigator for long chats, `/until` it passes, race two agents (one task to both, each in its own copy of the
repository), lanes, the triage deck, before and after, review comments, spare quota, widgets in answers, several
accounts with their limits in view, "Check with Codex" reviews, sub-agents across agents, tracked work, queued or
steered messages, while you were away, stop all chats, pull requests with their checks, a browser and a terminal
beside the chat, customize the look, and an Android app as a phone remote. Give your agents one calm place.

## The work done for this hackathon

Devpilot is based on [Sable](https://github.com/Leonxlnx/sable) (MIT), a desktop app for Claude Code and Codex. The
repository starts with the import of that app (commit `e4eb997`, 6 Dec 2026). The work submitted for judging is
everything built on Relate, done after that import: the four features above, their Context panels, the 17 agent
tools, the schema and migrations, the packaging of Relate's native library into the desktop app, the deterministic
replays and the benchmarks, and this video.

> author: confirm this paragraph. The clone available here is shallow, so the history before `e4eb997` was not
> checked; say plainly if any of this work started before 11 Nov.

## How we built it

- **Relate, embedded.** Devpilot uses `@relate/relate` 1.5.0, Relate's Node.js client, which loads Relate's native
  library through Koffi. Each project graph opens in a dedicated owner process with one writer and one reused
  connection: at most four resident, up to 24 queued operations each, a 5.5 s deadline per operation, and an idle
  owner checkpoints and exits after 30 s. The desktop build copies the client, the native library and Koffi into
  the app's resources and runs the owner with Electron in Node mode.
- **A versioned schema in Cypher.** Schema 6 today, applied by restartable migrations with a unique id constraint
  on every label: `Project`, `Agent`, `Session`, `Task`, `Memory`, `File`, `Evidence`, `Commit`; semantic code
  generations, declarations, imports and call sites; work items, checkpoints and handovers; failure signatures,
  episodes and attempts. Every agent tool runs a fixed Cypher template with bound values. Part of the real memory
  retrieval:

  ```cypher
  UNWIND $files AS file
  MATCH (:File {id:file})<-[:MODIFIED]-(:Task)-[:PRODUCED_MEMORY]->(m:Memory)
  WHERE (m.scope = 'project'
      OR (m.scope = 'branch' AND m.branchKey = $branchKey)
      OR (m.scope = 'worktree' AND m.worktree = $worktree AND m.branchKey = $branchKey))
    AND ($inactive OR m.lifecycle = 'active')
    AND (size($kinds) = 0 OR m.kind IN $kinds)
    AND ($provider = '' OR $provider IN m.providers)
  RETURN DISTINCT m.id AS id, m.title AS title
  LIMIT 60
  ```

  A question that names only a file reaches a decision through the task that modified it.
- **The code graph.** A restricted TypeScript compiler host runs in a short-lived child process, reads only a
  secure catalog of the project's files (dependencies, links and sensitive paths left out), and sends metadata in
  acknowledged pages. Relate stages a new generation and
  publishes it atomically, so the previous one stays readable through a cancel or a failure. Traversal depth is
  capped at five. A build takes up to 8,000 files and 48 MiB of source within four minutes.
- **The agents' side.** Claude Code through the Claude Agent SDK, Codex through `codex app-server`, OpenCode through
  `opencode acp`. Context reaches a prompt within fixed budgets (the code graph's context waits 230 ms at most and
  fits 3,200 bytes; a handover package is 8 to 16 KiB).
- **Desktop.** Electron, React 19, TypeScript, Vite and zustand; one bridge process owns all state.
- **Checked with replays.** `pnpm intelligence:demo`, `pnpm codebase:demo`, `pnpm handover:demo` and
  `pnpm failures:demo` replay Claude-to-Codex workflows through real Git, real test commands and real Relate stores,
  with controlled provider identities. Chromium smokes drive the real bridge and the Context panel; a packaged Linux
  x64 build passed its native Relate and restart smokes.

## Challenges we ran into

- **A native database inside a desktop app.** Relate 1.5.0's handles have no public close method, so each graph
  lives in its own owner process: when it exits, the operating system releases the writer lock. Packaging meant
  copying the native library and Koffi as real files and choosing the library the app owns over anything inherited.
- **Never in the way.** The graph is optional. A locked or unavailable store leaves sending and the agents working;
  every lookup on the prompt path has a deadline; handover falls back to its plain text summary.
- **Evidence, not claims.** An agent's note starts as agent-reported. A fix is verified only by a later observed run
  of the same command; an unrelated pass cannot verify it, and a test run must show a recognised passing result.
- **Privacy.** The graph keeps bounded facts and links: no transcripts, source bodies, command output or
  credentials. The phone app and paired browsers have no access to it.
- **What we could not check.** In our test environment Claude Code was signed out, a live Codex request rejected its
  credential and OpenCode was not installed, so the features are verified with controlled providers and real Relate
  stores; signed-in runs are still to do. Native CI for Windows, macOS and Linux arm64 did not run (a GitHub billing
  lock); Linux x64 is tested.

## Accomplishments that we're proud of

- Two different agents share one graph per project, with the provenance of every memory: who saved it, in which
  session, from which evidence.
- In the handover replay, the structured package (4,056 bytes) recovered one more architectural decision through the
  graph than the old text summary (602 bytes) on the same task, and was accepted exactly once across a restart and a
  follow-up. Preview took about 166 ms.
- Warm memory search stayed between 5.43 and 6.69 ms at the 95th percentile with 250 and with 1,000 memories in our
  controlled benchmark.
- All 114 intelligence tests passed in the final full run.

## What we learned

- The relationships are the context. A file, a task and a decision are worth more linked than stored side by side.
- An embedded database is part of your process model: single writer, checkpoints, a write-ahead log to replay.
- Keep the agent's claim and the observed result apart, and say which one you have.
- Bound everything on the prompt path, and let the person's work go on when the graph cannot answer.

## What's next for Devpilot

- Signed-in comparisons with Claude Code and Codex, to measure tokens and task quality honestly (not measured yet).
- Conflict detection between parallel tasks and commits, and a view of the graph in the app.
- Native graph tools for OpenCode, and more languages for the codebase graph.
- Native runs on Windows, macOS and Linux arm64.

## Built with

relate, cypher, neo4j, typescript, node.js, electron, react, vite, zustand, koffi, claude-agent-sdk, codex, opencode,
git, vitest, playwright, capacitor

## About the video

Agent turns are scripted (Devpilot's Demo agent and stand-ins for Claude Code and Codex). Projects and accounts are
samples. The Relate stores and searches are real, made through the app's own methods. No signed-in agent was used.
The video is Devpilot's launch film and never mentions the hackathon; Relate is its main highlight, with the most
time.

Devpilot is an independent project and is not affiliated with or endorsed by Anthropic or OpenAI. Claude and
Claude Code are trademarks of Anthropic; OpenAI and Codex are trademarks of OpenAI.
