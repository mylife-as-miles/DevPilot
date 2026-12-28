# Task briefs

A long chat carries everything it ever read. A task that starts in one pays for all of it, on every
turn, and the few files that matter drown in the rest. A brief takes the task out of that chat: one
short page that says what to read, what to do and how to tell that it is done.

```
/brief The quick search should take the focus as it opens
```

The chat's agent looks through the project and writes the brief. It changes nothing yet. You get a
card:

- **Read**: the few files to start with. Devpilot looks each one up and says how much there is to
  read; a brief that names a file the project does not have goes back to the agent.
- **Steps** and **Result**: what is done, and what you look at to say it is done.
- **The check**: one command that exits with 0 once the task is done, shown in full. A brief can do
  without one.
- **Notes**: decisions and dead ends to know first, and what the task does not need. Where you
  switched on the project's memory, Devpilot adds what it holds about the task by itself: up to five
  entries, kept apart from the agent's own notes.

Then you choose:

- **Start in a new chat** opens a chat in the same folder, with the same agent, account, model,
  permissions and switches, and sends it the brief. A chat in Plan mode starts one that works. A chat
  in a lane starts one in the project's own folder, if the files the brief names are there.
- **Start here** sends the brief into the chat you are in, after the turn that is running.
- **Not now** leaves it. To change something, say so in the chat: the agent writes a new brief, and
  the old one steps aside.

## What starting does

- The brief is sent as your message. The agent is told to start with what it names and to read on
  only where a step needs it.
- It is kept in the project as `.devpilot/briefs/<day>-<title>.md`, a plain file you can commit,
  delete or hand to somebody else. Where the folder cannot be written, the work starts all the same.
- The check runs after each turn, exactly as with `/until <check>`: what fails goes back to the agent,
  five rounds at most. Your click is what allows this one command, in this chat. While the brief waits
  in the queue nothing runs, and if you take it out of the queue, its check goes with it.
- When the check passes and the project's memory is on, the memory gets a line about it: what was
  done, in which files, and which command proves it.

## Limits

- Claude Code and Codex can write a brief. A Codex chat that began before this version cannot: ask in
  a new one. OpenCode gets none of Devpilot's own tools.
- A brief is a plan by an agent. Devpilot knows that the files exist and that the check passed, not
  that the plan is right.
- From a phone or a paired browser you see that there is a brief; you start it at the desktop.
- A chat with no project folder has only **Start here**.

The idea, one small file per piece of work with what goes in, what is done and what must come out,
comes from [ICM Architect](https://github.com/RinDig/icm-architect). Devpilot does not use its folder
layout or its files.
