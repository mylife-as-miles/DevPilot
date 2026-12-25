# The desktop shell

Electron and its windows, start-up, quitting, updates, keep awake, Mac builds, which programs may be started. Newer blocks stand lower and win where they differ.

- macOS (experimental, written and checked without a Mac): `electron-builder` `mac` config in package.json (dmg + zip, ad-hoc signed, hardened runtime, `build/entitlements.mac.plist`, icon from `scripts/make-icon.mjs` → `build/icon.icns`), built by `.github/workflows/mac.yml` on macOS runners (one per chip; it also starts the packaged app once and uploads a screenshot). Shell differences live in `electron/main.ts` (Sable menu with Settings, File, Edit, View, Window; closing the window keeps the app in the Dock, `activate` reopens it; `pageKey` menu items that send the page's own shortcut) and `server/util/login-env.ts` (a Finder-launched app has launchd's bare PATH: the login shell is asked for its PATH before the bridge starts). Updates: `server/services/update-mac.ts` (zip, a shell script swaps the bundle). The page's `data-desktop='darwin'` rules in `app.css` make room for the traffic lights. Never touch signing identities or add Windows-only calls without a `process.platform` guard.

## Added in 0.2

- Updates (`services/update.ts`, `update.*`, `UpdateState`): the desktop shell asks GitHub for the newest release, downloads its installer in the background (size and SHA-256 checked) and "Restart to update" (sidebar, Settings › About) runs it silently with `--force-run`; while agents work (a turn, or sub-agents still working in the background) it waits. Dev and standalone bridges report `unsupported`.
- Start-up (`src/boot.ts`, `src/lib/boot.ts`, `server/util/boot.ts`): a tiny boot script opens the bridge and asks `app.hello` while the bundle loads and starts the launch light; the launch releases once home is there; the Agent SDK loads from `dist-electron/sdk.cjs` on first Claude use; `SABLE_BOOT_TRACE=1` prints the stages. `app.hello` never waits for an agent's CLI: with nothing cached it answers within 50 ms (installed by a look at PATH, `server/util/cli-present.ts`; the sign-in `checking`, which the window reads as not known yet and never as signed out, `src/lib/sign-in.ts` `signedOut`) and the CLI's own answer follows as `provider.updated`, which also corrects home's agent (`homeAgent`); a phone knows a sign-in only as in or out, so its hello waits for that answer (`CallContext.settled`). The launch's reveal is about 360 ms, the build hurries so the mark stands whole within 100 ms of a ready app, and a start into a chat releases only once the conversation is on screen (1.5 s at most; a key or a click ends the wait, `art/launch-wait.ts`). `SABLE_PORT` gives a test app a fixed origin (`electron/port.ts`: never a port Chromium refuses).
- Keep awake (`core/awake.ts`, `keepAwake` in `electron/main.ts`): while a turn, an /until check or background work (`SessionMeta.background`) runs anywhere, Windows does not suspend; released a minute after.

## Added in 0.2.17

- Tools never run from a project folder (`server/util/which.ts`, `findProgram`): git, `gh` and the terminal's shell are looked up once in the absolute PATH entries outside the folder they work in and spawned by that path (Windows searches the current folder first; a relative PATH entry reads against it). "The folder they work in" is the folder and the checkout it belongs to (`projectFolders`: the nearest folder upward that holds `.git`, found by the folder's real path, so a chat in a subfolder or behind a junction never runs a tool from elsewhere in the same repository); a home folder or a drive that is itself a repository is left out, its tools are the person's own.

## Added in 0.2.20

- Updates: a version that waits for the restart does not end the looking (`Updater.supersede` in `services/update.ts`): a newer release is fetched beside it, checked, and takes its place, so one restart is always enough.

## Added in 0.2.22

- Mac builds: no release before 0.2.22 has Mac files (the workflow failed on a fresh clone and on a retired runner image). `.github/workflows/mac.yml` runs on a published release and by hand (`workflow_dispatch`, with a `tag` it builds that tag's commit and attaches the files).

## Added in 0.2.23

- Quitting (`App.dispose`, `Store.seal`, `electron/main.ts`): the store is sealed first (the last state frozen, armed saves cleared, the dirty tail drained, never a second write of a long chat's base), then the handles close; the shell hides the window and waits up to 10 s for the bridge's word that it saved. A state file that exists but could not be read is never written over: the bridge says so, takes no changes and reads again.

## Added in 0.2.42 (still the bridge of 0.2.37)

- A restart for an update says what it waits for (`server/services/update.ts` `updateHolds`, `UpdateState.waits`, `UpdateWait`; `src/features/sidebar/update-wait.ts`, `SidebarFooter.tsx` `UpdateRow`, Settings › About; `tests/update-waits.test.ts`, `update-wait-words.test.ts`). The owner's click waited ten minutes with nothing running that any view showed: what held it was an agent process's own state or a step of Sable's in flight. The bridge names what holds the restart by the rule it waits by (per chat a turn, a start, a question to the person, a move, sub-agents, a young background command, a wake-up due, the agent's own word; or Sable's own step); the sidebar row names the chat ("Waits for <chat>", or the count) and its menu lists each chat with what it holds, opens it on a click, and offers "Restart now" (`update.install { force }`: the person read what that ends) and Cancel. While it waits it looks again every 15 s (work that ends without a word from its chat left the next look half an hour away), and a step of Sable's own holds a restart three minutes at most (`boundedHold`).
