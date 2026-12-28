# scenes-relate: notes

The Relate part, 40 to 90 s: `relate`, `memory`, `codebase`, `handover`, `failures`, `graph`.

## What it is

One graph for all six sections. `src/kit/relate-world.ts` holds every node, edge, route and ping of the part, the
camera that travels through it, the times the sections hang their captions and captures on (`T`), and which part of
the graph each section is about (`focus`). The relate root draws the graph from 40 to 90 s (`pad.post`); the feature
sections paint captures (`card`), links from a node into a capture (`links`) and captions over it from their own
roots. The finale pulls back and the four features are the one graph they always were, round the same
`checkout.ts`, Project and both agents.

- 40 to 44, relate: on paper the Project ignites, both agents join through what they did (Claude Code's sessions,
  Codex's convention), `checkout.ts` and its neighbours bloom; relate.1. At 41.75 the app's window opens in the paper
  in the 4x4 dither: the graph is inside it, on ink; the camera pulls back into it; relate.2 inside the window. At
  43.3 the window takes the frame and the camera pushes into the memory.
- 44 to 54, memory: the website's figure ("How a checkout decision is found", `apps/landing` `#project-memory`) drawn
  in its order as the part's hero: `checkout.ts` (File), "Update the checkout response" (Task that touched this
  file), "Keep total and currency for older clients" (Decision recorded during the task), "The original Claude Code
  session" (Source of the decision); three of its terms tick on; capture of Claude Code saving it into Project
  memory; restart (the graph blinks, 48.6); a fresh Codex chat names `checkout.ts` and the lookup walks the same
  path, which is the real retrieval Cypher of SCHEMA.md (shown once, top left, its parts lit in step); the decision
  travels to Codex; capture of what was delivered with its first message; back along the path to the source
  session, and the capture of the decision opened with its provenance (held about 1.7 s).
- 54 to 64, codebase: discountFor and its callers bloom out of checkout.ts (declares, imports, calls, references),
  the commit joins (Git history), Codex's rule links to the symbol; capture of the build and its counts; the impact
  head follows discountFor, discount, checkout to discount.test.ts and checkout.test.ts; capture of the explorer
  (the search, the function, its incoming relationship paths).
- 64 to 74, handover: the task, its outstanding work and the passing test gather into one HandoverCheckpoint with
  edges to v1.ts and the decision; capture of the real checkpoint; the handover node; the checkpoint travels to
  Codex; capture of the continuation preview; restart at 72.2: everything blinks but the handover chain.
- 74 to 84, failures: in the Codex chat a run fails (an observation with cells missing), its episode, the attempt,
  the passing run; capture of the episode; a later Claude Code chat looks it up and what fixed it comes back to it;
  capture of the search.
- 84 to 90, graph: the drop. Pull back to the whole store, the field's light up, small unlabelled nodes fill in from
  the centre (the terms, evidence, sessions and declarations a real store holds), traffic crosses from Claude Code to
  Codex and back; graph.1 lands sentence by sentence on the beats. Only the agents, the Project and checkout.ts keep
  their names here.

Readability, by rule rather than by hand: a section's own nodes are full, the rest of the graph stays a third as
bright and unlabelled (`focus`); a label within 48 px of the frame's edge, or under a capture's window or a caption,
fades rather than show cut (`Graph.occluders`, `labelMargin`; cards and captions register themselves in
`relate-occlude.ts`).

A card shows a window of the capture shaped like its box: a box wider than the rail shows the chat column beside the
rail. So a rail view (the impact list, the continuation preview) gets a tall box (`[1230, 150, 630, 640]`), and a
link's region is one that stays inside the card's window (a static view, or the region the view rests on).

Labels are the captures' own (chat titles, symbols, the checkpoint's words, the failure's words, from
`scripts/capture/relate-capture.ts` and `relate-fixture.ts`), except the memory path, which is the website's figure.
Subs are the schema's labels or the panel's words. If a capture changes a title, change it in `relate-world.ts` only.

## Rerun

    flock /tmp/claude-0/s/651551482268/scratchpad/heavy.lock node apps/launch-film/scripts/render.mjs --stills 41,45,48,52,56,60,66,70,76,80,85,88 --dir /tmp/claude-0/s/651551482268/scratchpad/scenes-relate/stills --audio off

Sync points: `window.SYNC_RELATE()` on the page (every scene registers what it builds, so the list follows the
picture). `design/sync-relate.json` is a dump of it, made by a small script (Vite plus playwright-core, reads the
function and writes the file; it lives in the scratch folder `scenes-relate/dump-sync.mjs`). Rerun it after any
timing change.

Layout check: `window.RELATE_GRAPH` is the part's graph; with `collect = true` every paint lists the boxes of the
labels it drew (`boxes`), which a script can check against each other and the frame (scratch `scenes-relate/quick.mjs`
does it without a browser).

## Captions

Every caption is placed by id and chained: a line starts after the one before it has had its hold (0.25 s a word
plus 0.6 s), so a longer line in copy.json moves the next one rather than cutting either short. relate.2 may run
into the memory section; memory.1 waits for it. A line held too short warns in the console (`[relate] caption`).

## For the director

- The memory capture and the graph name the decision differently. The graph draws the website's figure ("Keep total
  and currency for older clients", from the task "Update the checkout response"), as asked; the footage
  (`relate-memory-save`, `relate-delivered`, `relate-memory`) still titles it "Keep the checkout response
  compatible", its body "keeps total and currency at the top level ... Older clients cannot update in lockstep".
  Either capture-relate retitles the fixture's memory to the website's words, or the graph's label goes back to the
  footage's. One line in `relate-world.ts` (`m1`) if so.
- Footage offsets (`play.from`), cut to the moment that proves the line: save 1.4 s (the row arrives at 47.1), build
  1.2 s (the counts from 58.6), impact 3.3 s (the relationship paths from 62.8), failures search 2.6 s. If a capture
  is redone with other lengths, check them.
- Not used: `relate-memory-search` (it finds Codex's rounding rule first, which is not the decision this story
  follows), `relate-codebase`, `relate-codebase-explore`, `relate-handover-continue`, `relate-enable`,
  `relate-context`. They are free for the montage.
- The restarts are the graph blinking out and back (48.6, 72.2); in the handover's the checkpoint, the handover
  and both agents stay lit. No words say "restart" but the captions.
- No "new" anywhere: Relate is named once, in relate.2, as copy.json says it.
