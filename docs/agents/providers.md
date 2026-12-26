# Agents and their models

What is particular to Claude Code, Codex and OpenCode, model names and effort, the prompt Devpilot adds and its cache, the widget and limits tools. Newer blocks stand lower and win where they differ.

  - `lib/models.ts` how models are named and which ones the model menu lists (`modelName`, `modelNameById`, `visibleModels`): never show an alias name or a raw model id in the UI. By default the menu lists what the agent's own picker offers (`ModelInfo.picker`: Codex's `hidden`/`upgrade`, every model Claude Code reports); the menu asks again when its list is an hour old (`refreshStaleCaps`). Speeds (`ModelInfo.speeds`, `SessionMeta.speed`, `session.setSpeed`, helpers in `shared/speed.ts`) map to Claude Code's fast mode and Codex's service tiers; the composer shows them as one row of choices in the model and effort panel, `/fast` toggles the fastest.

## Added in 0.2.17

- OpenCode (`server/providers/opencode.ts`, `opencode-acp.ts`, `opencode-map.ts`): a third agent through the Agent Client Protocol (`opencode acp`, one process for every session, stopped a minute after the last closes, opened again when it died), shown only where it is installed (Settings › About too). It follows the provider rules: normalized into the same timeline, no accounts of its own (it signs in to model providers or runs on its free models; `opencode auth login` in a console window), OpenCode Go's windows as its limits, no steering, modes Build, Plan and Allow all; a sender's guard is asked again at dispatch, a Stop it does not answer never overlaps two turns, permission scopes are written in lines the phone shows whole (or the ask is the desktop's to answer), ACP frames are bounded. It gets none of Sable's own tools (its sessions open with no MCP servers: no `show_widget`, Browser tab or `delegate_to_*`), and it is never the Customize chat's agent.

## Added in 0.2.25

- An alias reads as the model it names, also when the agent says it as "(currently X)" (`lib/models.ts` `namedIn`). Connect cards: a card's menu is always in view, the welcome shows only Sign in, OpenCode's one action is "Add a provider". History: "Not in Sable" is a switch, a branch shows only when it is not HEAD, the dialog is as tall as its list.

## Added in 0.2.45 (the owner's list of 29 Nov; where it differs from the blocks of 0.2.35 to 0.2.37 above, this one holds)

- `usage_limits` (`server/providers/limits-tool.ts`, `App.usageLimitsText`): a read-only tool for a chat's own agent (Claude Code through the in-process MCP server, Codex as a dynamic tool; never a sub-agent, a read-only check or OpenCode). It answers from the readings Sable holds: the chat's account with every window (share used, reset, where an even pace stands, the points an hour that end it exactly full at its reset), the agent's other accounts in a line each. It starts no process, reads no sign-in and changes nothing; an agent asked to pace the 5-hour window had nothing to go by.
- Widgets are asked for more readily (`WIDGET_DESCRIPTION`, `WIDGET_FENCE_HINT` in `server/providers/widget-tool.ts`): what has a shape is shown (results of several checks, a comparison, figures, the state of many things, a choice), and a report after long work is a few sentences and one widget.
- Model names carry their version (`src/lib/models.ts`, `tests/model-versions.test.ts`): a family-only id ("opus", "fable") reads as the newest model of that family the agent lists, an unlisted `default` as the listed default; with no list yet the family name stands and corrects itself when the list arrives. Codex's reroute notice names the model.

## Added in 0.2.52

- The prompt cache holds (`server/core/pinned-prompt.ts`, `cache-watch.ts`, `tests/agent-additions.test.ts`): what Sable adds to every request is the same bytes from turn to turn (one tool order; a profile fact said again keeps its words and place; a conversation keeps the profile it began with, new conversations get the current one, turning the profile off removes it at once; the pin is in memory), a Browser switch toggled on and back off during a turn replaces no process, and the first reply of a resumed conversation is logged with what the cache still held. Measured: appended prompt about 510 tokens plus the profile, Claude Code's tools about 2,900 (1,650 more behind tool search). Left as policy: the return to the preferred account right after a turn reads the context cold there.
- The follow-up suggestion (`ClaudeSession.syncSuggest`, `app.onScreen` from `src/state/screen-report.ts`, per socket, refused for phone and desk; `tests/prompt-suggest.test.ts`): only for a turn the person began in a chat a window shows; paused (the SDK's undeclared `setPromptSuggestionsPaused`, honoured only behind Claude Code's own remote switch) for wakes, reports, lost-work, `/until` rounds and chats no window shows; never for delegated children or turn checks.

## Added in 0.2.55

- Codex on a par with Claude Code (`server/providers/codex.ts`, `tests/codex-parity.test.ts`): a Codex sub-agent's own steps stand under its spawn step, so the Agents tab shows what it does now and its step count (the parent's live line ignores them; steps still running end with the sub-agent or its process); a sub-agent resumed or messaged after a restart works again on its own spawn row. A thread's developer instructions name the Browser tab and device tools it was STARTED with (Codex fixes a thread's tools at its start), so the bytes stay the same across resumes and the prompt cache stays warm; a thread started again takes the current tools. A Codex send reads "Starting" while the app-server and thread come back, then "Thinking". Known and left: a Codex steer reads as sent once Codex accepted it (it reads it at its next step; no automatic interrupt like Claude Code's), the Browser switch turned on mid-chat gives Codex no tools until a new thread, and each `subAgentActivity` item is its own row.

## Added in 0.2.56

- Codex's Browser tab and Device switches turned on after the thread started say "Codex gets it in a new chat" (`capState.browserTab`, `device`). The Agents tab's tab row reads its boxes in the next frame, not in the commit.

## Added in 0.2.59

- The model menu's order (`src/lib/models.ts` `inMenuOrder`, `tests/model-menu-order.test.ts`): Claude Code reports its models in no stable order, so the menu and Settings › Models sort them: newest generation first, then Fable, Opus, Sonnet, Haiku, newest of each family first; other agents' models keep their agent's order after them; one row per name, a `[1m]` variant beside its base.
- The chat's own model is found in the account's list (`findModel`: exact id, then the CLI's `resolvedModel`, kept as `ModelInfo.resolved`, then the same versioned name preferring the same `[…]` suffix; in `choice.ts`, Settings › Models and the phone's composer), so a dated or `[1m]` id from another account no longer stands as an extra row with no levels (the empty effort track). Levels are read whenever a row lists them (`modelEfforts`). A failed or timed-out caps probe answers with the account's last known list and is never stored or announced over a cached real answer (`server/core/caps-guess.ts`, `capsFast`; `tests/claude-caps-known.test.ts`): the fallback's unversioned family names ("Opus") were stored over real lists.

## Added in 0.2.63 (the review of 0.2.58 to 0.2.61)

- A chat on a model variant (`[1m]`, a dated id) that the account lists only as its base row: the bar names the variant ("Opus 5.5 (1M context)", `chosenName`, `variantOf` in `src/lib/models.ts`, also on the phone and in Settings › Models), and a pick writes whenever the picked id differs from the id the chat runs (`Choice.chosenId`), so the shown row is always pickable.
- A guessed caps answer keeps its mark through every copy (`amended(from, to)` in `server/core/caps-guess.ts`, used wherever `rt.caps` is copied into `setCaps`).

## Added in 0.2.68 (the owner's five daily faults; these lines replace what older blocks say where they differ)

- Effort is never "Default" for a model with levels (`shared/effort.ts`, one rule for the bridge and the window; `tests/effort-default.test.ts`): with nothing chosen it runs at High (or the highest level below High), set when the chat is created or as soon as the account's models are known (`fillEffort`, `SessionRuntime.onCaps`), older chats included; a new Codex thread no longer takes Codex's medium. The person's choice wins (the chat's, home's, remembered per model, Settings'). Delegated children still run on their CLI's own default.

## Added after 0.2.72, not released yet (how agents think when they plan or decide)

- Every agent gets `THINKING_PROMPT` (`server/providers/thinking.ts`): before it plans or decides it looks at the question in seven ways (first principles, inversion, second order, cross-industry, counterfactual, radical, systems). The owner wants it by itself: no command, no card, no switch. A `/think` command with a card was built first and was not what he asked for.
- Its last sentences are part of it: the thinking changes the decision and not the reply, the ways are never named or listed there, and questioning a rule is no leave to break one. It stands in every request (about 300 tokens, cached), so a word added there has to earn its place; `tests/agent-additions.test.ts` holds the budget of all that is appended.
- Who gets it: Claude Code (`appendix`) and Codex (`developerInstructions`, after the person's own), in every chat, delegated tasks and read-only checks included; not titles and commit messages. Claude Code's own sub-agents have prompts of their own and do not.
- OpenCode's protocol carries no instructions, so it reads them from `<data>/opencode-instructions.md`, named in `OPENCODE_CONFIG_CONTENT` (`withInstructions`). OpenCode adds inline `instructions` to those of the person's config files (seen in 1.19.6, with its request to a local model). The person's own inline config is joined, and left alone where it cannot be read here. The file is prepared once per run: a restart after a hang waits for no disk.
- Tests: `tests/thinking.test.ts`; the exact order of what is appended in `tests/steer.test.ts`.
