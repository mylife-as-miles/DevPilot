# Notes: copy

## Made

- `src/copy.json`: every line final (`draft: false`). Existing ids keep their shape (only `text` and `draft`
  touched); the revision of 9 Dec adds `end.4`, five montage features and four montage chapter headings in the
  same shape.
- `design/FACTS.md`: each claim of the film and the publish texts with its source, the website's lines with theirs,
  what was cut and why.
- `design/RESEARCH.md`: launch-video practice, and what the hackathon asks of the video (the same cut is its demo).
- `publish/DEVPOST.md` (the hackathon text), `publish/YOUTUBE.md` (the launch video), `publish/THUMBNAIL.md`,
  `publish/captions.srt`, `publish/make-srt.mjs`.

## Run again

```sh
node apps/launch-film/publish/make-srt.mjs --check       # captions.srt; lines with less time than they need
node apps/launch-film/publish/make-srt.mjs --chapters    # YouTube chapters from timeline.json
node apps/launch-film/publish/make-srt.mjs --sync-dir <dir> --out <file>   # try other sync files
```

Without `design/sync-story.json` and `design/sync-relate.json` every caption is placed by its section (title, relate
and end as cards whose lines stand together; the montage as labels that hold about 2.2 s, two or three at a time).
Once the scene agents write `{ t, kind: 'caption', about: '<copy id>' }` entries, rerun it: those lines take the
scenes' times. An entry may carry `t1`, `end` or `dur`, or a `caption-out` entry may end it.

## The film's words, in order

The open is the problem; the title answers with the place; the app says what the place is; the bridge carries the
theme into Relate, the main highlight with the most time; the montage is the rest of the website; the end card is the
website's last word.

```
open      What did your agents learn yesterday? / A new chat starts without it. / The decision. The file it touched.
          The test that failed. / Scattered. / Unless they are connected.
title     Devpilot / Your coding agents, in one calm place.
app       Everything the CLIs can do, finally in view. / Your agents do the work. / Devpilot shows it.
relate    Context, connected. / Relate by Neo4j, embedded. On your machine.
memory    Why did we build it this way? / Claude Code records why, during the task. /
          After a restart, Codex finds it through checkout.ts.
codebase ... failures   (question, what the graph holds, the payoff; unchanged)
graph     One graph. Two agents. Every account.
montage   four chapters, 22 names (below)
end       Devpilot / Give your agents one calm place. / github.com/mylife-as-miles/DevPilot /
          Free and open source. Built with Relate by Neo4j. / the notice
```

"Unless they are connected." comes back as "Context, connected." at the bridge. "One calm place" is said twice, at
the title and the end, as the website does; app.1 takes the website's features h2 so it is not said three times.
Nothing frames Relate or anything else as new, and nothing mentions the hackathon (the author, 9 Dec).

The memory section tells the website's project-memory story (`apps/landing/index.html` `#project-memory`, 9 Dec):
its h2 as the question, then the figure's path in its own words, file `checkout.ts`, the task that touched it, the
decision recorded during the task, its Claude Code session as the source, and the restart. memory.2 (7 words,
2.35 s) fits the 2.4 s between memory.1's end and the restart; memory.3 (8 words, 2.6 s) has 3.3 s after it.

## The montage's chapters

The montage shows 22 features in 18 s, two or three names on screen at a time, so each name holds about 2.2 s. The
chapter headings (`montage.ch1` to `ch4`) are the website's own headings, optional, for scenes-story to group by.
`app.1` uses the features' h2 ("Everything the CLIs can do, finally in view."), so `ch1` is the website's h3 over its
tiles, "Everything is included.". Grouped as the website places them where it does (its feature cards and its
tiles under ch1, its fleet section under ch2, its night and release items under ch3, the phone's own section as
ch4), in the order of scenes-story's `MONTAGE_CHAPTERS`:

| Chapter | Heading | Features (copy ids) | About |
| --- | --- | --- | --- |
| ch1 | Everything is included. | navigator, until, race, lanes, compare, review, widget, browser, terminal, pulls, customize | 11 names |
| ch2 | Sub-agents work on. You're pinged when it matters. | subagents, tracked, steer, check, triage | 5 names |
| ch3 | Built for chats that run all night. | accounts, usage, spare, away, stopall | 5 names |
| ch4 | Your whole desk, in your pocket. | phone | 1 name, the calm last card |

One difference from scenes-story's list of 9 Dec: customize belongs under ch1, not ch4. "Customize the look" is one
of the tiles the website heads "Everything is included." (`content.ts` line 116), and it is not a phone feature;
the phone then stands alone as the last card. `make-srt.mjs` follows whatever the scene's list says, so the
captions match the film either way.

The headings are long for a montage (ch2 is 8 words, 2.6 s to read): shown small above the names, each from its
chapter's first cut, they read. If ch2 must be shorter, its first half alone, "Sub-agents work on.", is the
website's own split (the second half is set dim there); keep the others whole.

Labels: the website's names wherever the website has one (features, tiles, release names); my own for check
("Check with Codex"), subagents ("Sub-agents across agents"), pulls ("Pull requests and checks"), browser ("Browser
beside the chat") and terminal ("Terminal and scripts"). "A navigator for long chats" is five words, one over the
montage's four, kept as the website names it.

For scenes-story (not mine to change): `end.4` needs a place on the end card (`END` in `src/kit/story-plan.ts`
places name, built, url and notice), and the ring's icons (`FEATURE_ICON`) must cover the five new ids (spare, away,
stopall, tracked, steer). SHOTS.md already lists their captures.

## Timing (0.25 s a word plus 0.6 s)

| Section | Length | Lines need | |
| --- | --- | --- | --- |
| open | 14 s | 10.95 s | room for the fold into the mark |
| title | 8 s | 3.2 s | a card: the name, then the h1 |
| app | 18 s | 5.8 s | app.1 is 8 words, the website's h2 |
| relate | 4 s | 3.45 s | read in turn it is tight (3.4 s between lead and tail); as a card, relate.2 under relate.1, it reads |
| memory, codebase, handover, failures | 10 s each | 6.05 to 6.8 s | |
| graph | 6 s | 2.1 s | |
| montage | 18 s | 22 names of 1 to 5 words, 0.85 to 1.85 s each | fits at about 2.2 s a name, two or three at a time |
| end | 8 s | the notice 4.6 s | the plan puts the notice up at 110.75 s: 5.25 s to the end |

The end notice went from 26 words (7.1 s) to 16 (4.6 s) and says the same: every agent turn is scripted, the
projects and accounts are samples, the Relate stores and searches are real.

## Open

- The app's Context panel says "RelateDB 1.5.0"; the captions say "Relate", Neo4j's name for it. Fine on screen
  together, but the director may prefer one name.
- `end.3` is the repository address, checked public on 9 Dec 2026 (MIT). The author may prefer the website's address
  once it is published (GitHub Pages from `main`).
- The trademark line (README, Trademarks) is in the YouTube and Devpost texts, not on the end card: no copy id for it.
- DEVPOST.md's paragraph on the work done for the hackathon needs the author's confirmation (the clone is shallow
  before `e4eb997`).
- The hackathon's own Rules tab could not be read (Devpost answers 403 to automated reads): video hosting and
  visibility are unconfirmed.
