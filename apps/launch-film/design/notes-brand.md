# Brand: the robot mark everywhere (notes for whoever takes over)

The old mark (a 4 x 4 pixel block with a dithered corner) is replaced by the robot head from
`brand/` (`devpilot-mark*.svg`, `devpilot-icon*.svg`, a 100-unit viewBox) in the desktop app, its
icons, the phone app and the website. Everything below is committed by the director up to
`513319c`, except the footer fix at the end of "Done", which is in the working tree.
Nothing is half-edited: the desktop type-checks and the affected tests pass (see "Checks").

## Decisions

- At rest a mark is always the vector (`src/art/mark-shape.ts`, from the `brand/` masters). Cells show
  only while a motion builds or ripples it. The hand-over never dims: the layer on top fades only
  while the layer under it is solid.
- Two rasters of the master in `src/art/mark-cells.ts`:
  - `MARK_32` for the launch (32 x 32).
  - `MARK_16` for home's 36 px mark and every other mark drawn in cells. The 16 grid cannot hold the
    `</>`, so its visor is plain and the code arrives with the vector.
  - Cell edges land on whole device pixels (`cellsByRankAt`).
  - Cells switch on in BAYER4 ordered-dither rank.
- The small weight (thicker stalks, balls and code stroke) is used at 24 px and below; in the icons,
  at 32 px and below. The ICO's 16 px entry is a hand-drawn pixel mark (`PIXEL_16` in
  `scripts/make-icon.mjs`).
- The geometry has three copies, and `tests/mark-cells.test.ts` holds them equal:
  - `src/art/mark-shape.ts`: the app, and the phone through `@desk`.
  - `scripts/mark-paths.mjs`: the icons and Android.
  - `apps/landing/src/icons.ts`: the site, which imports nothing from the app.

## Done: where the robot mark now appears

- **Desktop app**
  - **Static marks.** `LogoMark` keeps its API (size, className, cells) and draws the vector in the
    sidebar header, the top bar's home slot, home, Settings > About and onboarding.
    Files: `src/art/Logo.tsx`, `mark-shape.ts`, `mark-cells.ts` and `art.css`.
  - **The launch** (`src/art/LaunchLayer.tsx`, `launch-light.ts`):
    - One cell ignites, and a wake of dither thresholds builds `MARK_32` from its own cells.
    - It holds while the bridge starts.
    - The crest then opens the ink onto home while the mark glides to its place, its cells handing
      over to the vector on the way.
    - The crest lights only outside the robot's well, so no cells flash through the visor.
  - **Home's build** (`buildMark`): `MARK_16` builds in dither order, the vector comes in under the
    solid cells, then the cells go.
  - **Keystroke echo** (`markEcho`): an antenna tip lights a 1 px ring that widens and fades, left
    then right, 320 ms, never a loop.
  - **Onboarding** (`src/features/onboarding/Onboarding.tsx`, `onboarding.css`): the morph between
    shapes is gone. On a change of step the mark ripples once in dither order (`rippleMark`, about
    520 ms), and it still hands over to home's mark by size.
  - **Tiles** (the working loader) is now one full 4 x 4 dither tile lit in BAYER4 order. The old
    Tiles was the old mark's cells.
  - **`src/art/veil.ts`**: comments and ranks only.
  - **Tests**: `tests/launch.test.ts`, `mark-cells.test.ts` and `web-client.test.ts` have expectations
    updated for the new shape only.
- **Icons**
  - `scripts/make-icon.mjs` regenerated `build/icon.ico`, `icon.icns` and `icon.png`, with the small
    mark at 32 px and below and the Mac plate rules kept.
  - `public/favicon.svg` and `apps/landing/public/favicon.svg` are regenerated.
- **Phone**
  - **Marks**: `mobile/src/ui/marks.tsx`, `Pull.tsx` (the pull builds the mark one dither rank per
    step) and `mobile/src/screens/Home.tsx`, styled in `mobile/src/styles/base.css`, `screens.css`
    and `home.css`.
  - **The live card's step comment**: `mobile/src/lib/note-live.ts`.
  - **Icons and resources**: `mobile/web-icons.ts`, `mobile/scripts/android-icons.mjs` and
    `android-res.mjs`.
  - **Status bar chip**: `LiveCards.java` draws `MARK_16` with integer cells, so every cell has the
    same width.
  - **Android resources**:
    - The mipmap PNGs at all five densities (`ic_launcher`, `ic_launcher_round`,
      `ic_launcher_foreground`), with the same sizes and names, rendered with Playwright's Chromium.
    - `drawable/ic_stat_sable.xml`, centred on the small weight's extent.
    - `drawable/splash_mark.xml`.
    - The adaptive background stays the colour `#0C0C0E`.
- **Website** (`apps/landing`)
  - The nav pill's mark: its tips blink on hover.
  - The hero intro: it builds in cells and ends on the vector with the tip echo.
  - The release toast and the footer.
  - Files: `src/icons.ts`, `intro.ts`, `chrome.ts`, `dark.ts`, `css/base.css`, `hero.css`,
    `sections.css` and `tour.css`.
  - **Not committed yet**: `index.html` and `css/sections.css` rename the footer logo's span from
    `tile` to `footer-tile`. The generic `.tile` card rules (18 px padding, a 44 px svg, a dark hover
    fill) applied to it and pushed the mark out to the corner of its 34 px box. That clash predates
    the new mark.
- **Docs**: `CLAUDE.md`'s Effects paragraph (the launch, home's build, the echo) and the phone 2.18 and
  2.21 lines. `apps/landing/README.md` and the root README needed no change.

## Left: what still shows the old mark

- **`docs/*.png`**: all nine show the old mark (and the old "Sable" name) in the sidebar header:
  - accounts, appearance, files, home, live, race, review, session, usage.
  - `home.png` also has the big mark on home.
  - The README uses every one except `home.png`. The brief said not to touch them: they need a
    re-shoot with `scratch/docs/lib.mjs` (1440 x 900 at 2x, empty home) against the packaged app.
- **`apps/launch-film/`**: out of this work's bounds. The capture agent re-shot its footage with the
  robot mark (`513319c`).
- **APK**: not built. `LiveCards.java` was checked only with a stub harness (javac, no `android.jar`).
- **Phone type-check**: the full `tsconfig.json` cannot run here because `mobile/`'s packages are not
  installed. Only an isolated check of the phone's mark files ran.

## Commands to finish and to check

Run from the repository root. Wrap heavy commands in
`flock /tmp/claude-0/s/651551482268/scratchpad/heavy.lock`, and unset `SABLE_WEB`.

```sh
# type-check (desktop build config; the full config needs `npm install --prefix mobile`)
pnpm exec tsc --noEmit -p tsconfig.build.json
# the mark's tests (passed: 4 files, 44 tests)
env -u SABLE_WEB node_modules/.bin/vitest run tests/launch.test.ts tests/mark-cells.test.ts \
  tests/boot.test.ts tests/view-veil.test.ts tests/web-client.test.ts
# the wider set run once: 23 of 25 files passed; the two failures need mobile/'s packages
# (tests/mobile-notice-logic.test.ts: @capacitor/core; tests/web-build.test.ts: jsqr)
# icons: build/icon.ico, icon.icns, icon.png
node scripts/make-icon.mjs
# Android launcher PNGs, the adaptive foreground, ic_stat_sable.xml and splash_mark.xml
node mobile/scripts/android-icons.mjs
```

## Checks and pictures

The pictures are in `/tmp/claude-0/s/651551482268/scratchpad/brand/`:

- **Films**: the launch, stepped and in real time (`films/frozen`, `films/launch`); home's build and
  hand-over (`films/home`); the echo (`films/echo`, rings alternating left and right, about 300 ms,
  nothing left at rest); onboarding (`films/onb-sheet.png`).
- **App shots** (`shots/`): the sidebar and the top bar at 2x and 125%, home, home with the sidebar
  closed, About, and onboarding steps 1 and 2.
- **Icons**: 16 to 256 px and the Mac plates (`icon-small.png`, `icon-mid.png`).
- **Android**: the launcher set (`android-sheet.png`).
- **Website**: `site2/` has the header, the hero, the nav hover, the footer and the intro frames.
- **Open**: in the headless screencast, home's mark shows one soft frame at about 1317 ms. This is
  probably Chrome re-rasterizing at the end of the 1.5 to 1 scale animation, which the old mark had
  too.
