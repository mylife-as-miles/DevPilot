# Thumbnail

One picture for YouTube and the Devpost gallery, in the film's look. YouTube's own guidance: 1280x720, at least 640
wide ([YouTube Help][yt]). Make it at 2560x1440 and export 1280x720 PNG; keep the file under 2 MB, the limit when it
is uploaded from a phone.

## Picture

- **Ground:** the app's ink (`--bg`), with the dither field glowing low and to the left, in the field's own colours,
  as on home. Colour lives only here and in the agent marks.
- **The graph, right of centre, about 55% of the height:** six to eight nodes, each a small square of dither cells
  (6 px cells at 1280 wide), joined by 1.2 px ivory hairlines, one edge drawn bright as if just traced. Labels beside
  the nodes in Inter 500, ivory: `checkout.ts`, "Keep total and currency" (the decision), "Test failed", "Handover".
  Exactly the vocabulary of the film's open and graph scenes, so the thumbnail rhymes with them.
- **The agents:** two dots on two nodes, Claude Code `#d97757` and Codex ivory `#f2f1ee`, both connected to the same
  decision node: two agents, one graph.
- **Words, left third:** "One graph." on one line and "Two agents." under it, Inter 600, tight, ivory, about 120 px
  tall at 1280 wide (readable at YouTube's smallest size). Sentence case, no other text, no kicker, no badge.
- **Mark:** the Devpilot pixel mark, small, bottom left, ivory. No Relate or Neo4j logo (their marks are not ours to
  use); the title and description name them.
- **Frame:** a 64 px safe margin. Nothing in the bottom-right 200x100, where YouTube puts the duration.

## Not

No screenshot of the whole app (it reads as grey at thumbnail size), no Claude model names, no arrows, no faces, no
gradient text, no glow, no uppercase.

## Make it

`bash apps/launch-film/publish/thumbnail/make.sh` rebuilds it: the graph scene's widest still (89.8 s, where only the
agents, the Project and the file keep their names) scaled to 49% of the height and set right of centre, its left edge
fading into the ink; "One graph." / "Two agents." in Inter 600 on the left; the small mark at the bottom left. It
writes `out/thumbnail-1280.png` (about 490 KB). The words are 75 px at 1280 wide, not 120: at 120 they would not fit
beside a graph that reads. Checked at 320x180: the words, the orange Claude Code mark and the graph still read. The
bottom-right 200x100, where YouTube puts the duration, holds only the field.

[yt]: https://support.google.com/youtube/answer/72431
