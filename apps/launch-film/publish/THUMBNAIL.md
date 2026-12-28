# Thumbnail

Three pictures for YouTube's Test & Compare, in the film's look: the chapter questions' slam (huge words alone,
sentence case, Inter at weight 680) over the film's own frames. YouTube's own guidance: 1280x720, at least 640 wide
([YouTube Help][yt]). Drawn at 2560x1440, exported as 1280x720 PNG, each well under 2 MB (the limit from a phone).

| Variant | Words | Picture | File |
| --- | --- | --- | --- |
| A | "One graph." / "Two agents." | The finale's graph (film 84.6 s) under the words: Claude Code's orange mark on the left, Codex on the right, checkout and checkout.ts in the middle, the field glowing beneath | `out/thumbnail-a-1280.png` (also `out/thumbnail-1280.png`, the default) |
| B | "Has this" / "failed before?" | The failure graph (film 76.2 s) under the words: the failure episode, "failed · exit 1" and the Codex session that saw it | `out/thumbnail-b-1280.png` |
| C | "Devpilot" | The mark large over the name, the title card's field glowing at the foot (film 21.4 s, below its subline) | `out/thumbnail-c-1280.png` |

Every word is the film's own line (`src/copy.json`: graph.1, failures.1, title.1). The words stand at the top (the
handbook's preference) and are 145 to 165 px tall at 1280 wide: checked at 320x180 and 160x90
(`out/thumbnail-sizes.png`), where all three still read. The small mark stands at the bottom left of A and B; the
bottom-right 200x100, where YouTube puts the duration, holds only the field or the ink.

**Title for the test:** run all three under title 1 or 2 of `YOUTUBE.md` ("What Claude Code learns, Codex finds:
Devpilot with Relate by Neo4j", or "Devpilot: Claude Code and Codex in one app, with Relate by Neo4j"): they repeat
none of their words but the name in C ("Devpilot: your coding agents, in one calm place" repeats "agents"). Note which variant won here once YouTube says.

## Not

No screenshot of the whole app (it reads as grey at thumbnail size), no Claude model names, no arrows, no faces, no
gradient text, no glow, no uppercase. No Relate or Neo4j logo (their marks are not ours to use); the title and
description name them.

## Make it

`bash apps/launch-film/publish/thumbnail/make.sh` (alone, one heavy job at a time) renders the three film stills
beside `thumb.html`, copies the marks from `brand/` and the film's variable Inter, shoots `thumb.html?v=a|b|c` at
2560x1440 (`shoot.cjs`) and writes the three uploads and the size sheet to `out/`. The 10 Dec thumbnail (the finale's
graph beside 75 px words) is variant A's ancestor; its words were too small at phone size.

[yt]: https://support.google.com/youtube/answer/72431
