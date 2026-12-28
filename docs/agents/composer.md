# The composer and its dock

`src/features/composer/`: the field, the chips and the panel, the queue tray, Enter and Ctrl+Enter, how a send looks. Newer blocks stand lower and win where they differ.

## Added in 0.2.21

- The effort scale of 0.2.21 (pips dragged sideways) is gone since 0.2.23: see the phrase under Glass.

## Added in 0.2.25

- Bypass keeps a red icon on the chip and in the mode menu, its word is the chip's own tone; ultracode when off was the attach button's quiet disc (a bare chip again since 0.2.33); the queue tray shows no numbers and stands on the field's text edge; toasts stand on the stage's bottom-right inset and in a chat above everything the dock holds (`placeToasts` in `ui/index.tsx`); a limit warning never announces what was already so at start (`usage/near-limit.ts`); the top bar's context reads "Context 12%".
- The conversation ends where the cove begins: the dock measures the pane's lower edge plus `--cove-cut` (`session/SessionView.tsx` `coveTop`, `--dock-cut`), and `.tl-scroll` cuts itself there with a rectangular `clip-path: inset()`; words pass behind the pane's upper part, never through the channel or beside the key.

## Added in 0.2.31

- The dock has one clock (`composer/stack-glide.ts`, `DOCK_GLIDE_MS` 260 on `DOCK_GLIDE_EASE`, `tests/stack-glide.test.ts`): when the queue tray gets a row, loses one, comes or goes, the layout is final in that frame and the tray, its rows, the strips and prompt cards above and the conversation's end (`Timeline.tsx`'s dock branches) are drawn where they stood and glide home by translate. A queued message has its row in the frame of the press (`QueueTray.tsx` `expectQueued`, its element kept by the bridge's row), so its words land in it and never on the head's line. A removed row breaks up in place; the last one takes the tray into the pane as one dead copy (`foldTray`). Edit puts the words in the field on the click (`takeBackRow`) while the bridge gives the message back. Before, the words landed 18 px high on the "Queued" line and dropped, a removal jumped 8 px, and the conversation moved in steps on a clock of its own.

## Added in 0.2.34

- The composer: a chip's glides are never additive (Chromium keeps an additive animation on the main thread): a glide replaces the last on its element from where that one stands (`composer/glide-from.ts`, `Chip.tsx`), so the rolled word and the name keep one clock however busy the page is ("Extra high" lay over the model's name for some frames). The send key's face swaps in the frame of the state (glass to ivory) and comes up in 90 ms by opacity; its arrow is 21 px with a 1.6 stroke. The bar's menus open 8 px off their own chip and may lie over the pane (`menu-place.ts`).

## Added in 0.2.37

- A glide that follows a prompt card leaving waits for the window (`composer/stack-glide.ts` `frameGate`, `glideY` with `hold`; cued by `session/dock-glide.ts` `cueCardLeft` from `prompts/leave.ts` and `PromptDock.tsx`): right after an answer the GPU is busy with the card's copy and the bridge's answer for some 80 ms, and a compositor glide that starts into that loses its fastest frames (55 px in one step of 68, 353 of 473). It is drawn where it stood until two frames came on time, 240 ms at most; a queue row keeps the dock's one clock, and a glide that still waits or runs is taken into the next one.

## Added in 0.2.38 (the bridge of 0.2.37 unchanged but for the conversation copies; a simplification of the session files, reports and sends is being reviewed on its own branch and is NOT in this version)

- The dock's clock follows the distance (`composer/stack-glide.ts` `glideMs`, `GLIDE_NEAR` 72, `GLIDE_MAX_MS` 700): 260 ms up to 72 px, then 260 times the square root of travel/72, so the fastest frame grows only with the root (a 473 px card leaving took 112 px in one frame, now about 50); what glides together is given the same clock. A glide is read from its animation's own start (`leftOf`): a pending animation is still where it stood.

## Added in 0.2.39 (a hotfix of 0.2.38's first day; still the bridge of 0.2.37)

- Ctrl+Enter sends now (`composer/enter-keys.ts` `enterAction`, `sendKeys`, one pure rule for the field and the key's tooltip; `tests/enter-keys.test.ts`): a plain send at rest and while the agent only starts, the steer while a turn runs, never the queue (but with an agent that takes nothing mid-turn, OpenCode, where the tooltip says "Queue message"). The queue is Enter, or Ctrl+Shift+Enter where Enter makes a new line. `turnRuns` is running or waiting on a prompt, never `starting`: a start is no turn for the placeholder, the key and the send's flight. A message that only waits for its own agent to start reads as the sent message it is (`timeline/User.tsx` `late`, `data-late`: full tone, the stand-in's hairline, no mark); "Queued" is a message behind a running turn or one the bridge holds at a limit. `SABLE_DEMO_OPEN_MS` delays the Demo agent's start for films of it.

## Added in 0.2.68 (the owner's five daily faults; these lines replace what older blocks say where they differ)

- Nothing of the conversation stands behind the composer: the conversation is cut at the top of whatever the dock holds (`src/features/session/dock-top.ts`), no longer at the cove (0.2.25 said words pass behind the pane's upper part); and `.stage-body` clips with `overflow-x: clip`, no longer a `clip-path` (0.2.45): a clip-path on the stage body stopped every glass in the stage from blurring what lies under it, so words read sharp through the pane (`tests/glass-blur.test.ts`).
