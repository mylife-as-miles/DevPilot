# YouTube

Devpilot's launch video. Upload: the master from `scripts/render.mjs` (1920x1080, 30 fps, H.264 and AAC, -14 LUFS).
Visibility public (the same cut is the hackathon's demo video: check its Rules tab, see `design/RESEARCH.md`).
Captions: upload `publish/captions.srt` as English (rebuild it first:
`node apps/launch-film/publish/make-srt.mjs --check`). Thumbnails: three for Test & Compare, `THUMBNAIL.md` (run them under title 1 or 2). Every claim is in
`design/FACTS.md`. Nothing here calls Relate, or anything else, new: it is a feature like the rest, the one the film
gives the most time.

## Title (pick one, under 70 characters so it is not cut)

1. What Claude Code learns, Codex finds: Devpilot with Relate by Neo4j (67)
2. Devpilot: Claude Code and Codex in one app, with Relate by Neo4j (64)
3. Devpilot: one calm place for Claude Code and Codex (50)
4. Devpilot: a free, open-source app for Claude Code and Codex (59)
5. Devpilot: your coding agents, in one calm place (47, the website's own line)

The first is the recommendation (11 Dec): it opens on the film's central moment (memory: Claude Code records the
decision during its task, a fresh Codex chat finds it; the description's "what your agents learned"), puts both
agents' names in the first 36 characters, where search and a phone show them, and names Relate by Neo4j for the
hackathon. The second is the plain choice. Both repeat none of the thumbnails' words but the name in C; the fifth
repeats "agents" (A). Never "on Relate" for Devpilot as a whole: the project intelligence is built with Relate, the
app is not (`design/FACTS.md`, end.4).

## Description

The first two lines show above "more": keep them.

```text
Devpilot is a free, open-source desktop app for Claude Code and Codex: your coding agents, in one calm place. With Relate by Neo4j it keeps a knowledge graph on your computer of what your agents learned, shared by both agents and all their accounts.

Download and code: https://github.com/mylife-as-miles/DevPilot
Preview builds: https://github.com/mylife-as-miles/DevPilot/releases/tag/v0.2.72-preview.1

Devpilot runs the Claude Code and Codex CLIs you already have installed and signed in (and OpenCode, where you have it), on the plans you already pay for. Your agents do the work; Devpilot shows it: a conversation you can follow, answers that can hold charts, a side panel with your changes, files, a browser and a terminal, and a phone app.

Project intelligence on Relate by Neo4j, an embedded graph database that runs on your machine. One graph per project, after the project opts in:
- Project memory: why did we build it this way? Claude Code records the decision during its task; a fresh Codex chat finds it through the file the task touched, even after a restart, and you can inspect the session that recorded it.
- Codebase graph: declarations, imports, calls, related tests and Git history of TypeScript and JavaScript.
- Intelligent handover: switch agents mid-task; the objective, open work, test results and related decisions go along.
- Engineering experience: what failed, what was tried and what passed, found before an agent investigates again.

And the rest of the app: a navigator for long chats, /until it passes, race two agents, lanes, the triage deck, before and after, review comments, spare quota, widgets in answers, several accounts with their limits in view, "Check with Codex" reviews, sub-agents across agents, tracked work, queued or steered messages, while you were away, stop all chats, pull requests and checks, a browser and a terminal beside the chat, customize the look, and your phone as a remote.

Free and open source under the MIT license. No account, no markup. Windows and Linux today; macOS is experimental. This is a preview.

Chapters
0:00 Context, scattered
0:22 Your coding agents, in one calm place
0:40 Project memory on Relate by Neo4j
0:54 Codebase graph
1:04 Intelligent handover
1:14 Learning from failures, one graph
1:30 Everything else in Devpilot

About this video: agent turns are scripted, with Devpilot's Demo agent and stand-ins for Claude Code and Codex, on sample projects and accounts. The Relate stores and searches are real. No signed-in agent was used.

Devpilot is an independent project and is not affiliated with or endorsed by Anthropic or OpenAI. Claude and Claude Code are trademarks of Anthropic; OpenAI and Codex are trademarks of OpenAI.

Music and sound made for this film: in code, with Stable Audio 3.0 Small run locally (Stability AI Community License) and earshot's coded sounds (MIT).
```

Optional, at the very end of the description, if the author wants viewers who come from YouTube to find the entry
(the film itself never mentions the hackathon):

```text
This video is also Devpilot's demo for the Relate by Neo4j Hackathon 2026: (Devpost link)
```

## Chapters

On the timeline's section times. YouTube needs the first at 0:00, at least three, and each at least 10 s, so the
short sections (title 8 s, the Relate bridge 4 s, the graph 6 s, the end 8 s) join a neighbour. If the director moves
a section, print them again: `node apps/launch-film/publish/make-srt.mjs --chapters`.

| Time | Chapter | Sections |
| --- | --- | --- |
| 0:00 | Context, scattered | open, title |
| 0:22 | Your coding agents, in one calm place | app |
| 0:40 | Project memory on Relate by Neo4j | relate, memory |
| 0:54 | Codebase graph | codebase |
| 1:04 | Intelligent handover | handover |
| 1:14 | Learning from failures, one graph | failures, graph |
| 1:30 | Everything else in Devpilot | montage, end |

## Tags

Devpilot, Relate, Relate by Neo4j, Neo4j, graph database, embedded graph database, Cypher, knowledge graph, agent
memory, project memory, codebase graph, coding agents, AI agents, Claude Code, Codex, OpenCode, desktop app, open
source, developer tools, Electron, TypeScript, Context Connected

## Checks before publishing

- The repository and release links work, and the repository is public (it was on 9 Dec 2026).
- "Music and sound made for this film" is true for the final mix (`audio/` makes it; no outside track), and its credit line matches `audio/CREDITS.md`.
- Captions uploaded and their times checked against the render at a few points.
- Category Science and Technology; not made for kids; no paid promotion.
