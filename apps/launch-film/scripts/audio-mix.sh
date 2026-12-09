#!/usr/bin/env bash
# Rebuild the film's sound: audio/out/mix.wav (48 kHz stereo, exactly the timeline's length, -14 LUFS, -1 dBTP or
# lower, the last 0.5 s silent), with audio/out/mix.json (what was measured, every effect placed or dropped and why).
# It reads design/sync-story.json and design/sync-relate.json fresh each run, so run it again whenever they change.
#
#   scripts/audio-mix.sh                 the mix (about 30 s)
#   scripts/audio-mix.sh --picture       also audio/out/mix.png (waveform over a spectrogram, ffmpeg)
#   scripts/audio-mix.sh --stems         also audio/out/stems/<stem>.wav, each at its place in the mix (pre-master)
#   scripts/audio-mix.sh --look          also audio/out/look.png and look.json (loudness and bands per section)
#   scripts/audio-mix.sh --fx            rebuild the effect palette first (audio/gen/fx), then the mix
#   scripts/audio-mix.sh --takes         make the Stable Audio takes that are missing, rank them, then the mix
#                                        (heavy: run under the shared lock, minutes)
#
# Needs the earshot venv's Python (numpy, scipy, numba, soundfile, earshot) and ffmpeg. Nothing is installed.
set -euo pipefail
cd "$(dirname "$0")/.."
PY="${AUDIO_PY:-/root/leonxlnx/earshot/.venv/bin/python}"
LOCK="${HEAVY_LOCK:-/tmp/claude-0/s/651551482268/scratchpad/heavy.lock}"
args=()
look=0
for a in "$@"; do
  case "$a" in
    --fx) "$PY" audio/tools/fx.py ;;
    --takes) flock "$LOCK" "$PY" audio/tools/gen.py make && flock "$LOCK" "$PY" audio/tools/gen.py check ;;
    --look) look=1; args+=(--stems) ;;
    *) args+=("$a") ;;
  esac
done
"$PY" audio/tools/mix.py "${args[@]}"
if [ "$look" = 1 ]; then "$PY" audio/tools/look.py; fi
