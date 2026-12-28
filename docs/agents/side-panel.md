# The side panel

`src/features/rail/`: the tab row, Changes and what is new since you looked, Agents, the Browser tab with the agents' tools for it, reviews. Newer blocks stand lower and win where they differ.

## Added in 0.2

- Review comments (`src/features/review/`, `DiffView` `review` prop): comment on diff lines (Changes tab, applied edit steps); comments gather per chat in a bar above the composer and go as one message (`sendReview`).

## Added in 0.2.20

- The agent's pointer in the Browser tab (`rail/agent-pointer.ts`, every number in `POINTER`; `BrowserAgentUi.tsx`): it travels to what a click or a typing lands on and presses before it happens, drawn by the tab, never in the page; a line says who is using the page, with Stop; the person's own input in the page makes the agent's next action wait. Saved sign-ins (`browser_sign_in`, `server/services/sign-ins.ts`, `electron/sign-in.ts` and `sign-in-core.ts`, `rail/sign-in.ts`, Settings › Permissions) exist and are tested but are switched off: `SIGN_IN_SHIPS` is false, the tool is offered to no agent, every `signIn.*` method answers off and Electron main wires no listener and no network rule. As rebuilt for 0.2.21 the bridge keeps names and ciphertext only; decrypting and filling happen in Electron main alone (`SignInGate`: the app's own window, the exact guest document, a single-use ticket, a fresh load stamped in an isolated world, only a same-origin POST form, a hold armed before the fill and released only by a new document). The header of `sign-ins.ts` lists what a review found and must be cleared before it is switched on; read it first.

## Added in 0.2.21

- The side panel's tab row (`rail/tab-row.ts`, pure; `Rail.tsx` measures and draws): every tab, or the first five and More; it sheds tabs past the fifth, the selected tab's name (only while the longest name fits), the fifth and fourth tab, the figures, then tabs. The selected tab always has a seat (one from More takes the last); More is always the dots and its tooltip names what it holds. The pill lies inside the selected tab; only a change of selection moves, never a resize. Shortcuts are each tab's own `key`, not its place.
- The Agents tab (`rail/agents-model.ts` `overview`, `waveOpen`, `waveRows`): who works now stays in view; finished agents gather into waves named after the person's own message (`startsWave`: never a notification), what failed first; background commands apart, their end read from task notifications (`noteIndex`), never called running without word of it. Rows subscribe per item.
- The Agents tab files a finished agent by where it stands in the conversation, not by when a message was sent (`groupDone` with `roots`: a message sent into a running turn keeps its time but stands where the agent took it), and finds a background command whose streamed call got its `run_in_background` in a later patch (`commandIndex`).

## Added in 0.2.22

- The Browser tab's log for the agent (`electron/guest-log.ts`, pure; wired in `electron/main.ts`): a console line and a failed request are stamped with their document when they are recorded (a request with the document it started on; a page's own main-frame request with the page it brought), the old page's unsent tail goes out first as the old page's when the next one commits, and the window's log resets once, on the shell's own `doc` event, at once. Sable's own tools are matched by their exact names (`isSignInTool` in `providers/browser-tool.ts`), never by how a name ends: another MCP server's tool may end the same.

## Added in 0.2.26

- Since you last looked (`server/services/seen.ts`, `src/features/rail/changes-seen.ts`, `seen.state`, `seen.mark`, `SessionMeta.review`): the Changes tab opens on what is new since the person last looked at a chat's changes. A file is seen while its working-tree content is the content they marked (git's blob id of the bytes; `deleted`; by size and time over 8 MB): the content, not the diff, which moves on a commit or a rebase though nothing the agent wrote changed. Marked by Mark seen or `m` on a row, Mark all seen (Undo in its place for 6 s), or a diff that stood open 2 s and is then closed. A chat made in a git folder records the tree as it began, so old dirt is not new. A file changed again opens on the diff from the seen content ("Show the whole diff"); seen text is kept up to 64,000 characters per file and 1.5 MB per chat, at most 300 files per chat, in `<home>/seen/<id>.json`, removed with the chat. Scopes New, This turn (the last turn's edits) and All; seen files fold under "Seen"; words (Added, Deleted, Renamed, Conflict) in place of the letter badges. An idle chat's sidebar row shows the Changes mark and the count where its time stands. Nothing polls: the tab reads seen states with the working tree, the bridge looks once when a chat is made and once after each turn ends. Only files git lists under the repository are read, never through a link; `seen.*` refuses another folder and is not on the phone's allowlist.
- The side panel keeps one inset: a well, a field or a row's pill stands 8px in from the panel's edge, its first glyph or word 16px; every list in the panel has 28px rows (`--rail-row-h`); a finished agent's row leads with a quiet check. A field lights its hairline only for a focus the person gave (`:focus-visible`); a dialog's own first focus is quiet (`Modal`). "Mark unread" uses the filled `dot` icon.

## Added in 0.2.27

- `browser_read` waits for the page's log (`rail/browser-agent.ts`, `browser-store.ts`, `electron/guest-log.ts`): a read right after `browser_open` could answer while the shell's batch of console lines and failed requests was still on its way, and tell the agent a page with errors was clean. After a load the shell sends a `log-ready` marker behind the document's entries, the read waits for its own document's marker, 750 ms at most, and says so when the log is partial.

## Added in 0.2.41 (still the bridge of 0.2.37)

- The Agents tab (`rail/AgentsTab.tsx`, `agents-model.ts` `nowRows`, `jobsView`, `historyDays`, `failureIsNews`, `agentsHeader`; `tests/agents-now.test.ts`): what works NOW is first, sticky, one card per thing in one grammar (state mark, title, who, time, and under it what it does now: an agent's step, a job's log line, a command's last output), longest runner first, servers quiet rows after, "Nothing is working." when so. History is the newest day's waves with only the newest open, every earlier day one line with its count, finished jobs and commands in groups of their own. A failure is red only while it is news (the newest wave, or failed since the tab was last on screen, `useLooked`); else a quiet "1 failed". The header is one figure of what is true now ("3 working", "1 serving") or nothing: never lifetime totals. A row's actions (show in conversation, stop tracking) at its end on hover and focus. Switching to a chat of 9,000 items with the tab open lists it 6 to 8 ms after the switch.

## Added in 0.2.45 (the owner's list of 29 Nov; where it differs from the blocks of 0.2.35 to 0.2.37 above, this one holds)

- The side panel belongs to the chat (`src/state/rail-memory.ts`, `ui.railMemory`, `tests/rail-per-chat.test.ts`): each chat keeps its own open state and tab (200 chats, least recently used out, saved with the UI state; home keeps its own; a chat that never opened it starts closed), swapped in `setUi` on a change of chat, with no motion of its own under the veil. A page asked for one chat (`ui.browserFor`, `wantedHere`) is never taken by another chat's Browser tab (`tests/browser-per-chat.test.ts`).

## Added in 0.2.48 (sending is instant, `tests/send-instant.test.ts`)

- The Agents tab says who works (`ToolItem.model`, set by the bridge from the sub-agent's own replies, the call's model, a delegated child's model, Codex `item.model`; `rail/agent-model.ts`, `now-model.ts` `doingNow`): every row its state mark, task, model with version, the other agent's mark and time; the head counts the newest wave ("3 working · 1 report pending · 2 failed · 31 done"). Not built: stopping one agent.
- The Browser tab's tools (`providers/browser-tool.ts`, `rail/browser-agent.ts`, `electron/main.ts`): they answer when the thing is done (no fixed 700 ms for the bar's mark), every answer carries remarks, dialogs and the server's status, a selector that matches nothing names what is there, two matches say so, a stale reference says the page changed, dialogs are answered while a tool works the page, a stream that stays open is no request to wait for, a hung page fails in 4 s with why, a wait that runs out is a failed step. `browser_open` takes `view` (laptop 1280, tablet, phone, panel; `BrowserRequest.device`). Tools work a chat that is not on screen and a closed panel.
- Each chat's Browser page lives on (`rail/browser-backstage.ts`, `deck-model.ts`, `BrowserSlot.tsx`, `tests/browser-deck.test.ts`): the tab is mounted once outside the panel and laid over the pane's place, so a chat switch never reloads it (Electron's `moveBefore` reloads a webview too). At most 4 chats keep a page, the one on screen and any whose agent works never let go; a let-go page keeps its address and the agent is told when it reloads. A hidden page is slowed only once it is seen busy (`electron/guest-busy.ts`; slowing every hidden page cost about 6% of a core each).

## Added in 0.2.57

- The Browser tab's opens are numbered asks (`rail/page-nav.ts`, pure; `tests/browser-open-nav.test.ts`, the shared fake view `tests/browser-view-fake.ts`): asks are kept per tab (`askPage`, `takeAsks`, `dropAsk`; tab ids `${sessionId}~n`), so two chats opening in the same millisecond each get their own page; a `browser_open` answers with the document its own navigation brought, and back, forward and reload (`historyStep`) never answer with the old page's stale ready. `ui.browserUrl` stays for the person's own links and `/browser`.

## Added in 0.2.58

- A Browser tab open whose tab is closed meanwhile answers `closed` within a poll (`openStep` in `rail/page-nav.ts`), not after 35 s. A click that ends a rename in place never also opens the chat (`rowClickOpens` in `sidebar/rename.ts`, read at the press).

## Added in 0.2.60 (the owner's day, round 2, walked in the packaged 0.2.58; rig `scratch/n14/` in ade-m)

- The Agents tab's head is pieces on one clipped line; a count with no room goes whole, never "3…". The session header's account reads "Main then Work" while a move waits (`switchDue`), the sentence in its tooltip. A dialog that closes gives focus back to what had it, else the composer (`lib/focus-return.ts`, `Modal`, the palette). Waiting again after a Cancel removes that card's "Stopped waiting" line.
