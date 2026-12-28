# Handover: Devpilot's launch film (and the work around it)

For the next agent session. Read this first, then `design/DECISIONS.md`, `design/TEAM.md` and the repository's
`CLAUDE.md` (its "Design language" section twice). Written 9 Dec 2026, about 23:00 UTC.

**Where it stands (10 Dec, about 04:40 UTC):** the cut is final and delivered to the author as
`out/devpilot-launch.mp4` (116.000 s, 1920x1080, 30 fps, 223 MiB, -14.1 LUFS, -1.5 dBFS true peak), with
`out/thumbnail-1280.png` and `publish/captions.srt`. Four judges' rounds: the fourth passed (7.71 and 7.57); what each
round fixed and left is in `design/DECISIONS.md`. Left to the author: upload to YouTube, put its link in `DEVPOST.md`,
read the Devpost Rules tab by hand (it answers 403 to automated reads), submit, and answer decision 6 below (is the
Relate project intelligence the hackathon work?).

**Since then (10 Dec, the author's second pass):** the author asked for the film to move like two new reference reels
("too slow, too paced, too non-dynamic") and for a narrator like the OpenAI motion reel's. The kinetic grammar is
built (`src/kit/kinetic.ts`, `kinetic-stage.ts`; the open and the title rewritten, every caption's words snap in,
the stage is kicked on every hit and cut on the bar in the app section). A voice-over was made (Gemini TTS, Gacrux,
newsreel, an old-film filter) and the author removed it on hearing it: "The voice over is bad remove it... Make it a
more upbeat sound like apple kinetic stomp typography". So the score is now a stomp-and-clap groove in D major and
every caption word lands on an eighth note as a hit of it (stomp typography). The rows "Motion", "Voice" and "Music"
in `design/DECISIONS.md` say what each does. Once the author accepts the new cut, it replaces
`out/devpilot-launch.mp4` as the upload.

**Legibility pass (11 Dec):** a viewer told the author some of the text was hard to read, and the author sent a
reference reel for how stomp kinetic typography is made. Every running caption, name and label is larger, the four
chapter questions slam in alone at 108 px over a dimmed scene, and the app cards show the app's words at 26 px. The
row "Legibility" in `design/DECISIONS.md` has every size and what was left. The cut with it is `out/launch-r9.mp4` (r8 was its first render, before the graph
beside the wider cards was reframed).

**Deadline: Fri 11 Dec 2026, 6 PM Pacific** (Relate by Neo4j Hackathon submissions close). The video must be
1 to 2 minutes. Upload it a day early: processing can take hours.

## 1. What the author asked for

Osita Miles (the author; GitHub `mylife-as-miles`) asked for these, in order:

1. **A landing page in a monorepo, "like clonk", but with Devpilot's own brand.**
   - Done: `apps/landing`, plus the motion engine `packages/cines`.
   - The hero is animated with cines.
   - It has sound from Stable Audio and earshot.
   - Its intro opens on the app's real home screen.
2. **The launch film.** The author's words, lightly cut:
   - "Have another group of agents to work on the demo... With cines engine motion graphics and any relevant
     information... Like YouTube etc... It should be like a real launch video with demo of the product... That shows
     every single feature of the application plus how it works with relatedb For https://relate.devpost.com/... And
     use these videos for inspiration...to be like it... And you can be more creative about it and also style, code
     taste of the current landing page and software ui... Have multiple agents to work on it
     https://github.com/Leonxlnx/motion-recreation You can also use this for inspiration and also it's voice..."
   - What the author clarified afterwards:
     - It is a **product launch film first**, not a hackathon video, though the same cut is the hackathon
       submission.
     - It **shows every feature** of Devpilot, with the same information as the landing page.
     - **RelateDB is the core.** "Not as a new feature but a feature like the rest and the main highlight": never
       call Relate new, never use an "introducing" beat.
     - The film never mentions the hackathon.
3. **The logo.**
   - The author's blue robot logo is to become black and white SVG.
   - "use it across the repo even the landing page".
   - Done: `brand/`, with the original PNG in `brand/source/`. The app, the icons, the phone app and the website use
     it (`design/notes-brand.md`).
4. **Last request:** "Push everything to GitHub and give me a handover to another agent session... include all your
   references". This file is that handover.

## 2. Where everything is

- **Repository:** `github.com/mylife-as-miles/DevPilot`, branch **`ccr-af086247-02a3lj`**.
  - Develop and push there only, with `git push -u origin ccr-af086247-02a3lj`.
  - The author pushes to this branch too. If a push is rejected:
    `git fetch origin ccr-af086247-02a3lj && git merge --no-edit FETCH_HEAD`, then push again. Never force-push.
  - No pull request unless the author asks.
- **The film:** `apps/launch-film/` (package `@devpilot/launch-film`). Its `README.md` covers how to watch, render
  and build it.
- **The production's memory:** `apps/launch-film/design/`.

  | File | What it holds |
  | --- | --- |
  | `DECISIONS.md` | Every decision the author settled |
  | `TEAM.md` | How the six agents worked: who owns which files, the lock, the rules |
  | `FACTS.md` | Where each claim comes from |
  | `RESEARCH.md` | Hackathon rules, what judges reward, launch-video research, with sources |
  | `SHOTS.md` | The shot list |
  | `notes-<agent>.md` | Each agent's notes, decisions left open, rebuild commands |
  | `sync-*.json` | The sync points that sound uses |

- **Publishing texts:** `apps/launch-film/publish/`.
  - `DEVPOST.md`: the submission text.
  - `YOUTUBE.md`: title, description, chapters.
  - `THUMBNAIL.md`.
  - `captions.srt`, made by `make-srt.mjs`.
- **What is not in git** (each is made again by scripts):

  | Path | Size | Made by |
  | --- | --- | --- |
  | `public/footage/*` | about 270 MB | the capture scripts, section 5 |
  | `audio/gen/` | `sa` 29 MB, `produce` 91 MB | the sound tools |
  | `audio/out/` | `mix.wav` 33 MB | the sound tools |
  | `out/` | | renders |

  The manifests (`public/footage/*.manifest.json`) are committed.
- **cines-engine:** `github.com/mylife-as-miles/cines-engine` holds the author's production handbook as a skill
  (`.claude/skills/cines-engine/SKILL.md`; `references/motion-graphics.md`, `sound.md` and `environment.md` matter
  here).
  - Add that repository to the session to load the skill.
  - Nothing of this production was written there. Per the skill, its lessons go into the skill only after the
    author signs the film off.

## 3. State on 9 Dec, 23:00 UTC

**Done:**

- **Every scene of the 1:56 film**, 1920x1080 at 30 fps, 120 BPM, eleven sections in `src/timeline.json`:

  | Section | Time | What it shows |
  | --- | --- | --- |
  | Open | 0 to 14 | Paper and ink: "What did your agents learn yesterday?" Scattered context: a decision, a commit, a failed test. |
  | Title | 14 to 22 | The robot builds from dither cells into "Devpilot", then "Your coding agents, in one calm place." |
  | App | 22 to 40 | Real app: home, typing, sending, a turn, the model panel. |
  | Relate | 40 to 90 | One graph world through project memory, codebase graph, intelligent handover and engineering experience, with the real Context tab inside the graph, ending on "One graph. Two agents. Every account." |
  | Montage | 90 to 108 | The website's 22 features in four chapters. |
  | End | 108 to 116 | The robot, "Give your agents one calm place.", `github.com/mylife-as-miles/DevPilot`, "Free and open source. Built with Relate by Neo4j.", and the notice "Agent turns are scripted. Projects and accounts are samples. The Relate stores and searches are real." |

- **The words:** every word on screen is in `src/copy.json`.
- **App footage:** complete, with the robot mark in every shot. capture-app: 35 shots (`design/notes-capture-app.md`).
- **Relate footage:** complete. capture-relate: 15 shots, run 6, with the website's wording in every shot ("Update
  the checkout response", "Keep total and currency for older clients"; `design/notes-capture-relate.md`).
- **The sound:**
  - `audio/out/mix.wav`: −14.0 LUFS, −1.6 dBTP, exactly 116.000 s.
  - Read `audio/LISTEN.md` and `audio/CREDITS.md` (Stable Audio credit; Stability AI Community License).
  - Nobody has listened to it. Every judgement is from measurements and earshot.
- **The robot mark across the repo.** The README's nine `docs/*.png` screenshots still show the old mark and the old
  name; they need a re-shoot with the docs recipe (see `design/notes-brand.md`).
- **A full render of the film so far.** The author has it: `devpilot-film-so-far.mp4`, 233 MB, sent 9 Dec 22:45 UTC.
  It was made before the last footage landed, so its app clips show the old mark and its Relate clips the old decision
  title.

**Left, in this order:**

1. **Re-pin the Relate scenes to the new footage.**
   - Run 6 changed the sequences' lengths.
   - The scenes' `play.from` offsets must land on the landmarks in the shot table of `notes-capture-relate.md`:
     save 1.4 in `src/scenes/memory.ts`, build 1.2 and impact 3.3 in `codebase.ts`, failures search 2.6 in
     `failures.ts`.
   - Also check every montage crop against its manifest's `focus` region, and app-send's impact against 26.25 in
     `design/sync-story.json`.
2. **Fix what the director's review found** (section 6).
3. **Render, then get an independent review.**
   - Render the whole film and make contact sheets.
   - Have one or two fresh subagents review frames only, picture first.
   - Fix what they agree on, as the cines-engine skill's "Review before the author sees it" says.
4. **Re-run the mix** (`scripts/audio-mix.sh`, about 30 s) whenever a sync file or the timeline changes. Add
   `--produce` if the score's notes moved.
5. **Finish the publishing texts.**
   - Regenerate `publish/captions.srt` with `make-srt.mjs`.
   - Check `publish/DEVPOST.md` and `YOUTUBE.md` against the final cut.
6. **Final render** (section 5). Send it to the author with an honest list of what was checked.
7. **The author uploads** to YouTube (public unless the Devpost Rules tab says otherwise) and submits on Devpost.
   - Devpost answers 403 to automated reads, so someone must read the Rules tab by hand: where the video is hosted
     and whether it must be public are unconfirmed.

## 4. The author's standing rules (keep every one)

- **Truth:**
  - Every claim comes from the README, `CLAUDE.md` or `docs/intelligence/*.md`, or from Relate's own docs as
    `design/FACTS.md` cites them.
  - No invented figures, testimonials, users or comparisons.
  - Footage is the real app with the scripted Demo agent and sample projects, and the end card says so.
- **No Sable and no upstream.** The author removed every mention of Sable and of the upstream project from the README,
  the footer and DEVPOST.
  - Never capture the About panel or the "Upstream on GitHub" menu.
  - Lane and race branch names read `sable/...`: crop them out of frame. Don't change the app.
- **No Claude model names with a version on screen.** Use the Demo models ("Demo Large" and the others).
  - Never put a model identifier in a commit, code or an artifact.
- **Real agent turns cost the author's quota.** Use the Demo agent only.
- For captures, point `SABLE_HOME`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME` and `HOME` at empty throwaway folders.
- **Paid generations wait for the author's go** on a full package: the script, the voice, the exact prompt, the model
  and the cost. This covers ElevenLabs, Gemini voices and Higgsfield. There is no narration: the author removed it (10 Dec).
  ElevenLabs was refused on 10 Dec by a payment problem on the account.
- **Nothing copied from the references:** no footage, artwork, soundtrack or type. motion-recreation's audio and art
  are unlicensed.
- **Design:** the app's own language.
  - Monochrome ink and ivory.
  - Colour only in the dither field and the agent marks (Claude Code #d97757, Codex ivory).
  - Inter in sentence case. No uppercase labels, no kickers, no em dashes, no exclamation marks.
  - Every frame is a pure function of t: no `Math.random`, no `Date`, no CSS animations.
- **The machine:**
  - One heavy job at a time: captures, renders, Vite builds, Stable Audio, encodes. Wrap each in a shared
    `flock <scratch>/heavy.lock`.
  - Kill what you start.
  - Never point TEMP inside a git work tree.
  - Never touch `release-sable/` or `%TEMP%/sable-update`.
- **Reporting:** say what was checked and how. Never claim to have heard audio.
- **Commit messages end with the session's attribution lines.** Commit after each working step: the author's stop
  hook asks for no uncommitted changes.
- **The author's email is private.**

## 5. Running it in a fresh container

The repo root is `/home/user/DevPilot` here; adjust paths.

**Setup:**

```sh
# Node 22 and pnpm 10. Here pnpm was installed into a scratch folder: npm i --prefix <scratch>/pnpm10 pnpm@10
pnpm install                                       # at the repo root; mobile/ is not needed
# Chromium: /opt/pw-browsers/chromium (preinstalled; set CHROME=... elsewhere). ffmpeg on PATH.
```

**Watch and render the film** (from `apps/launch-film`):

```sh
pnpm dev                                           # http://localhost:5192/  (?t=44 opens at 44 s)
pnpm exec tsc --noEmit                             # type-check the film
flock <scratch>/heavy.lock node scripts/render.mjs --crf 22 --out out/launch.mp4   # about 22 minutes, 3480 frames
node scripts/render.mjs --stills 3,44,92           # single frames for reviews
```

- At `--crf 22` the whole film is about 233 MB. At the default `--crf 16` it is about 870 MB, too big to send.
- The render muxes `audio/out/mix.wav` when it exists.

**Captures** (from the repo root; each starts its own server on a throwaway profile):

```sh
export APP_SCRATCH=<scratch>/capture-app RELATE_SCRATCH=<scratch>/capture-relate RELATE_LOCK=<scratch>/heavy.lock
flock <scratch>/heavy.lock node_modules/.bin/tsx apps/launch-film/scripts/capture/app-capture.ts main
flock <scratch>/heavy.lock node_modules/.bin/tsx apps/launch-film/scripts/capture/app-montage.ts desk   # also: work, lanes, web
node_modules/.bin/tsx apps/launch-film/scripts/capture/relate-capture.ts --rebuild   # takes the lock itself; 10 to 40 min
```

- App groups take about 1 to 3 minutes each.
- For the Relate capture: `--only a,b` captures named shots, and `RELATE_SCALE=1.5` lowers the scale (see decision 7).

**Sound:** the full steps are in `design/notes-sound.md`, under "Handover", "From a fresh container". In short:

1. earshot: `git clone https://github.com/Leonxlnx/earshot ~/leonxlnx/earshot`, a venv, a CPU torch, `pip install -e
   ".[mcp]"`, then `earshot doctor --load`.
2. audio.cpp: `git clone https://github.com/0xShug0/audio.cpp ~/0xshug0/audio.cpp`, then
   `scripts/build_linux.sh --backend cpu --target audiocpp_cli`.
3. The Stable Audio 3.0 Small Music and SFX q8_0 GGUF weights at `~/.soundbox/gguf/...` (exact paths in the notes).
4. From `apps/launch-film`: `scripts/audio-mix.sh --takes`, then `--fx`, then `--produce`, then
   `--look --picture`. Set `HEAVY_LOCK` to the lock path.

The takes are seeded, but they were not checked to come out the same on another machine. The surest way to keep this
exact sound is to copy `audio/gen/sa` and `audio/gen/produce` across (120 MB, not in git).

## 6. Known issues

From the director's look at the 9 Dec render and the agents' notes:

**Picture:**

- **Small text in the Relate section.** Footage cards and graph labels are too small to read at phone or Devpost-embed
  size. Check a still at 960 px wide.
- **Cards cut off.** Some Relate cards are cut off at the frame's edge.
- **Captions go quiet around 79.7 to 80.8.**
- **The montage's tiles are coloured.** They use the website's tile colours, which the colour rule may forbid. To make
  them monochrome, pass a single ink to `tileCanvas` (`src/kit/story-icons.ts`, called from `src/scenes/montage.ts`).
- **"GPT-6.2 Astra"**, the Demo's made-up Codex model name, shows in `app-m-subagents`. Crop it if it can be read at
  film size.
- **Pull requests stop at the dialog.** There was no GitHub access and nothing was pushed.
- **Phone is a fallback:** Settings › Phone with a pairing code. The phone app's web build needs `mobile/`'s
  packages.
- **The race runs one model twice:** both columns read "Demo Large".
- **"Stop all" counts disagree:** the toast says "Stopped 6 chats", the strip "Resume all 5" (a tracked job's chat
  keeps working).
- **No mouse pointer in headless frames.** `relate-enable` gives the button's region if the film should draw one.

**Sound:**

- **earshot's "realness" score is below its threshold:** 0.34 against 0.40. It comes from the drums, kick and bass
  made in code. Decision 3 below.
- **The Relate chapters may sound busy:** 13 impacts and 11 whooshes in 48 s.
- **Things to listen for:** `audio/LISTEN.md`.

## 7. Decisions waiting for the author

Each is small. Put them to the author with a recommendation and record the answers in `design/DECISIONS.md`.

1. **The end button.** A D add9 hit at 113 (the stomp score), or the softer resolve: `audio/plan.json` `music.end_button`, set to
   `null` for the soft one.
2. **Produced claps and hats.** They are off now to keep the drums on the exact grid: `produce_beat.enabled`. Worth
   one listen with them on.
3. **Accept realness at 0.34**, or re-render the kick and bass through Stable Audio, which costs the exact grid.
4. **"Relate" or "RelateDB 1.5.0".** The captions say "Relate"; the app's Context panel says "RelateDB 1.5.0".
5. **The end card's address:** the repository, or the website once GitHub Pages publishes it from `main`.
6. **The Devpost paragraph on work done for the hackathon** needs the author's confirmation.
7. **The Relate sequences' scale.** At 2x, Chromium paints only 13 to 18 fps of the motion. Re-capture at
   `RELATE_SCALE=1.5` for smoother motion, or try the mixed mode in `notes-capture-relate.md`.
8. **A voice-over**: made and removed 10 Dec by the author (the row "Voice" in `DECISIONS.md`).

## 8. References

**From the author:**

- **The three reference videos** the author uploaded to the first session. They are not in the repository: they are
  other people's work. To use them, ask the author to upload them again. All are 1280x720 at 30 fps.

  | Upload | Length | What it is | What it shows |
  | --- | --- | --- | --- |
  | `6af310de-392082.mp4` | 57 s | A fan-made Google and Gemini motion reel by the Instagram creator @sunieo.ss7 ("Google will you hire me your video editor?") | Spectrum light sweeps on black; a glowing "Ask anything" pill; Google-coloured shapes morphing on white; a wall of colourful app tiles; UI chips floating in space round a mic button; a watch face; a teal pill that becomes a phone with "Ask Gemini"; phone screens; a "Hi Jordan" assistant on white; Gmail, Maps and Google marks at the end |
  | `6bf2e17d-393892.mp4` | 31 s | An OpenAI-style launch reel | Dark blue "too many tabs" with code fragments; a signal line that splits into branching curves to icons ("research_final_v4", "meeting at 5pm"); a blue ring, "connected."; the wordmark building; "What will we build?" composer over a photograph; posters fanned in a ring; a code editor over a misty forest, checks running down and a red line fixed; a voxel cube; labelled dots on paper growing into a labelled tree; "One place to Imagine / Discover" over flowers; the mark |
  | `77d29fb4-392084.mp4` | 33 s | A Gemini reel by the Instagram creator @schurhauz | Dark gradient, "Intelligence evolved"; a dot that becomes a cursor; a dot-matrix halftone dissolve to white; the Gemini composer ("Flash", mic) over a photograph; the sidebar; an image edit; a blue send key clicked; floating cards round a dot; "Welcome to Gemini era"; an end card with store badges |

  On 10 Dec the author uploaded two more reels, also 1280x720 at 30 fps and also not in the repository: a 33 s
  motion reel (`VID_20261208_135338_004.mp4`) and a 31 s narrated one, "Had an idea. Made it move. A personal motion
  project for OpenAI". From them the film took, as ideas only: words that slam in one at a time, a camera that
  whips and is kicked on the hits, cuts on the bar, flashes and shock rings at a change of world, and a narrator who
  speaks the captions (tried, and removed by the author).

  What the film took from the first three, as ideas only:
  - music-led cuts on the beat;
  - a composer pill as the hero;
  - UI floating in space;
  - branching node lines (the second reel);
  - dot-matrix dissolves (the third reel, which is Devpilot's own 4x4 dither);
  - an end card with the mark.

- **The robot logo:** the author's PNG, 1254x1254, is in `brand/source/devpilot-robot-original.png`. The SVGs and
  their geometry are in `brand/README.md`.
- **The author's screenshots** from the landing-page work, also not in the repository:
  - the landing hero ("Your coding agents, in one calm place.", with Download and Star on GitHub, over misty
    mountains);
  - the send demo's composer ("Ask your agents for anything", with Claude Code, Codex and OpenCode chips);
  - the app's home in the Demo ("What are we building?").

  The site in `apps/landing` matches them.

**Online:**

- **motion-recreation:** https://github.com/Leonxlnx/motion-recreation (cloned here at `/home/user/leonxlnx`).
  - The film took the voice of its captions: short, plain, a question and then short answers.
  - Also: paper and ink for the open, pixel objects, film grain.
  - Its audio and art are unlicensed: inspiration only.
- **The hackathon:** https://relate.devpost.com/ (Devpost blocks automated reads). Neo4j's announcement and event page
  are linked in `design/RESEARCH.md`, with the judging criteria:
  - six equal criteria: creativity, usefulness, completeness, clarity, effective use of connected context, and how
    fully the entry uses AI and agentic capabilities;
  - the theme "Context, Connected";
  - the dates.
- **Relate itself:**
  - The embedded graph database, written in Rust, with Cypher 25, Apache-2.0.
  - The app uses `@relate/relate` 1.5.0.
  - Devpilot's Relate features live in `server/intelligence/` and are documented in `docs/intelligence/`: `SCHEMA.md`,
    `HANDOVER.md`, `CODEBASE.md`, `FAILURE-LEARNING.md` and their benchmarks.
  - `design/FACTS.md` maps every caption to these sources.
- **Research on judging and on developer launch videos:** `design/RESEARCH.md`, every source linked. It covers judges'
  notes, AI Tinkerers' video guide, Neo4j's hackathon write-ups, dx.tips, and the captions survey.
- **Sound tools:**
  - earshot: https://github.com/Leonxlnx/earshot (MIT).
  - audio.cpp: https://github.com/0xShug0/audio.cpp.
  - Stable Audio 3.0 Small: Stability AI Community License. Credit it (`audio/CREDITS.md`).

## 9. How the first session worked

This is worth repeating. One director and six agents, each owning its own files (`design/TEAM.md`):

| Agent | Made |
| --- | --- |
| capture-relate | The Relate footage |
| capture-app | The app footage |
| scenes-story | Open, title, app, montage, end |
| scenes-relate | The Relate section, `src/kit/graph.ts` |
| sound | The score and the mix |
| copy | Words and publishing texts |
| brand | Joined later: the robot across the repo |

The rules:

- Agents made no git writes; the director committed after each step and pushed.
- Heavy work went one job at a time under the shared lock.
- `scripts/render.mjs` runs Vite without hot reload or watching, so an edit mid-render no longer kills the render.

For the rest of the work (re-pin, fix, review, render), one session alone is enough. Bring in fresh reviewer
subagents for the frame review only.
