# Checks and proof

Agents write more code than a person can read. Devpilot helps with that in three ways:

1. **Ban what your agent misuses.** An agent copies what it finds in the code, good or bad. A check
   says "never this" once, and holds for every agent and every chat in the project.
2. **Review the proof, not the diff.** An agent shows that its change works: a picture of the page, a
   recording, the result of a command. Devpilot records these itself; an agent cannot write them.
3. **Turn a correction into a check.** What you had to say once becomes a rule that a program
   enforces, not one more line in a markdown file.

Both work with Claude Code and Codex. OpenCode's edits are checked too, but it gets none of
Devpilot's own tools, so it cannot propose a check or show proof.

## Checks

A project's checks live in `.devpilot/checks.json` in the project itself. Commit the file and
everyone who works on the project has the same checks. There are two kinds:

- **A pattern** that must not appear in what an agent writes: a regular expression, tried on one line
  at a time, with the files it applies to.
- **A command** that must pass: a linter, a type check, a test script.

```json
{
  "version": 1,
  "checks": [
    {
      "id": "no-focus-timeout",
      "kind": "ban",
      "say": "Do not focus an element from a timeout. Fix why it cannot take the focus now.",
      "pattern": "setTimeout\\(.*\\.focus\\(",
      "files": ["src/**/*.ts", "src/**/*.tsx"],
      "bad": "setTimeout(() => input.focus(), 0)",
      "good": "input.focus()"
    }
  ]
}
```

`say` is what the agent reads, so it should say what to do instead. `bad` is a line the pattern must
catch and `good` one it must let through: a check that fails its own examples is not saved.

### What happens in a chat

When an agent's turn ends, Devpilot looks at the lines the agent added in it. A pattern found there, or
a command that fails, goes back to the agent as a message with each place (`src/Form.tsx:42`) and what
the check says. After two rounds in a row Devpilot stops and tells you what is still wrong; **Send
again** starts over. The count begins anew when everything passes, or with your next message.

- **Old code is left alone.** A line that was there before is never sent to the agent, also when the
  agent moved it to another place or another file. The settings show how many places break a check today.
- **Looking costs no tokens.** Only a message that sends something back does.
- **An agent cannot loosen a check to pass.** The file counts as it was when the turn began, and Devpilot
  tells you when an agent changed it.
- **A command from a repository never runs by itself.** You allow each command once on each computer,
  and again when its words change. Adding one yourself allows it. What it starts is the project's own
  code: allowing `npm run lint` trusts whatever that script does, also after an agent changed it.
- **Stop ends it.** While Devpilot looks, the chat says "Running the checks" with its time. Stop or Escape
  ends the look and the command it runs.

### Adding a check

- **From a correction:** choose **Make it a check** on a message in which you corrected an agent, or
  type `/check` and the correction. The agent proposes a check, Devpilot tries it, and a card shows what
  it catches, what it lets through and how many places break it today. Nothing is saved until you add it.
- **By hand:** Settings › Checks, with a list of ready ones to start from.

### Limits

- Devpilot sees what an agent writes with its editing tools. A file changed by a shell command (`sed`,
  `mv`, a redirect) is not looked at by a pattern. After such a command your command checks run, whatever
  files they are for. A script that writes files (`node build.js`) does not show that it did.
- A line moved out of a file by a shell command into one the agent wrote reads as new. The other way
  round, a line taken out in one place and written the same in another within one turn reads as moved,
  also when it is as short as `// @ts-ignore`.
- In a file the agent made, every line that breaks a check counts, also one you add there before the turn ends.
- A pattern looks at one line at a time. For anything that needs to understand the code, use a rule of
  your linter and add the linter as a command.
- A command has three minutes, and one runs at a time.
- What an agent wrote just before Devpilot closed is not looked at after the restart.
- A Codex chat begun before this version cannot propose a check or show proof, since Codex fixes a
  chat's tools at its start. A new chat can.
- The phone app shows that checks run and what they found. It has no Stop for them.

## Proof

An agent can show that a change works with a card in the chat: what works now, each with its evidence.

- **A picture** of the page in the Browser tab, taken by Devpilot at that moment.
- **A recording** of the agent using the page: pictures in quick succession, one minute at most.
- **A command** the agent ran in this chat, with its real result. Devpilot copies the exit code and the
  output from the step that ran it. If files changed after it ran, the agent has to run it again. A
  command that only prints words, or that hides how the test ended (`npm test || true`,
  `npm run build | tail`), is not taken. A result that a script in the command wrote itself shows no
  test counts.
- **A diagram** the agent drew. The card says so: a drawing explains, it does not prove.

A claim with nothing behind it reads "No proof". When files change after a proof was shown, its card says
so.

By default an agent decides when to show proof. **Ask for proof with every change** (Settings › Checks)
sends a turn that changed files and showed none back once. A claim with nothing behind it, a diagram alone,
or proof from before the last edit does not count. This uses more of your plan.

Pictures and recordings stay on your computer, in Devpilot's data folder, and are deleted with the chat.

### Limits

- Devpilot records what happened; whether it proves the sentence above it is yours to judge. The agent
  chooses the command, and the card shows it as it ran: a test script that tests nothing also passes.
- A file deleted by a script, by you or by another chat after a test ran does not make its result out
  of date. One the agent deleted by a command (`rm`, `git rm`) does.
- A picture shows the page as it stands. A page that does not reload by itself after a change still shows
  the old state until the agent opens it again.
- Pictures and recordings show Devpilot's own Browser tab, never another window.
