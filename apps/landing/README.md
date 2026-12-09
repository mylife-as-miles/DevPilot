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
| Hero and intro | `src/intro.ts`, `src/hero.ts`, `css/hero.css` | A cines `Film` of about 8 s: a prompt is sent, three agents start, their cursors draw the page's placeholders, and the painted sky etches in, then takes colour. A visitor sees it once per session; wheel, touch or a key hurries it, and Esc skips it. Afterwards the painting has a scroll parallax. |
| Tour | `src/tour.ts`, `css/tour.css` | A Devpilot window pinned while you scroll through six scenes: a conversation, a race, a chart widget, the phone, accounts and limits, appearance. Scenes change under the app's dither veil. |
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

## Publishing

`.github/workflows/landing.yml` builds the site on pull requests that touch it. On `main` it also
publishes the build to GitHub Pages. `LANDING_BASE` sets the public path: the workflow serves the
site under `/<repository>/`. Before the first deploy, choose "GitHub Actions" as the Pages source
in the repository's settings.

## Accessibility and motion

- Reduced motion skips the intro and every dissolve, and shows the final pictures.
- Scroll clocks sleep away from the viewport.
- Controls have focus states and names.
- The FAQ uses `aria-expanded` with `inert` panels.
