# YouTube

Upload: the master from `scripts/render.mjs` (1920x1080, 30 fps, H.264 and AAC, -14 LUFS). Visibility public unless
the hackathon's Rules tab says otherwise (see `design/RESEARCH.md`). Captions: upload `publish/captions.srt` as
English (rebuild it first: `node apps/launch-film/publish/make-srt.mjs --check`). Thumbnail: `THUMBNAIL.md`. Every
claim is in `design/FACTS.md`.

## Title (pick one, under 70 characters so it is not cut)

1. Devpilot: Claude Code and Codex share one graph, with Relate by Neo4j
2. Devpilot, context connected: one local graph for your coding agents
3. Devpilot for the Relate by Neo4j Hackathon: one graph, two agents

## Description

The first two lines show above "more": keep them.

```text
Devpilot gives Claude Code and Codex one local graph of what they learned: decisions, code, handovers and past failures, built with Relate by Neo4j. Our entry for the Relate by Neo4j Hackathon 2026, "Context, Connected".

Code: https://github.com/mylife-as-miles/DevPilot
Preview builds: https://github.com/mylife-as-miles/DevPilot/releases/tag/v0.2.72-preview.1
Devpost: (link)

Devpilot is a desktop app for coding agents. It runs the Claude Code and Codex CLIs you already have and gives them one calm place to work. On Relate, an embedded graph database, it keeps one local graph per project, shared by both agents and all their accounts:

- Project memory: decisions linked to their tasks, files and evidence. A new chat receives them, even after a restart.
- Codebase graph: declarations, imports, calls, related tests and Git history of TypeScript and JavaScript.
- Intelligent handover: switch agents mid-task; the objective, open work, test results and related decisions go along.
- Engineering experience: what failed, what was tried and what passed, found before an agent investigates again.

Chapters
0:00 Where context gets lost
0:22 Claude Code and Codex in one place
0:40 Project memory on Relate
0:54 Codebase graph
1:04 Intelligent handover
1:14 Learning from failures, one graph
1:30 Everything else

About this video: agent turns are scripted, with Devpilot's Demo agent and stand-ins for Claude Code and Codex, on sample projects and accounts. The Relate stores and searches are real. No signed-in agent was used.

Devpilot is based on Sable (MIT). Devpilot is an independent project and is not affiliated with or endorsed by Anthropic or OpenAI. Claude and Claude Code are trademarks of Anthropic; OpenAI and Codex are trademarks of OpenAI.

Music and sound made for this film.
```

## Chapters

On the timeline's section times. YouTube needs the first at 0:00, at least three, and each at least 10 s, so the
short sections (title 8 s, the Relate bridge 4 s, the graph 6 s, the end 8 s) join a neighbour. If the director moves
a section, print them again: `node apps/launch-film/publish/make-srt.mjs --chapters`.

| Time | Chapter | Sections |
| --- | --- | --- |
| 0:00 | Where context gets lost | open, title |
| 0:22 | Claude Code and Codex in one place | app |
| 0:40 | Project memory on Relate | relate, memory |
| 0:54 | Codebase graph | codebase |
| 1:04 | Intelligent handover | handover |
| 1:14 | Learning from failures, one graph | failures, graph |
| 1:30 | Everything else | montage, end |

## Tags

Devpilot, Relate, Relate by Neo4j, Neo4j, Relate hackathon, Context Connected, graph database, embedded graph
database, Cypher, knowledge graph, agent memory, project memory, codebase graph, coding agents, AI agents, Claude
Code, Codex, OpenCode, Electron, TypeScript, developer tools, Devpost

## Checks before publishing

- The Devpost and repository links work, and the repository is public (it was on 9 Dec 2026).
- "Music and sound made for this film" is true for the final mix (`audio/` makes it; no outside track).
- Captions uploaded and their times checked against the render at a few points.
- Category Science and Technology; not made for kids; no paid promotion.
