"""The website's sounds, made, checked and finished from audio/plan.json.

    PY=~/leonxlnx/earshot/.venv/bin/python         # earshot's own Python: numpy, soxr and the listening models
    $PY audio/tools/sound.py make   [--only bed,send] [--force]   -> audio/gen/<id>_s<seed>.wav, audio/gen/<id>.wav
    $PY audio/tools/sound.py check  [--only bed,send]             -> audio/check.json (earshot ranks the takes, then
                                                                     matches the best against what it should be)
    $PY audio/tools/sound.py finish [--only bed]                  -> public/sound/<id>.mp3 and public/sound/sounds.json

Sources (the plan names one per sound):
  stable_audio_music, stable_audio_sfx   Stable Audio 3.0 Small (Stability AI Community License), run locally on the
                                         CPU through audio.cpp; one take per seed, 8 steps, guidance 1.0.
  earshot                                a design from earshot's coded bank (`earshot sfx list`), rendered at 48 kHz.

Finishing, as the cines-engine studios finish a take: 48 kHz (soxr), the onset trimmed to the first 1 ms frame within
40 dB of the peak less 3 ms with a 2 ms de-click, peak at the plan's effects_peak_dbfs, a 0.15 s raised-cosine fade-out, the tail cut where it
stays 60 dB under the peak. The bed is made a seamless loop instead: its first and last seconds dropped, the last
`crossfade` seconds laid over the first with an equal-power fade, levelled to the plan's loudness, and written with
half a second of the loop on either side so a decoder's padding never lands on the loop point (the player loops
between `loop[0]` and `loop[1]`).

Environment: AUDIOCPP_CLI (audio.cpp's audiocpp_cli), SOUNDBOX_DATA_DIR (holds gguf/<model>/<file>.gguf, default
~/.soundbox), EARSHOT (the earshot command). Needs ffmpeg.
"""
import argparse, json, os, re, subprocess, sys, time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
AUDIO = os.path.dirname(HERE)
ROOT = os.path.dirname(AUDIO)
PLAN = os.path.join(AUDIO, 'plan.json')
GEN = os.path.join(AUDIO, 'gen')
CHECK = os.path.join(AUDIO, 'check.json')
OUT = os.path.join(ROOT, 'public', 'sound')

CLI = os.environ.get('AUDIOCPP_CLI', os.path.expanduser('~/0xshug0/audio.cpp/build/linux-cpu-release/bin/audiocpp_cli'))
DATA = os.environ.get('SOUNDBOX_DATA_DIR', os.path.expanduser('~/.soundbox'))
EARSHOT = os.environ.get('EARSHOT', os.path.expanduser('~/leonxlnx/earshot/.venv/bin/earshot'))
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


def chosen(plan, only):
    ids = list(plan['sounds'])
    return [i for i in ids if not only or i in only]


def take_path(sid, seed=None):
    return os.path.join(GEN, f'{sid}_s{seed}.wav' if seed is not None else f'{sid}.wav')


def decode(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-af', f'aresample={SR}:resampler=soxr:precision=28',
                          '-f', 'f32le', '-ac', '2', '-'], check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).copy()


def db(v):
    return float(20 * np.log10(max(float(v), 1e-12)))


# ── make ──

def make(plan, only, force):
    os.makedirs(GEN, exist_ok=True)
    for sid in chosen(plan, only):
        s = plan['sounds'][sid]
        if s['source'] == 'earshot':
            out = take_path(sid)
            if os.path.exists(out) and not force:
                continue
            cmd = [EARSHOT, 'sfx', 'render', s['design'], '-o', out, '--sr', str(SR)]
            if s.get('pitch'):
                cmd += ['--pitch', s['pitch']]
            subprocess.run(cmd, check=True, capture_output=True)
            print(f'{sid}: earshot {s["design"]} {s.get("pitch", "")}'.rstrip())
            continue
        for seed in s['seeds']:
            out = take_path(sid, seed)
            if os.path.exists(out) and not force:
                continue
            t0 = time.time()
            cmd = [CLI, '--task', 'gen', '--family', 'stable_audio', '--model', MODELS[s['source']], '--backend', 'cpu',
                   '--threads', '3', '--text', s['prompt'], '--duration-seconds', str(s['dur']), '--seed', str(seed),
                   '--num-inference-steps', '8', '--guidance-scale', '1.0', '--out', out, '--out-format', 'float32']
            r = subprocess.run(cmd, capture_output=True, text=True)
            if r.returncode or not os.path.exists(out):
                print(f'{sid} seed {seed}: failed\n{r.stdout[-800:]}\n{r.stderr[-800:]}', file=sys.stderr)
                continue
            x = decode(out)
            print(f'{sid} seed {seed}: {len(x) / SR:.1f} s, peak {db(np.abs(x).max()):.1f} dBFS, {time.time() - t0:.0f} s')


# ── check ──

def check(plan, only):
    from earshot import api
    res = json.load(open(CHECK)) if os.path.exists(CHECK) else {}
    for sid in chosen(plan, only):
        s = plan['sounds'][sid]
        if s['source'] == 'earshot':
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
                    'match': {k: m.get(k) for k in ('verdict', 'z', 'score', 'rank', 'beats') if k in m}}
        print(f'{sid}: best seed {best} ({m.get("verdict")}); ranked {[o["seed"] for o in order]}')
        json.dump(res, open(CHECK, 'w'), indent=1)
    return res


# ── finish ──

def onset(x):
    mono = np.abs(x).max(axis=1)
    peak = mono.max()
    frame = SR // 1000
    n = len(mono) // frame
    loud = mono[: n * frame].reshape(n, frame).max(axis=1) >= peak * 10 ** (-40 / 20)
    for i in range(n):
        if loud[i:i + 10].sum() >= 3:
            return max(0, i * frame - int(0.003 * SR))
    return 0


def finish_effect(x, peak_db=-3):
    x = x[onset(x):]
    k = int(0.002 * SR)
    x[:k] *= np.linspace(0, 1, k)[:, None]
    peak = np.abs(x).max()
    x *= 10 ** (peak_db / 20) / max(peak, 1e-9)
    # the tail ends where it stays 60 dB under the peak
    mono = np.abs(x).max(axis=1)
    above = np.nonzero(mono > 10 ** (-60 / 20))[0]
    end = min(len(x), (above[-1] if len(above) else len(x)) + int(0.05 * SR))
    x = x[:end]
    f = min(len(x), int(0.15 * SR))
    x[-f:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, f)))[:, None]
    return x


def lufs(x):
    p = subprocess.run(['ffmpeg', '-v', 'info', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-af',
                        'ebur128=peak=true', '-f', 'null', '-'], input=x.astype(np.float32).tobytes(),
                       capture_output=True)
    m = re.findall(r'I:\s+(-?[\d.]+) LUFS', p.stderr.decode())
    return float(m[-1]) if m else -70.0


def finish_loop(x, crossfade, target):
    x = x[int(1.0 * SR): len(x) - int(0.5 * SR)]
    c = int(crossfade * SR)
    a = np.linspace(0, np.pi / 2, c)[:, None]
    tail = x[-c:] * np.cos(a) + x[:c] * np.sin(a)
    loop = np.concatenate([x[c:-c], tail])
    gain = 10 ** ((target - lufs(np.concatenate([loop, loop]))) / 20)
    loop *= gain
    pad = int(0.5 * SR)
    return np.concatenate([loop[-pad:], loop, loop[:pad]]), pad / SR, (pad + len(loop)) / SR, gain


def encode(x, out, kbps):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-c:a',
                    'libmp3lame', '-b:a', f'{kbps}k', out], input=x.astype(np.float32).tobytes(), check=True)


def finish(plan, only):
    os.makedirs(OUT, exist_ok=True)
    checks = json.load(open(CHECK)) if os.path.exists(CHECK) else {}
    index_path = os.path.join(OUT, 'sounds.json')
    index = json.load(open(index_path)) if os.path.exists(index_path) else {'sounds': {}}
    for sid in chosen(plan, only):
        s = plan['sounds'][sid]
        if s['source'] == 'earshot':
            src, made = take_path(sid), {'source': f'earshot {s["design"]}' + (f' at {s["pitch"]}' if s.get('pitch') else '')}
        else:
            seed = s.get('pick') or checks.get(sid, {}).get('best') or s['seeds'][0]
            src, made = take_path(sid, seed), {'source': MODEL_NAMES[s['source']], 'prompt': s['prompt'], 'seed': seed}
        if not os.path.exists(src):
            print(f'{sid}: no take yet ({src})', file=sys.stderr)
            continue
        x = decode(src)
        entry = {'url': f'sound/{sid}.mp3', **made}
        if s.get('loop'):
            x, a, b, gain = finish_loop(x, s['loop']['crossfade'], plan['loudness']['bed_lufs'])
            entry.update(loop=[round(a, 5), round(b, 5)], lufs=plan['loudness']['bed_lufs'])
            encode(x, os.path.join(OUT, f'{sid}.mp3'), 128)
        else:
            x = finish_effect(x, plan['loudness'].get('effects_peak_dbfs', -3))
            encode(x, os.path.join(OUT, f'{sid}.mp3'), 96)
        entry['dur'] = round(len(x) / SR, 3)
        index['sounds'][sid] = entry
        print(f'{sid}: {entry["dur"]:.2f} s -> public/sound/{sid}.mp3')
    index['ui'] = plan.get('ui', {})
    index['intro'] = {k: v for k, v in plan['intro'].items() if k != 'about'}
    index['about'] = 'Made by audio/tools/sound.py from audio/plan.json; credits in audio/CREDITS.md.'
    json.dump(index, open(index_path, 'w'), indent=1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('step', choices=['make', 'check', 'finish'])
    ap.add_argument('--only', default='')
    ap.add_argument('--force', action='store_true')
    a = ap.parse_args()
    only = [s for s in a.only.split(',') if s]
    plan = load_plan()
    if a.step == 'make':
        make(plan, only, a.force)
    elif a.step == 'check':
        check(plan, only)
    else:
        finish(plan, only)


if __name__ == '__main__':
    main()
