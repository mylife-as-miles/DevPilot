"""Stable Audio takes for the launch film's score and effects, made and ranked from audio/plan.json (`takes`).

    PY=/root/leonxlnx/earshot/.venv/bin/python
    LOCK="flock /tmp/claude-0/s/651551482268/scratchpad/heavy.lock"
    $LOCK $PY audio/tools/gen.py make  [--only boom,riser] [--force]   -> audio/gen/sa/<id>_s<seed>.wav
    $LOCK $PY audio/tools/gen.py check [--only boom,riser]             -> audio/check.json (earshot ranks the takes
                                                                           and matches the best against its alternatives)

Adapted from the website's apps/landing/audio/tools/sound.py: the same audio.cpp command (Stable Audio 3.0 Small, 8
steps, guidance 1.0, one take per seed), the same tool paths and environment variables (AUDIOCPP_CLI,
SOUNDBOX_DATA_DIR). Takes are raw: mix.py finishes and places them on the film's clock. Both steps are heavy (the
model, the listening models): run them under the shared lock, a few takes at a time.
"""
import argparse, json, os, re, subprocess, sys, time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
AUDIO = os.path.dirname(HERE)
PLAN = os.path.join(AUDIO, 'plan.json')
GEN = os.path.join(AUDIO, 'gen', 'sa')
CHECK = os.path.join(AUDIO, 'check.json')

CLI = os.environ.get('AUDIOCPP_CLI', os.path.expanduser('~/0xshug0/audio.cpp/build/linux-cpu-release/bin/audiocpp_cli'))
DATA = os.environ.get('SOUNDBOX_DATA_DIR', os.path.expanduser('~/.soundbox'))
MODELS = {
    'stable_audio_music': os.path.join(DATA, 'gguf/Stable-Audio-3-Small-Music-GGUF/stable-audio-3-small-music-q8_0.gguf'),
    'stable_audio_sfx': os.path.join(DATA, 'gguf/Stable-Audio-3-Small-SFX-GGUF/stable-audio-3-small-sfx-q8_0.gguf'),
}
MODEL_NAMES = {
    'stable_audio_music': 'Stable Audio 3.0 Small Music (q8_0 GGUF, audio.cpp on CPU)',
    'stable_audio_sfx': 'Stable Audio 3.0 Small SFX (q8_0 GGUF, audio.cpp on CPU)',
}
SR = 48000


def load_plan():
    return json.load(open(PLAN))


def take_path(sid, seed):
    return os.path.join(GEN, f'{sid}_s{seed}.wav')


def decode(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-af', f'aresample={SR}:resampler=soxr:precision=28',
                          '-f', 'f32le', '-ac', '2', '-'], check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).copy()


def db(v):
    return float(20 * np.log10(max(float(v), 1e-12)))


def make(plan, only, force, threads):
    os.makedirs(GEN, exist_ok=True)
    for sid, s in plan['takes'].items():
        if only and sid not in only:
            continue
        for seed in s['seeds']:
            out = take_path(sid, seed)
            if os.path.exists(out) and not force:
                continue
            t0 = time.time()
            cmd = [CLI, '--task', 'gen', '--family', 'stable_audio', '--model', MODELS[s['source']], '--backend', 'cpu',
                   '--threads', str(threads), '--text', s['prompt'], '--duration-seconds', str(s['dur']),
                   '--seed', str(seed), '--num-inference-steps', '8', '--guidance-scale', '1.0', '--out', out,
                   '--out-format', 'float32']
            r = subprocess.run(cmd, capture_output=True, text=True)
            if r.returncode or not os.path.exists(out):
                print(f'{sid} seed {seed}: failed\n{r.stdout[-800:]}\n{r.stderr[-800:]}', file=sys.stderr)
                continue
            x = decode(out)
            print(f'{sid} seed {seed}: {len(x) / SR:.1f} s, peak {db(np.abs(x).max()):.1f} dBFS, '
                  f'{time.time() - t0:.0f} s', flush=True)


def check(plan, only):
    from earshot import api
    res = json.load(open(CHECK)) if os.path.exists(CHECK) else {}
    for sid, s in plan['takes'].items():
        if only and sid not in only:
            continue
        paths = [take_path(sid, seed) for seed in s['seeds'] if os.path.exists(take_path(sid, seed))]
        if not paths:
            continue
        ranked = api.rank(paths, s['describe'])
        rows = ranked.get('results', ranked) if isinstance(ranked, dict) else ranked
        order = []
        for row in rows:
            p = row.get('path') or row.get('file')
            seed = int(re.search(r'_s(\d+)\.wav$', p).group(1))
            order.append({'seed': seed, 'z': row.get('z'), 'verdict': row.get('verdict'),
                          'sounds_most_like': row.get('sounds_most_like')})
        best = order[0]['seed']
        m = api.match(take_path(sid, best), s['describe'], alts=s.get('alts'))
        res[sid] = {'describe': s['describe'], 'ranked': order, 'best': best,
                    'match': {k: m.get(k) for k in ('verdict', 'z', 'score', 'rank', 'beats', 'p_vs_alts') if k in m}}
        print(f'{sid}: best seed {best} ({m.get("verdict")}, z {m.get("z")}); ranked '
              f'{[(o["seed"], o["z"], o["sounds_most_like"]) for o in order]}', flush=True)
        json.dump(res, open(CHECK, 'w'), indent=1)
    return res


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('step', choices=['make', 'check'])
    ap.add_argument('--only', default='')
    ap.add_argument('--force', action='store_true')
    ap.add_argument('--threads', type=int, default=3)
    a = ap.parse_args()
    only = [s for s in a.only.split(',') if s]
    plan = load_plan()
    if a.step == 'make':
        make(plan, only, a.force, a.threads)
    else:
        check(plan, only)


if __name__ == '__main__':
    main()
