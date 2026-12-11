# Devpilot launch film

Devpilot's launch film and demo for the Relate by Neo4j Hackathon 2026: 1:56 at 1920x1080, motion graphics drawn in
code with [`@devpilot/cines`](../../packages/cines) over real captures of the app, to a score made on the film's
clock: an upbeat stomp-and-clap score in D major, every caption word landing on its beat. The heart of it is what Devpilot builds on RelateDB: project memory, the codebase graph, intelligent handover
and engineering experience, one local graph shared by Claude Code, Codex and their accounts.

```sh
pnpm --filter @devpilot/launch-film dev        # http://localhost:5192/ : watch and scrub (?t=44 opens at 44 s)
node apps/launch-film/scripts/render.mjs       # out/launch.mp4 with audio/out/mix.wav when it exists
node apps/launch-film/scripts/render.mjs --stills 3,44,92   # single frames for reviews
```

## How it is built

- `src/timeline.json` is the one clock: eleven sections on a 120 BPM grid. Scenes and score are written to it.
- `src/scenes/<section>.ts` draws a section: DOM built once, then styles keyed on t through a cines `Film`. Every
  frame is a pure function of t, so the page can be watched live or rendered frame by frame (`?film`).
- `src/clip.ts` plays the app's captures (stills and frame sequences in `public/footage/`, described by the
  manifests next to them) on the film's clock; a render waits until every picture of a frame is decoded.
- `src/copy.json` holds every word on screen; `design/FACTS.md` says where each claim comes from.
- `src/kit/kinetic.ts` and `src/kit/kinetic-stage.ts` are the film's kinetic grammar: words snap in past their
  size, the camera whips between framings and is kicked on every hit of the sync files, cuts land on the bar.
- `src/kit/beat.ts` puts every caption word on an eighth note of the grid (stomp typography); the open and the title
  read theirs from `design/beat-words.json`. A chapter's question is a `slam` (`src/kit/relate-caption.ts`): alone in
  the frame at 108 px over a scrim. Type sizes follow what reads on a phone (`design/DECISIONS.md`, "Legibility"). `scripts/dump-sync.mjs` writes them into the sync files as `word` hits.
- `audio/` makes the score (`audio/tools/score.py`, `music.style` 'stomp': stomps, claps, tambourine, guitar, piano,
  glockenspiel, every word a hit) and the sound design, and masters `audio/out/mix.wav`. A narration was made and
  removed (10 Dec); its tools (`audio/voice.json`, `audio/tools/voice.py`) stay, switched off.
- `design/DECISIONS.md` is the production's memory; `design/TEAM.md` how the team that built it worked.
- `HANDOVER.md` is where the work stands and how a new session picks it up, with every reference.

## Deliver

```sh
node apps/launch-film/scripts/render.mjs --crf 22 --out out/devpilot-launch.mp4   # the upload, about 225 MB
node apps/launch-film/publish/make-srt.mjs                                       # publish/captions.srt
bash apps/launch-film/publish/thumbnail/make.sh                                  # out/thumbnail-a/b/c-1280.png (Test & Compare)
```

`publish/` holds the rest of the package: `DEVPOST.md` (the submission text), `YOUTUBE.md` (title, description,
chapters) and `THUMBNAIL.md`. After any change to a scene's timing, run `scripts/dump-sync.mjs`, the mix
(`scripts/audio-mix.sh`) and `make-srt.mjs` again before the render.

Captures, renders and generated audio are not committed (`public/footage/*`, `out/`, `audio/gen/`, `audio/out/`):
the scripts in `scripts/capture/` and `audio/` make them again.
