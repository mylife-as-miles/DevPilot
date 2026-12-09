# Devpilot website

The landing page for the released Devpilot app. Vanilla TypeScript and CSS built with Vite; all
motion comes from [`@devpilot/cines`](../../packages/cines), the workspace's motion engine.

```sh
pnpm landing:dev       # http://localhost:5190
pnpm landing:build     # type-check, then build into apps/landing/dist
pnpm landing:preview   # serve the build on http://localhost:5191
pnpm landing:film      # render the hero's intro to out/intro.mp4 (see below)
```

From this folder the same scripts are `pnpm dev`, `build`, `preview` and `film`.

## What is on the page

| Section | Where | What moves |
| --- | --- | --- |
| Hero and intro | `src/intro.ts`, `src/hero.ts`, `css/hero.css` | A cines `Film` of about 8 s. It opens on Devpilot's own home screen (the dither field, the mark, "What are we building?" and the composer with its cove and send key), a prompt is typed and sent, three agents start, the dither veil dissolves home into paper, their cursors draw the page's placeholders, and the painted sky etches in, then takes colour. A visitor sees it once per session; wheel, touch or a key hurries it, and Esc skips it. Afterwards the dawn lives: its sky, glow, streaks, clouds and ranges are painted as separate layers (`sceneLayersSoon`, one per idle moment) and drift at their own pace on the compositor (`loopGroup`), with a scroll parallax. Off screen or in a hidden tab the drift pauses; under reduced motion the painting stays still. |
| Tour | `src/tour.ts`, `css/tour.css` | A Devpilot window pinned while you scroll through seven scenes: a conversation, a race, a shared memory you can recall in Codex, a chart widget, the phone, accounts and limits, appearance. Scenes change under the app's dither veil. |
| Feature cards | `sections.ts` `initCards` | A carousel you can drag, throw or step with the arrows and the keyboard, with a small working mock per card. |
| Sub-agents | `dark.ts` `initFleet` | Three chats' sub-agents finish as you scroll, and "While you were away" fills in. |
| Set up | `sections.ts` `initSetup` | Sign-ins that check and land, a folder picker whose pill follows the pointer, a prompt that types and sends. |
| Numbers, changelog, download, questions | `chrome.ts`, `sections.ts` | Counting figures, two marquees, the Installer and Portable toggle, pixel tiles, accordions. |
| Phone and the last word | `dark.ts` | A phone that tilts with the pointer over a night painting; cumulus in ivory dots that dissolves in from below. |

Paintings (`paint.ts`, cines `scenes`) are drawn in code from a seed when they come near the
viewport. Nothing on the page is a photograph or a stock picture.

Every figure and claim comes from the app's README and CLAUDE.md: release notes, measured times
and sizes. `src/content.ts` holds the cards, changelog and questions; `src/release.ts` asks GitHub
for the newest release and updates every version, size and link when it is newer than the one the
page was built with.

## The intro as a video

`?film` puts the page in film mode. The intro does not play by itself, and `window.FILM.renderAt(t)`
draws any instant. `scripts/film.mjs` starts the site, steps through the film at a fixed frame
rate, and pipes each frame to ffmpeg:

```sh
node scripts/film.mjs --size 1920x1080 --fps 30 --out out/intro.mp4
node scripts/film.mjs --size 1080x1080 --from 2 --to 6 --frames out/frames
```

It needs ffmpeg and a Chromium (`CHROME=<path>`, Playwright's own browser, or an installed
Chrome or Edge). `?intro` replays the intro on a normal visit, and `?nointro` skips it.

When `public/sound/sounds.json` exists the video carries the intro's soundtrack: the bed and every
cue from that file's `intro` block (the same cues the live page plays), mixed on the film's clock
and brought to -16 LUFS with a true peak of -1.5 dBTP. `--sound off` leaves it silent.

## Sound

Sound is off until the visitor turns it on with the speaker in the nav; the choice is remembered
and, on the next visit, starts again with the first click or key. It is quiet and sparse: a calm
pad under the page (a seamless loop, about -26 LUFS before its gain), a soft tick when a control
is pointed at and a click when it is pressed (fine pointers only), a breath of air when the send
demo sends, a swell when sound comes on, and the intro's cues on the film's clock. Nothing plays
in a hidden tab. `src/sound.ts` is the player (Web Audio; files are fetched and decoded only once
sound is turned on, about 0.6 MB in all).

Every sound is made here from `audio/plan.json` by `audio/tools/sound.py`, run with earshot's
Python:

```sh
PY=~/leonxlnx/earshot/.venv/bin/python
$PY audio/tools/sound.py make     # Stable Audio takes (audio.cpp, CPU) and earshot's coded sounds into audio/gen/
$PY audio/tools/sound.py check    # earshot ranks the takes against their descriptions -> audio/check.json
$PY audio/tools/sound.py finish   # trim, level, loop the bed, encode -> public/sound/*.mp3 and sounds.json
```

The bed and the soft swells come from Stable Audio 3.0 Small (Music and SFX), run locally; ticks,
clicks, keys and plucks, which Stable Audio cannot make well, are earshot's sounds made in code.
`--only id,id` limits a step to some sounds; `pick` on a sound in the plan overrides earshot's
choice of take. Raw takes stay in `audio/gen/`, which git ignores. Levels live in the plan: `ui`
for the page, `intro` for the film's cues. `audio/CREDITS.md` has the sources and licences, and
`audio/LISTEN.md` what to listen for: earshot checks that a take is the kind of sound it should
be, but only ears can judge the mix.

## Publishing

`.github/workflows/landing.yml` builds the site on pull requests that touch it. On `main` it also
publishes the build to GitHub Pages. `LANDING_BASE` sets the public path: the workflow serves the
site under `/<repository>/`. Before the first deploy, choose "GitHub Actions" as the Pages source
in the repository's settings.

## Accessibility and motion

- Reduced motion skips the intro and every dissolve, and shows the final pictures.
- Sound is opt-in, the speaker button says its state (`aria-pressed`), and nothing plays in a hidden tab.
- Scroll clocks sleep away from the viewport.
- Controls have focus states and names.
- The FAQ uses `aria-expanded` with `inert` panels.
