# Notes: scenes-story

The story's five scenes: open (0–14), title (14–22), app (22–40), montage (90–108), end (108–116).
Every time is in `src/kit/story-plan.ts`; the scenes and `design/sync-story.json` read it from there.

## Made

- `src/scenes/open.ts`: paper, the question and its short answers (open.1–5). Eight nodes of the graph
  vocabulary appear as the answers name them (a decision, `checkout.ts`, the failing test, a task, then a
  commit, an account, a rule, a handover). On "Scattered." they drift apart; on "Unless they are connected."
  hairlines join them, drawn by a bold head with a tail that thins in dither steps. The labels stand inside
  the ring and the hairlines bow outside it, so no line crosses a label. The graph then folds into one cell,
  and from that cell the paper turns to ink: it is the robot's first cell (the left antenna's ball).
- `src/scenes/title.ts`: on the drop (14.0) the robot builds out of dither: the brand's mark
  (`brand/devpilot-mark.svg`, imported with `?raw`, never copied) is rasterised to 28 cells across, the
  cells switch on from the left antenna's ball outward in 4x4 ordered-dither order over 0.9 s, and at 15.0
  the cells give way to the crisp vector in 0.24 s. It lifts, "Devpilot" rises (16.25), then title.2 in two
  breaths: up to its last comma at 18.0, the rest at 18.5 ("Your coding agents," / "in one calm place.").
  Devpilot is named on screen from 16.25 to 21.45, well before 0:22. Monochrome ivory; no glint.
- `src/scenes/app.ts`: the app window lands on the field and the camera moves to the SHOTS.md regions
  (composer, send, timeline and live line, worked line and answer, model panel), cut on bars. Captions
  app.2, app.3, app.1 in that order (see below).
- `src/scenes/montage.ts`: the website's chapters (`montage.ch1`–`ch4`) as titles at the top, the 22
  features as floating windows in three lanes under them, a ring of pixel tiles in perspective below, and a
  closing wall of all 22 that folds into the end card's mark.
- `src/scenes/end.ts`: the robot builds the same way (28 cells of 5 px, 108.0–108.8, crisp at 108.9) where
  the montage's wall folded, and lifts; end.1, end.2, end.4, end.3 stand; end.notice is fine print at the
  foot from 108.3; the last half second goes to ink.
- Kit: `story-plan.ts` (every time, `syncPoints()`), `story-text.ts` (captions whose words resolve in
  dither order and rise; out in place), `story-dither.ts` (Bayer masks as CSS), `story-mark.ts` (the robot:
  rasterised from the brand SVG, built cell by cell, resolved to the vector), `story-graph.ts` (nodes and hairlines), `story-cam.ts` (camera keys, regions with
  guesses, sequences fitted to a slot), `story-field.ts` (the website's field, ember palette),
  `story-grain.ts` (seeded grain), `story-icons.ts` (pixel tiles). Styles in `src/css/story.css`.
- `design/sync-story.json`: 151 points. Captions carry their copy id in `about` and their end in `t1`, so
  `publish/make-srt.mjs` places them.

## Why paper for the open

The open is the problem, so it should not look like the app yet: paper and ink read as notes on a desk,
the place where yesterday's context is scattered. The fold into one cell and the ink that spreads from it
turns the problem into the app's own material (the field, the mark) on the first drop, so the change of
ground is the change of state the open talks about. motion-recreation's paper and ink is the reference;
nothing of its artwork is used.

## The montage

- Chapters and features follow design/notes-copy.md: ch1 "Everything is included." (11), ch2 (5), ch3 (5),
  ch4 the phone alone. `MONTAGE_CHAPTERS` in story-plan.ts is the list `publish/make-srt.mjs` reads.
- Three lanes; a window lands on a beat in the next lane, replacing the oldest, so three stand at once and a
  label is up for three gaps. Gaps are one or two beats: two before each chapter's first feature (its title
  comes a beat before it, between two cuts) and then wherever they lift the shortest stretch. Result: every
  label is up 2.0 s or more (2.0–3.5), chapter titles 2.35–6.85 s (each at least its reading time), every
  cut on a beat. The first and the last window stand in the centre lane (the phone as the calm last card).
  Windows of a chapter that has ended step back (opacity 0.58, labels 0.7) when the next title comes.
- Labels are 36 px, chapter titles 46 px, both above the 34 px floor.
- The ring: one 8x8 pixel tile per feature in the order they come, so the newest feature's tile turns to
  the front on each cut and lights while its window stands; all light on the wall. Nine are the website's
  own `TILES` (imported from apps/landing/src/content.ts, drawn exactly as the site draws them: the second
  colour dithers in down the rows). The other thirteen (navigator, compare, browser, terminal, pulls,
  subagents, tracked, steer, check, triage, spare, away, stopall) are drawn in story-icons.ts in the same
  grid, each with one of the site's own colour pairs: no new hue. The tiles are the one place colour stands
  outside the field and the agent marks; that is the website's own pixel set, as asked.
- The wall at 106.5: the last three windows glide into the places nearest their lanes, the other 19
  resolve from the centre outward in dither order; it comes a little closer, and at 107.6 the wall and the
  ring fold into the centre where the mark lights at 108.0.

## End card

end.1 at 109.0, end.2 at 109.6, end.4 at 110.2, end.3 (the address) at 110.8: up 4.7 s before the ink.
The notice is fine print (24 px, ivory at 60%, 1340 px wide, one or two lines) at the foot from 108.3. The
field dims a little from 115.5 while an ink layer comes over everything to 116.0.

## Decisions for the director

- App captions are in the order app.2 ("Your agents do the work.") at the turn, app.3 ("Devpilot shows
  it.") at the finished turn, app.1 ("Everything the CLIs can do, finally in view.") over the model panel,
  so the section ends on the line about the CLIs before relate.1. Swap the `in`/`out` in `APP.caps` if the
  copy's numbering is meant as the order.
- The field's palette for the story is `ember` (`STORY_PALETTE` in story-field.ts).
- The send's impact (26.25 in sync-story.json) is a guess until `app-send` exists: read it off the capture.
- Region guesses in app.ts stand in for SHOTS.md regions where the manifest has none (`regionOr`). app-turn
  has no regions yet: `live` and `timeline` are read off its frames (the conversation column, x 450–1260,
  y 70–450 at 1440 x 900). Ask capture-app for `live` and `timeline` on app-turn to replace them.
- The montage's tiles carry colour (the website's own). If the director wants the ring monochrome, pass a
  single ink to `tileCanvas` (one line).
- Relate is never presented as new: no badge, no "introducing" beat; the end card names it once in end.4
  as copy.json has it.
- The robot's build sounds: sync-story.json has 'build' ticks for the cells (11 per build) and a 'tick'
  where the cells resolve to the vector (15.0, 108.9). The old mark's glint and its point are gone.
- The robot in cells: at 28 cells across a cell is 3.6 of the mark's 100 units, so the 1.5-unit gap between
  each ear and the head cannot show; while the cells stand (about 0.3 s) the ears read as part of a wider
  head, and they part when the vector resolves. The antenna stems are one cell wide, the `</>` reads. More
  cells would not open the gap below about 67 across; I left it as pixel art does.

## Run again

```sh
# stills (Read the PNGs)
flock /tmp/claude-0/s/651551482268/scratchpad/heavy.lock node apps/launch-film/scripts/render.mjs \
  --stills 2,9.8,12.6,14.3,14.95,19,20.5,26,34,92,97.8,104.8,106.9,108.4,111.5 --dir <dir> --audio off
# sync points: run syncPoints() from story-plan.ts and write design/sync-story.json one point per line
```

## Stills checked (robot)

14.3 (the wake leaves the antenna), 14.6, 14.95 (every cell), 15.5 (crisp), 17, 19 (lockup: robot, name,
title.2), 108.4 (the end's build under the fold), 108.9, 111.5 (the end card whole, fine print legible).
The montage and end were also checked as a 15 fps run of 90–116 (before the robot): cuts on beats, three
lanes, the ring, the wall and its fold into the mark.

## Not done

- Captures: the app section's six exist and are framed by their regions. Of the montage's 22, about ten
  exist; the rest show the striped placeholder (`missing capture: app-m-<id>`) and take their framing from
  `focus` once they land. Check each crop then, and app-send's moment against 26.25.
