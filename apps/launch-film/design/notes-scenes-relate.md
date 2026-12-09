# scenes-relate: notes

The Relate part, 40 to 90 s: `relate`, `memory`, `codebase`, `handover`, `failures`, `graph`.

## What it is

One graph for all six sections. `src/kit/relate-world.ts` holds every node, edge, route and ping of the part, the
camera that travels through it, and the times the sections hang their captions and captures on (`T`). The relate
root draws the graph from 40 to 90 s (`pad.post`); the feature sections paint captures (`card`), links from a node
into a capture (`links`) and captions over it from their own roots. The finale pulls back and the four features are
the one graph they always were, round the same `checkout.ts`, Project and both agents.

- 40 to 44, relate: on paper the Project ignites, both agents join through what they did (Claude Code's sessions,
  Codex's convention), `checkout.ts` and its neighbours bloom; relate.1. At 41.75 the app's window opens in the paper
  in the 4x4 dither: the graph is inside it, on ink; the camera pulls back into it; relate.2 inside the window. At
  43.3 the window takes the frame and the camera pushes into the memory.
- 44 to 54, memory: Claude Code's task produces "Keep the checkout response compatible", linked to checkout.ts and
  v1.ts, its evidence, commit and terms; capture of the save, then the decision opened with its provenance (held about
  1.6 s); restart (the graph blinks); a new Codex chat names checkout.ts and the lookup walks the real Cypher of
  SCHEMA.md, shown once at the top left with its parts lit in step; the decision travels to Codex; capture of what was
  delivered.
- 54 to 64, codebase: discountFor and its callers bloom out of checkout.ts (declares, imports, calls, references),
  the commit joins (Git history), Codex's rule links to the symbol; capture of the build and its counts; the impact
  head follows discountFor, discount, checkout to discount.test.ts and checkout.test.ts; capture of the explorer.
- 64 to 74, handover: the task, its outstanding work and the passing test gather into one HandoverCheckpoint with
  edges to v1.ts and the two decisions; capture of the real checkpoint; the handover node; the checkpoint travels to
  Codex; capture of the continuation preview; restart at 72.2: everything blinks but the handover.
- 74 to 84, failures: in the Codex chat a run fails (an observation with cells missing), its episode, the attempt,
  the passing run; capture of the episode; a later Claude Code chat looks it up and what fixed it comes back to it;
  capture of the search.
- 84 to 90, graph: the drop. Pull back to the whole store, the field's light up, small unlabelled nodes fill in from
  the centre (the terms, evidence, sessions and declarations a real store holds), traffic crosses from Claude Code to
  Codex and back; graph.1 lands sentence by sentence on the beats.

Labels are the captures' own: chat titles, memory titles, symbols, the checkpoint's words, the failure's words, all
from `scripts/capture/relate-capture.ts` and `relate-fixture.ts`. Subs are the schema's labels or the panel's words.
If the captures change a title (the later Claude Code chat is "Checkout total is a cent off" in the footage now,
created as "A code for large orders"), change it in `relate-world.ts` only.

## Rerun

    flock /tmp/claude-0/s/651551482268/scratchpad/heavy.lock node apps/launch-film/scripts/render.mjs --stills 41,45,48,52,56,60,66,70,76,80,85,88 --dir /tmp/claude-0/s/651551482268/scratchpad/scenes-relate/stills --audio off

Sync points: `window.SYNC_RELATE()` on the page (every scene registers what it builds, so the list follows the
picture). `design/sync-relate.json` is a dump of it, made by a small script (Vite plus playwright-core, reads the
function and writes the file; it lives in the scratch folder `scenes-relate/dump-sync.mjs`). Rerun it after any
timing change.

## Captions

Every caption is placed by id and chained: a line starts after the one before it has had its hold (0.25 s a word
plus 0.6 s), so a longer line in copy.json moves the next one rather than cutting either short. relate.2 may run
into the memory section; memory.1 waits for it. A line held too short warns in the console (`[relate] caption`).

## For the director

- Footage speeds: sequences play at 1x from a chosen offset (`play.from`), cut to the moment that proves the line.
  If a capture is redone with other lengths, check the offsets in the scenes (save 1.57 s, build 0.87 s, impact
  1.5 s, failures search 2.6 s).
- Not used: `relate-memory-search` (it finds Codex's rounding rule first, which is not the decision this story
  follows), `relate-codebase`, `relate-codebase-explore`, `relate-handover-continue`, `relate-enable`,
  `relate-context`. They are free for the montage.
- The restarts are the graph blinking out and back (50.0, 72.2); in the handover's the checkpoint, the handover
  and Codex stay lit. No words say "restart" but the captions.
- No "new" anywhere: Relate is named once, in relate.2, as copy.json says it.
