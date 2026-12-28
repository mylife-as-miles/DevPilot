# Looking back

A new chat knows nothing of the last one, though that is where things were decided, tried and dropped.
Two commands let an agent look there, and turn what you keep saying into something that holds.

## `/recall <topic>`

```
/recall why the total is rounded at the end
```

The chat's agent looks through the earlier chats of this project and tells you what was decided, what
was tried and what is still open, each with the title of its chat. It changes nothing.

Each step says which chats it was told from. Open the step to go to one of them, or to read exactly
what the agent was given.

## `/learn [topic]`

The agent looks for what you keep correcting: what you wrote after stopping it, what you said when you
refused a step, what you added while it worked. Only what came up in at least two chats counts, and for
each it proposes one thing, three at most:

- **a check**, where a program can decide it: a pattern that must not appear, or a command that must
  pass. See [checks.md](checks.md).
- **a skill**, where it is a way of doing something: a short page that agents read when a task calls
  for it.

If nothing repeats, it says so.

A proposed skill is a card with the whole text, the reason, the chats it was drawn from and the files it
would make. **Add skill** writes them. Until then nothing is written, and **Not now** keeps the agent
from proposing the same one again in that chat.

## What an agent may read

- Only chats held in Devpilot, and only those of the same project: the same repository or folder, with
  its lanes and archived chats. A repository inside another one is a project of its own while it is
  there. Another project's chats are not even named.
- What you wrote, what the agent answered and the titles of its steps. Not the output of commands, the
  contents of files or pictures.
- The text goes to the agent of the chat you are in, on the account that chat uses. That can be another
  company than the one that wrote it: a Codex chat can be told from a Claude Code chat.
- `/recall` and `/learn` allow it for the turn they begin. Where an agent wants to look at another time,
  Devpilot asks you first, for once or for this chat, unless the chat runs without asking (Bypass).
- What looks like a key or a password is taken out first. That is a filter, not a promise: a secret in
  plain words passes it.

## What a skill does

- The file is `.claude/skills/<name>/SKILL.md`, `.agents/skills/<name>/SKILL.md` for Codex, or both,
  after the agents that work in the project. These are the agents' own formats: each one loads the skill
  by itself, in Devpilot and outside it. You can commit, edit or delete the file.
- Devpilot only makes new files. It never writes over a skill that is there.
- Text that would run a command as the skill loads is refused, and so are characters that show as
  nothing.
- A chat with no project cannot propose one, nor can one in your home folder: a skill there would hold
  for everything you do.
- A skill is advice: an agent can overlook it. What must never happen belongs in a check.

## Limits

- Claude Code and Codex can look back. A Codex chat that began before this version cannot: ask in a new
  one. OpenCode gets none of Devpilot's own tools, though its earlier chats can be read.
- Chats you had in a terminal are not here.
- With many long chats one look may not reach them all: it reads for twelve seconds at most, the newest
  first, and the agent is told how many are left.
- Chats of a folder that was moved, renamed or deleted no longer count as the project's, unless it stood
  inside a repository that is still there.
- The search goes by words, not by meaning.
- From a phone or a paired browser you see that a skill was proposed; you add it at the desktop.
