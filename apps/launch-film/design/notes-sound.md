# Notes: sound

The film's score, its sound design and the master. Everything is made here from `audio/plan.json`; nothing is
sampled from the reference films (they were only measured).

## Rebuild

- `scripts/audio-mix.sh` writes `audio/out/mix.wav` and `audio/out/mix.json` in about 30 s. It reads
  `src/timeline.json` and the sync files fresh each run: run it again whenever they change. `--picture` adds
  `audio/out/mix.png` (waveform over a spectrogram), `--stems` the stems at their place in the mix, `--look` a
  per-section picture and table (`audio/out/look.png`, `look.json`), `--fx` rebuilds the effect palette,
  `--takes` makes and ranks missing Stable Audio takes (heavy, under the shared lock).
- The tools (`audio/tools/`): `synth.py` (oscillators, filters, drums, voices, the room, the loudness meter and the
  true-peak limiter), `score.py` (the arrangement on the 120 BPM grid, section by section from the timeline),
  `fx.py` (the effect palette: earshot's coded sounds, Stable Audio takes and a few made here, each measured),
  `mix.py` (sync points to effects, the music bus, the master, the checks), `gen.py` (Stable Audio through
  audio.cpp, ranked by earshot into `audio/check.json`), `look.py` (the per-section measures).
- Generated material is in `audio/gen/` (ignored): `sa/` the takes, `fx/` the palette, `score/` the stems.

## The score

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

Everything is written in code on the grid. The kick, sub, bass and pulse stay as synthesized, on the grid to the
sample. The rest is then played again by Stable Audio 3.0 Small Music (local, through audio.cpp) with the code layers
as init audio (`audio/tools/produce.py`): the pads, keys, arp, plucks and lead at noise 0.4 (`plan.json` `produce`),
the claps, hats, shaker, rim and crash at 0.3 (`produce_beat`), in 16 s chunks crossfaded over 1 s, each matched to
its input's loudness. The point is the sound: earshot's realness model reads every code stem as code-synthesized
(p_real 0.01 to 0.18; the drum sections as "a basic drum machine loop") and the first mix at 0.23. The re-render keeps
the score: chords per bar correlate 0.97 (median) with the code layers, onsets 2.7 ms median and 5.3 ms at the 90th
percentile apart (the detector's step is 2.7 ms), no chunk needed shifting. A noise level of 0.55 sounded more
produced to the model (0.75 against 0.61 at 0.35 on the app section) but lost the chords (0.46 to 0.9 per bar), so
0.4. The chunks are named by the hash of their input, so a change of the score or the timeline asks for new ones:
until they are made (`flock <lock> $PY audio/tools/produce.py make [--group produce_beat]`, about 35 s a chunk,
8 chunks a group) the mix plays the code layers and `mix.json` and the console say so.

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

(filled in below by the last run)

## Left open

- The send's impact at 26.25 is the story scene's guess until the `app-send` capture exists.
