# Notes: copy

## Made

- `src/copy.json`: every line final (`draft: false`), ids and shape unchanged (only `text` and `draft` touched).
- `design/FACTS.md`: each claim of the film and the publish texts with its source; what was cut and why.
- `design/RESEARCH.md`: what the hackathon and its judges ask of the video, launch-video practice, what to change.
- `publish/DEVPOST.md`, `publish/YOUTUBE.md`, `publish/THUMBNAIL.md`, `publish/captions.srt`, `publish/make-srt.mjs`.

## Run again

```sh
node apps/launch-film/publish/make-srt.mjs --check       # captions.srt; lines with less time than they need
node apps/launch-film/publish/make-srt.mjs --chapters    # YouTube chapters from timeline.json
node apps/launch-film/publish/make-srt.mjs --sync-dir <dir> --out <file>   # try other sync files
```

Without `design/sync-story.json` and `design/sync-relate.json` every caption is placed by its section (title and end
as cards whose lines stand together). Once the scene agents write `{ t, kind: 'caption', about: '<copy id>' }`
entries, rerun it: those lines take the scenes' times. An entry may carry `t1`, `end` or `dur`, or a `caption-out`
entry may end it.

## The voice

motion-recreation's captions: "how do you communicate that you're going through a change?" "you dont." "you just
show it." A question, then short plain answers. Here, in sentence case with full stops. Each Relate section is the
same three beats: a question (`.1`), what the graph holds (`.2`), the payoff across agents or a restart (`.3`).
Montage labels have no full stop: they are names.

## Timing (0.25 s a word plus 0.6 s)

| Section | Length | Lines need | |
| --- | --- | --- | --- |
| open | 14 s | 10.95 s | room for the fold into the mark |
| title | 8 s | 2.95 s | |
| app | 18 s | 5.8 s | app.1 is 8 words, the one caption over 7 (the README's own phrase) |
| relate | 4 s | 3.2 s | was 3.7 s; relate.1 shortened |
| memory, codebase, handover, failures | 10 s each | 6.05 to 6.8 s | |
| graph | 6 s | 2.1 s | |
| montage | 18 s | 24.45 s | does not fit: see below |
| end | 8 s | the notice alone 7.1 s | the notice must be up from about 108.3 s with the card |

Montage: 17 labels of 2 to 4 words need 1.1 to 1.6 s each, and a slot is about 1.06 s. Either trim to about 12
features (RESEARCH.md suggests dropping usage, review, lanes, terminal, navigator) or let each label hold across two
captures. If the director keeps 17 at one beat pair each, two-word fallbacks that fit: Race, Widgets, Check, Delegate,
Phone, Accounts, Usage, Review, Triage, Until, Compare, Lanes, Pulls, Browser, Terminal, Navigator, Customize (these
name the feature but say less; I prefer the current labels with fewer features).

## Open

- The app's Context panel says "RelateDB 1.5.0"; the captions say "Relate", Neo4j's name for it. Fine on screen
  together, but the director may prefer one name.
- `end.3` is the repository address, checked public on 9 Dec 2026 (MIT). The author may prefer the release page or
  the Devpost page.
- The trademark line (README, Trademarks) is in the YouTube and Devpost texts, not on the end card: no copy id for it.
- DEVPOST.md's "What is new" paragraph needs the author's confirmation (the clone is shallow before `e4eb997`).
- The hackathon's own Rules tab could not be read (Devpost answers 403 to automated reads): video hosting and
  visibility are unconfirmed.
