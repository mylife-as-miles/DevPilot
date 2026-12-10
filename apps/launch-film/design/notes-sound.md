# Notes: sound

The film's score, its sound design and the master. Everything is made here from `audio/plan.json`; nothing is
sampled from the reference films (they were only measured).

## Rebuild

- `scripts/audio-mix.sh` writes `audio/out/mix.wav` and `audio/out/mix.json` in about 30 s. It reads
  `src/timeline.json` and the sync files fresh each run: run it again whenever they change. `--picture` adds
  `audio/out/mix.png` (waveform over a spectrogram), `--stems` the stems at their place in the mix, `--look` a
  per-section picture and table (`audio/out/look.png`, `look.json`), `--fx` rebuilds the effect palette,
  `--takes` makes and ranks missing Stable Audio takes, `--produce` the missing chunks of the produced layers (both
  heavy, under the shared lock).
- The tools (`audio/tools/`): `synth.py` (oscillators, filters, drums, voices, the room, the loudness meter and the
  true-peak limiter), `score.py` (the arrangement on the 120 BPM grid, section by section from the timeline),
  `fx.py` (the effect palette: earshot's coded sounds, Stable Audio takes and a few made here, each measured),
  `mix.py` (sync points to effects, the music bus, the master, the checks), `gen.py` (Stable Audio through
  audio.cpp, ranked by earshot into `audio/check.json`), `produce.py` (the produced layers), `look.py` (the
  per-section measures).
- Generated material is in `audio/gen/` (ignored): `sa/` the takes, `fx/` the palette, `score/` the stems,
  `produce/` the produced chunks.

## The score

**Since 10 Dec: the stomp score** (`music.style` 'stomp', `arrange_stomp` in `audio/tools/score.py`), after the author
asked for "a more upbeat sound like apple kinetic stomp typography" and removed the narration. D major, I V vi IV
(D A Bm G), the same 120 BPM grid and sections. The kit is made in `audio/tools/synth.py`: `stomp` (a chest thump
falling in pitch, the board's knock, a slap) sung by a gang of four to six (`gang`), `hand_clap` by a gang of five,
`tamb`, `snap`, `strum` (Karplus-Strong strings, low to high on a down stroke), `piano`, `glock`. Grooves per bar
(`stomp_bar`): anthem (stomp stomp clap, the open and the turn into Relate), bounce (the title, the app's first
half, memory, codebase), drive (the app's second half, handover), peak (failures, the graph), fast (the montage).
The five things are D F# A C# E on the glockenspiel. Every caption word lands on an eighth note (`src/kit/beat.ts`)
and the sync files carry it as a `word` point: on a stomp or clap of the groove it needs nothing more, elsewhere a
snap and a small clap mark it (`word_hits`). The stomps are the sidechain's kicks. earshot's genre and mood hints
for the first mix (code layers): the title and memory "upbeat corporate pop", "celebratory and joyful"; the montage
"energetic and driving".

What follows describes the score before it (`music.style` 'synth', `arrange`), kept in the code.

D minor with a Dorian colour, 120 BPM, a loop of Dm9, Bbmaj9, Fmaj9, C6/9, turned by Gm9 and A7sus4. One motif
ties it to the picture: the five "nodes", D F A C E (a Dm9 chord spelled upward). They are plucked one per dot as
the open's nodes appear (read from the `node` points of `design/sync-story.json`), the lead plays them at the graph
peak (84), and at the end they rise once more and the fifth lands with the last hit.

| Section | What the music does |
| --- | --- |
| open 0-14 | A low pulse on D, a room tone, the pad from 4 s, a pluck per node, a riser and a quarter-second stop |
| title 14-22 | The first drop on 14.0 (big kick, sub drop, crash, boom), half time under the mark and the name |
| app 22-40 | Four on the floor with offbeat bass and stabs, driving with an arp from 30, a turn to Gm9 at the end |
| relate 40-44 | The turn: no drums, Bbmaj9 and A7sus4, a reverse swell into 44 and a stop |
| memory, codebase, handover, failures 44-84 | A lift at each chapter (crash, kick, soft boom); four on the floor growing to driving; the bass rolls from handover; failures ends on a riser and a stop |
| graph 84-90 | The peak: the biggest drop, the fullest drums, the lead line of the nodes |
| montage 90-108 | The fastest part: sixteenths, rolling bass, chopped keys, glitch slices every second bar, a riser and a stop into 108 |
| end 108-116 | The end card's hit, Dm9 then Bbmaj9, the nodes rise and land on a D minor add9 hit at 113 (`music.end_button`), ringing into the fade (114.7-115.5); the last 0.5 s is digital silence |

Everything is written in code on the grid. The drums (kick, claps, hats, shaker, rim, crash), the sub, the bass and the
pulse stay as synthesized, on the grid to the sample, as the brief asks. The harmony is then played again by Stable
Audio 3.0 Small Music (local, through audio.cpp) with the code layers as init audio (`audio/tools/produce.py`,
`plan.json` `produce`): the pads, keys, arp, plucks and lead at noise 0.4, in 16 s chunks crossfaded over 1 s, each
matched to its input's loudness. The point is the sound: earshot's realness model reads every code stem as
code-synthesized (p_real 0.01 to 0.18; the drum sections as "a basic drum machine loop") and the first mix at 0.23.
The re-render keeps the score: chords per bar correlate 0.97 (median) with the code layers (the three bars under 0.85
are bars 0, 1 and 4, where the open is a pulse and little else), onsets 2.7 ms median and 5.3 ms at the 90th
percentile apart (the detector's step is 2.7 ms), 96% within 10 ms, no chunk needed shifting. A noise level of 0.55
sounded more produced to the model (0.75 against 0.61 at 0.35 on the app section) but lost the chords (0.46 to 0.9 per
bar), so 0.4.

The same was tried for the claps, hats and percussion (`produce_beat`, noise 0.3) and is made but switched off: the
code hits stay put (97% within 10 ms, median 2.7 ms) but Stable Audio adds about 200 ghost hits of its own (546
onsets against 342), a quarter of them off the 16th grid, and the whole mix's realness rose only from 0.34 to 0.38
(both under the model's 0.40). `"enabled": true` in `produce_beat` plays it.

The chunks are named by the hash of their input, so a change of the score, the sync points the score follows (nodes,
the end button) or the timeline asks for new ones: until they are made (`scripts/audio-mix.sh --produce`, about 35 s a
chunk, 8 chunks a group, under the shared lock) the mix plays the code layers and `mix.json` and the console say so.

Stable Audio 3.0 Small SFX made the textures: the boom under hits, the risers into drops, the reverse swells, the
montage's glitch slices, the open's room tone, a shimmer. Each take was ranked by earshot against its description
(`audio/check.json`, all "strong").

## Sound design

- Sync points come from `design/sync-story.json` and `design/sync-relate.json`: a list of `{t, kind, about}`
  (also accepted: an object with `events`). Kinds: drop, impact, build, whoosh, hairline, node, caption, tick, cut.
  Optional fields a scene may add: `x` (pixels, 0-1920: the effect is panned with it), `gain` (dB, added),
  `sound` (a palette name from `plan.json` `fx.palette`, to force one sound).
- Each kind has a small palette that alternates (`fx.kinds.<kind>.sounds`): drop a sub drop; impact a gated impact
  (the Stable Audio boom is kept for the score's own hits); build earshot's granular shimmer or the Stable Audio shimmer; whoosh a fast whoosh or a soft swish;
  hairline a thin rising air stroke or a bright swish; node a pitched blip (D, F, G, A, C in the sixth octave);
  caption a tiny dither burst or a soft tick; tick a soft click or a domino tick; cut a flick.
- A burst of `build` points closer than 0.15 s (the mark's 14 cells) is a run: its first point plays the build
  sound, the later ones each a short glassy cell, no closer than 0.12 s, climbing A C D E F A (`fx.kinds.build.cells`).
- Thinning, in order: unknown kinds, points outside the film or in the closing fade, `node` in the open (the score
  plays them), drops and impacts within 0.15 s of the score's own hits, cuts on a kick, each kind's own minimum gap,
  then no two effects within 0.12 s (the higher `priority` stays). `audio/out/mix.json` lists every point placed
  or dropped, with why.
- Level: each effect is set against the music in its own octave band (the median of the music's 50 ms levels in
  that band over the second before it, plus the kind's `bed_db`), never above the kind's `cap_dbfs` (pre-master; the
  master takes about 5.5 dB off). Where the music has next to nothing in that band the kind's `quiet_lufs` holds.
  They sit under the music: measured on the test sync, 14 to 27 dB under it full-band, around its level in their
  own band.
- The effects are silent in the score's stops (from 0.05 s into a stop to its end), like the music.

## The master

48 kHz stereo, 24-bit, exactly the timeline's length (116.000 s): the music bus (stem gains, the kick's sidechain on
bass and pads, one room, a chorus on keys, lead and plucks, a ping-pong on the arp, a level ride per section from
`music.section_db`) plus the effects, a 3 ms fade in, the fade out, a high-pass at 22 Hz, a soft high-shelf tilt,
gain to -14 LUFS and a true-peak limiter at -1.6 dBTP (4x oversampled, look-ahead), checked again with ffmpeg's
ebur128.

## Measured

The last run (9 Dec, `design/sync-story.json` with 151 points and `design/sync-relate.json` with 91; 144 effects
placed, 98 dropped, each with its reason in `audio/out/mix.json`):

- `audio/out/mix.wav`: 48 kHz stereo, 24-bit, 5,568,000 samples (116.000 s). -14.0 LUFS integrated, true peak
  -1.6 dBTP, loudness range 4.3 LU (this meter and ffmpeg's ebur128 agree); the last 0.5 s digital silence, the first
  sample 0. After AAC at 320 kbit/s: -14.1 LUFS, true peak -1.5 dBFS.
- Sections, short-term loudness (`audio/out/look.json`): open -17.2, title -14.4, app -14.5, relate -16.6, memory
  -15.1, codebase -14.2, handover -13.6, failures -12.8, graph -11.4 (the peak), montage -13.2, end -15.3 LUFS. The
  stops at 13.75, 43.75, 83.75 and 107.75 are silent, effects included.
- Bands (share of the whole): sub -4.0, low -3.4, low-mid -10.1, mid -14.8, presence -22.0, air -21.2 dB; stereo
  width (side against mid) -11.2 dB, L/R correlation 0.86.
- Effects against the music (pre-master, per section): 14.5 to 25.1 LU under it (open 18.0, title 18.0, app 21.2,
  relate 17.0, chapters 15.5, graph 22.9, montage 25.1, end 14.5).
- earshot critique against its 7 bundled launch films, with the film's picture (the director's render of 9 Dec):
  22 of 23 scored metrics in range. The one out: realness, p_real 0.34 against a 0.40 threshold, "likely
  code-synthesized"; 6 of 29 windows at or under 0.17 (0-4, 20-24, 28-32, 36-40, 56-60, 68-72 s): the sections where
  the code kick, bass and drums lead. The open's middle (4-12 s) and the end (108-116 s) read produced (0.63 to 0.88).
  The first mix was 0.23; the produced harmony brought it to 0.34. Visual events with an onset within 100 ms 50%
  (refs median 81%, range from 45%); one visual event with no sound, at 43.67, in the stop before 44 (meant).
- earshot realness per code stem before the produced layers: 0.01 (clap) to 0.18 (kick).
- The delivered file (`out/devpilot-launch.mp4`, 10 Dec), earshot run on it after delivery:
  - `measure`: 116.011 s, -14.1 LUFS, true peak -1.5 dBTP, LRA 4.3 LU, no clipped samples; `mix.wav` -14.0 LUFS,
    -1.6 dBTP, none. The limiter's deepest gain reduction 2.32 dB (`mix.json` `master_passes`).
  - Stems (`audio/out/stems`, float, pre-master): `harm` peaks at +2.6 dBFS (331 samples at or over full scale) and
    `clap` at +1.3 (23). earshot counts these as clipped, but the stems are 32-bit float before the master's -5.3 dB
    gain and no stem has a flat top (no two equal neighbouring samples above 0.5 in `harm` or `clap`), so nothing
    was cut. The other eight peak at -1.6 dBFS or lower.
  - `critique`: 22 of 23 in range, the same one out (realness p_real 0.41, the same four code-synthesized windows:
    20-24, 28-32, 36-40, 68-72 s); onsets on visual events within 100 ms 62%; the one cut with no sound still
    43.67, in the stop.
  - `timeline` and `sheet`: nothing new; the stops at 13.75, 43.75, 83.75 and 107.75 show as the four dark lines.


## Left open

- The send's impact at 26.25 is the story scene's guess until the `app-send` capture exists.
- Decisions for the director, each one line in `audio/plan.json`: the end button at 113 (`music.end_button`; `null`
  is the older soft resolve); the produced claps and hats (`produce_beat.enabled`, off: see The score); how busy the
  relate chapters are (the relate scene asks for 13 impacts and 11 whooshes in 48 s; `fx.kinds.impact.min_gap`,
  `whoosh.min_gap`).
- Realness stays low (0.34 at first, under the 0.40 line for "code-synthesized"; 0.41 on the delivered file, just
  inside earshot's "uncertain" band of 0.40 to 0.77) because the drums, sub and bass are code by the brief.
  The next step, if wanted: the kick and bass played again the same way (a third `produce` group), which costs the
  exact grid the brief asks for.
- Nobody has listened. `audio/LISTEN.md` lists what to listen for and the knob for each.

## Handover (9 Dec)

Done: the score, the effect palettes and rules, the mixer and master, the produced harmony, the checks above,
`audio/LISTEN.md`, `audio/CREDITS.md`, `scripts/audio-mix.sh`. The last `audio/out/mix.wav` matches the sync files of
9 Dec (151 story points, 91 relate points) and `plan.json` as committed. No job of the sound agent is running.

Left: listening (by a person), the decisions above, and a new mix whenever the timeline or a sync file changes (the
produced chunks too when the score's notes move: `scripts/audio-mix.sh --produce` says how many are missing).

### From a fresh container

Nothing below is in the repository; the install recipes are the cines-engine skill's
(`references/sound.md`, the table "Tools", at /home/user/cines-engine/.claude/skills/cines-engine/references/sound.md).

1. earshot, MIT, at `~/leonxlnx/earshot` with its venv (Python 3.13; numpy 2.5, scipy 1.18, numba 0.68, soundfile 0.14,
   librosa 1.0 were used): `git clone https://github.com/Leonxlnx/earshot ~/leonxlnx/earshot`, `python3 -m venv .venv`,
   `.venv/bin/pip install torch --index-url https://download.pytorch.org/whl/cpu`, `.venv/bin/pip install -e ".[mcp]"`,
   `.venv/bin/earshot doctor --load` (fetches its listening models). Used here at commit 7a7f7c5. Every tool runs on
   this venv's Python; another one with numpy, scipy, numba, soundfile and librosa works for the mix alone (`AUDIO_PY`),
   but `fx.py` needs earshot's bank and the checks its models.
2. audio.cpp at `~/0xshug0/audio.cpp`: `git clone https://github.com/0xShug0/audio.cpp`, then
   `scripts/build_linux.sh --backend cpu --target audiocpp_cli`, giving `build/linux-cpu-release/bin/audiocpp_cli`
   (used here at commit a948495; `AUDIOCPP_CLI` points elsewhere).
3. The weights, q8_0 GGUF, about 1.7 GB each, at exactly
   `~/.soundbox/gguf/Stable-Audio-3-Small-Music-GGUF/stable-audio-3-small-music-q8_0.gguf` and
   `~/.soundbox/gguf/Stable-Audio-3-Small-SFX-GGUF/stable-audio-3-small-sfx-q8_0.gguf` (`SOUNDBOX_DATA_DIR` moves
   `~/.soundbox`). In this container they were already there; Soundbox fetches them
   (`node server/dist/cli.js pull audiocpp-stable-audio-3-sfx`, and `...-small-music`; it may put them under
   `models/audiocpp/` instead of `gguf/`: link or move them to the paths above). Stability AI Community License.
4. ffmpeg (6.1 here) on PATH.
5. From `apps/launch-film`, in this order (each heavy step takes the shared lock itself; set `HEAVY_LOCK` to any
   lock file in a new container):
   - `scripts/audio-mix.sh --takes`: the Stable Audio takes (`plan.json` `takes`, 17 seeds, about 20 s each), then
     earshot ranks them into `audio/check.json`. `audio/check.json` is committed and names the take used for each
     (boom 511, riser 523, swell 1531, shimmer 542, glitch 553, air 561): to keep those picks, run
     `flock <lock> $PY audio/tools/gen.py make` alone and skip the check, or set `pick` per take in `plan.json`.
   - `scripts/audio-mix.sh --fx`: the effect palette (`audio/gen/fx`, needs the takes and earshot's bank).
   - `scripts/audio-mix.sh --produce`: the produced chunks (8 for the harmony, about 5 minutes; then 8 for the beat,
     which are off and can be skipped with `audio/tools/produce.py make --group produce` alone).
   - `scripts/audio-mix.sh --look --picture`: the mix, its stems, `look.png` and `mix.png` (about 40 s).

What is deterministic: everything written in code (`synth.py`, `score.py`, `fx.py`'s own sounds, earshot's coded
sounds, `mix.py`, the master) gives the same samples from the same `plan.json`, timeline and sync files. The Stable
Audio takes and chunks are seeded (`takes.*.seeds`, `produce.seed` 701, `produce_beat.seed` 702, 8 steps, guidance
1.0) and their inputs hashed, so the same build, weights and thread count should give the same audio, but that was
not checked across machines or thread counts (CPU float sums can differ). A chunk is named by the hash of its input
and settings, so a fresh run makes exactly the chunks the current score asks for. The earshot ranking (`check`) and
the realness figures come from its listening models and may move with its version. To carry the exact sound over
instead of making it again, copy `audio/gen/sa` (29 MB) and `audio/gen/produce` (91 MB); `fx/` and `score/` are
rebuilt from them.
