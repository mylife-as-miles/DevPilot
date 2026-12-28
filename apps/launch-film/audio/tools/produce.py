"""The score's harmony played again by Stable Audio: the pads and keys written in code go through Stable Audio 3.0
Small Music as init audio, a bar-aligned chunk at a time, so the chords, voicings and timing stay the score's while
the sound becomes produced rather than oscillator-made. mix.py uses the result in place of the code layers whenever
every chunk of the current score has been made; otherwise it uses the code layers and says so.

    PY=/root/leonxlnx/earshot/.venv/bin/python
    flock <heavy.lock> $PY audio/tools/produce.py make [--threads 3]   # the chunks that are missing (minutes)
    $PY audio/tools/produce.py status                                 # what is there for the current score

plan.json `produce` (the harmony) and `produce_beat` (clap, hats and percussion; --group produce_beat): layers (stems taken), prompt, noise (init_noise_level: 0 keeps the input, 1 ignores it), seed,
steps, chunk (s, a whole number of bars), overlap (s), mix (share of the produced layer; the rest stays the code
layer). A chunk is named by the hash of its input and those settings, in audio/gen/produce/, so a change of the score,
the timeline or the settings asks for new chunks and old ones are simply not used.
"""
import argparse, hashlib, json, os, subprocess, sys, tempfile, time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import synth as S  # noqa: E402
from gen import CLI, MODELS  # noqa: E402

AUDIO = os.path.dirname(HERE)
GEN = os.path.join(AUDIO, 'gen', 'produce')
SR = S.SR
SA_SR = 44100
MAX_LAG = 0.04


def _resample(x, sr_from, sr_to):
    from scipy.signal import resample_poly
    from math import gcd
    g = gcd(sr_from, sr_to)
    return resample_poly(x, sr_to // g, sr_from // g, axis=0)


def chunks(N, spec):
    """bar-aligned spans [a, b) in seconds covering the film, each rendered with `overlap` s on both sides"""
    dur = N / SR
    step = float(spec['chunk'])
    out, t = [], 0.0
    while t < dur - 1e-6:
        out.append((t, min(dur, t + step)))
        t += step
    return out


def chunk_input(x, a, b, ov):
    """the input of one chunk at 44.1 kHz, peak-normalised (the gain comes back after), with its own gain"""
    i, j = S.n(max(0.0, a - ov)), min(len(x), S.n(b + ov))
    seg = x[i:j]
    pk = float(np.abs(seg).max()) if len(seg) else 0.0
    if pk < S.db(-60):
        return None, 0.0, i
    seg = seg / pk * 0.7
    return _resample(seg, SR, SA_SR).astype(np.float32), pk / 0.7, i


def key_of(seg, spec):
    h = hashlib.sha1()
    h.update(np.round(seg * 32767).astype(np.int16).tobytes())
    h.update(json.dumps({k: spec[k] for k in ('prompt', 'noise', 'seed', 'steps')}, sort_keys=True).encode())
    h.update(MODELS['stable_audio_music'].encode())
    return h.hexdigest()[:16]


def plan_chunks(x, spec):
    rows = []
    for a, b in chunks(len(x), spec):
        seg, gain, i0 = chunk_input(x, a, b, float(spec['overlap']))
        rows.append({'a': a, 'b': b, 'i0': i0, 'gain': gain, 'seg': seg,
                     'key': None if seg is None else key_of(seg, spec)})
    return rows


def path_of(key):
    return os.path.join(GEN, f'{key}.wav')


def make_chunk(row, spec, threads=3):
    import soundfile as sf
    os.makedirs(GEN, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=GEN) as td:
        src = os.path.join(td, 'in.wav')
        sf.write(src, row['seg'], SA_SR, subtype='PCM_16')
        out = os.path.join(td, 'out.wav')
        dur = len(row['seg']) / SA_SR
        cmd = [CLI, '--task', 'gen', '--family', 'stable_audio', '--model', MODELS['stable_audio_music'],
               '--backend', 'cpu', '--threads', str(threads), '--audio', src, '--text', spec['prompt'],
               '--duration-seconds', f'{dur:.3f}', '--seed', str(spec['seed']),
               '--num-inference-steps', str(spec['steps']), '--guidance-scale', '1.0',
               '--request-option', 'audio_input_kind=init_audio',
               '--request-option', f"init_noise_level={spec['noise']}", '--out', out, '--out-format', 'float32']
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode or not os.path.exists(out):
            raise RuntimeError(f'audio.cpp failed: {r.stderr[-400:]}')
        os.replace(out, path_of(row['key']))


def _lag(ref, y):
    """the shift (samples) that best lines y up with ref, within MAX_LAG"""
    L = S.n(MAX_LAG)
    a, b = ref.mean(1), y.mean(1)
    n = min(len(a), len(b))
    a, b = a[:n], b[:n]
    best, arg = -1e18, 0
    for d in range(-L, L + 1, 8):
        c = float(np.dot(a[max(0, d):n + min(0, d)], b[max(0, -d):n - max(0, d)]))
        if c > best:
            best, arg = c, d
    for d in range(arg - 8, arg + 9):
        c = float(np.dot(a[max(0, d):n + min(0, d)], b[max(0, -d):n - max(0, d)]))
        if c > best:
            best, arg = c, d
    return arg


def assemble(x, spec, rows):
    """the produced layer for the whole film, or None when a chunk is missing. Each chunk is lined up with its input
    (a few ms at most), matched to its input's loudness, and crossfaded with its neighbours over the overlap"""
    import soundfile as sf
    N = len(x)
    out = np.zeros((N, 2))
    wsum = np.zeros(N)
    ov = float(spec['overlap'])
    lags = []
    for r in rows:
        if r['seg'] is None:
            continue
        p = path_of(r['key'])
        if not os.path.exists(p):
            return None, lags
        y, sr = sf.read(p, always_2d=True)
        y = _resample(y, sr, SR)
        if y.shape[1] == 1:
            y = np.repeat(y, 2, 1)
        i0 = r['i0']
        ref = x[i0:i0 + len(y)]
        y = y[:len(ref)]
        d = _lag(ref, y)
        lags.append(round(d / SR * 1000, 1))
        y = np.roll(y, d, 0)
        if d > 0:
            y[:d] = 0
        elif d < 0:
            y[d:] = 0
        lr, ly = S.lufs(ref), S.lufs(y)
        if np.isfinite(lr) and np.isfinite(ly) and ly > -70:
            y = y * S.db(lr - ly)
        # weights: 1 inside [a, b), cosine ramps across the overlaps
        t = (i0 + np.arange(len(y))) / SR
        w = np.ones(len(y))
        up = (t < r['a'] + ov / 2)
        w[up] = np.clip((t[up] - (r['a'] - ov / 2)) / ov, 0, 1) if r['a'] > 0 else 1
        dn = (t > r['b'] - ov / 2)
        w[dn] = np.clip(((r['b'] + ov / 2) - t[dn]) / ov, 0, 1) if r['b'] < N / SR - 1e-6 else 1
        w = np.sin(w * np.pi / 2) ** 2
        out[i0:i0 + len(y)] += y * w[:, None]
        wsum[i0:i0 + len(y)] += w
    nz = wsum > 1e-6
    out[nz] /= wsum[nz][:, None]
    return out, lags


GROUPS = ('produce', 'produce_beat')


def layer_input(sc, plan, group='produce'):
    """the code layers a group takes, at their gains, before the sidechain (as mix.py builds them)"""
    m, spec = plan['music'], plan[group]
    x = np.zeros((sc.N, 2))
    for k in spec['layers']:
        y = sc.st.get(k)
        if y is None or not np.any(y):
            continue
        y = y * S.db(m['gains'].get(k, 0))
        if k == 'arp':
            y = y + 0.32 * S.pingpong(y, 0.375, fb=0.4, taps=5, lp=3200)
        if m.get('chorus', {}).get(k):
            y = S.chorus(y, m['chorus'][k])
        x += y
    return x


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['make', 'status'])
    ap.add_argument('--threads', type=int, default=3)
    ap.add_argument('--max', type=int, default=99, help='make at most this many chunks this run')
    ap.add_argument('--group', default='produce', choices=GROUPS)
    a = ap.parse_args()
    import mix as MX
    import score as SC
    plan = json.load(open(os.path.join(AUDIO, 'plan.json')))
    events, _ = MX.read_sync(plan)
    sc, _ = SC.render(plan, events)
    spec = plan[a.group]
    rows = plan_chunks(layer_input(sc, plan, a.group), spec)
    todo = [r for r in rows if r['seg'] is not None and not os.path.exists(path_of(r['key']))]
    print(f'{len(rows)} chunks, {len(todo)} missing')
    if a.cmd == 'make':
        for r in todo[:a.max]:
            t = time.time()
            make_chunk(r, spec, a.threads)
            print(f"  {r['a']:6.1f}-{r['b']:6.1f} s -> {r['key']} ({time.time() - t:.0f} s)", flush=True)


if __name__ == '__main__':
    main()
