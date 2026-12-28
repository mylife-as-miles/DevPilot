"""The effects palette for the scenes' sync points: a few sounds per kind, rendered once into audio/gen/fx/.

    PY=/root/leonxlnx/earshot/.venv/bin/python
    $PY audio/tools/fx.py [--force]      -> audio/gen/fx/<name>.wav and audio/gen/fx/palette.json

Three sources, named in plan.json's `fx.palette`:
  earshot   a sound from earshot's coded bank (`earshot sfx list`), rendered at 48 kHz (no listening model loads)
  synth     made here: `dither` (four grains in 25 ms, the 4x4 dither resolving), `blip` (a round pitched blip in the
            score's key), `hair` (a thin rising band of air, a hairline drawn on)
  take      a chosen Stable Audio take from audio/gen/sa (finished: onset trimmed, faded)

palette.json keeps, per file, what mix.py needs to place and level it: onset_s, peak_s (its loudest 50 ms),
l50 (that 50 ms window's K-weighted level) and peak_db. mix.py runs this by itself when a file is missing.
"""
import argparse, json, os, sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import synth as S  # noqa: E402

AUDIO = os.path.dirname(HERE)
FX = os.path.join(AUDIO, 'gen', 'fx')
SR = S.SR


def dither(seed=0):
    """four tiny grains of bright noise in 25 ms, louder to softer: cells of a dither pattern resolving"""
    rng = np.random.default_rng(seed)
    L = S.n(0.06)
    x = np.zeros(L)
    for k, (dt, g) in enumerate(zip((0.0, 0.006, 0.013, 0.021), (1.0, 0.7, 0.55, 0.35))):
        gl = S.n(0.0016)
        grain = S.biquad(rng.standard_normal(gl + 64), 'bp', rng.uniform(5200, 8200), 3.0)[64:]
        grain *= np.hanning(gl) * g
        i = S.n(dt)
        x[i:i + gl] += grain
    x += 0.25 * S.sine(S.hz(98), L) * S.perc(L, 0.0005, 0.003)
    return S.fade(x, 0.0002, 0.005)


def blip(midi, seed=0):
    """a round pitched blip: a sine that settles from a hair sharp, its octave quieter, gone in a tenth of a second"""
    L = S.n(0.16)
    t = np.arange(L) / SR
    f = S.hz(midi) * (1 + 0.018 * np.exp(-t / 0.012))
    x = S.sine(f, L) + 0.18 * S.sine(f * 2, L) * np.exp(-t / 0.02)
    return S.fade(x * S.perc(L, 0.0015, 0.045), 0.0005, 0.02)


def cell(midi, seed=0):
    """one cell of the mark lighting: a short glassy tick at a pitch, a grain of noise at its head, gone in 60 ms"""
    rng = np.random.default_rng(seed)
    L = S.n(0.09)
    t = np.arange(L) / SR
    f = S.hz(midi)
    x = S.sine(f, L) * np.exp(-t / 0.018) + 0.3 * S.sine(f * 3.01, L) * np.exp(-t / 0.006)
    gl = S.n(0.002)
    x[:gl] += S.biquad(rng.standard_normal(gl + 64), 'bp', 7000, 2.0)[64:] * np.hanning(gl) * 0.6
    return S.fade(x, 0.0004, 0.02)


def hair(dur=0.32, seed=0):
    """a thin band of air whose centre rises, bright head and a thinning tail: a hairline drawn on"""
    L = S.n(dur + 0.08)
    t = np.arange(L) / SR
    x = S.noise(L, seed)
    fc = 3200 * (9000 / 3200) ** np.minimum(t / dur, 1)
    x = S.svf(x, fc, 6.0, 'bp')
    env = np.minimum(t / (dur * 0.7), 1) ** 1.5 * np.exp(-np.maximum(t - dur * 0.7, 0) / 0.05)
    tone = 0.08 * S.sine(fc * 1.0, L) * env
    return S.fade(x * env + tone, 0.002, 0.03)


def finish_take(x):
    env = np.abs(x).max(1)
    on = np.nonzero(env > env.max() * S.db(-35))[0]
    x = x[max(0, (on[0] if len(on) else 0) - S.n(0.003)):]
    return S.fade(x, 0.002, 0.15)


OCTAVES = [63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]


def band_of(x):
    """the octave band (centre Hz) that holds most of a sound's energy"""
    m = np.asarray(x, np.float64)
    m = m.mean(1) if m.ndim == 2 else m
    spec = np.abs(np.fft.rfft(m, n=max(len(m), 8192))) ** 2
    f = np.fft.rfftfreq(max(len(m), 8192), 1 / SR)
    e = [spec[(f >= c / np.sqrt(2)) & (f < c * np.sqrt(2))].sum() for c in OCTAVES]
    return OCTAVES[int(np.argmax(e))]


def band_level(x, centre, w=None):
    """the loudest 50 ms of a sound in one octave band, as dB of mean square (both channels)"""
    y = S.biquad(np.asarray(x, np.float64), 'bp', centre, 1.41)
    z = (y ** 2).sum(1) if y.ndim == 2 else 2 * y ** 2
    w = w or S.n(0.05)
    if len(z) < w:
        return 10 * np.log10(z.sum() / w + 1e-20)
    c = np.concatenate([[0.0], np.cumsum(z)])
    return float(10 * np.log10(((c[w:] - c[:-w]) / w).max() + 1e-20))


def measure(x):
    x = np.asarray(x, np.float64)
    if x.ndim == 1:
        x = np.stack([x, x], 1)
    band = band_of(x)
    z = (S.kweight(x) ** 2).sum(1)
    w = S.n(0.05)
    c = np.concatenate([[0.0], np.cumsum(z)])
    if len(z) < w:
        lv = np.array([(c[-1]) / max(1, len(z))])
        i = 0
    else:
        lv = (c[w:] - c[:-w]) / w
        i = int(np.argmax(lv))
    env = np.abs(x).max(1)
    on = np.nonzero(env > env.max() * S.db(-40))[0]
    return {'onset_s': round(float(on[0] / SR) if len(on) else 0.0, 4),
            'peak_s': round(float((i + w / 2) / SR), 4),
            'l50': round(float(-0.691 + 10 * np.log10(lv.max() + 1e-20)), 2),
            'peak_db': round(S.todb(env.max()), 2), 'dur_s': round(len(x) / SR, 4),
            'band': band, 'band_l50': round(band_level(x, band), 2)}


def render_one(name, spec):
    src = spec['source']
    if src == 'earshot':
        from earshot.forge import bank
        kw = {k: spec[k] for k in ('dur', 'apex', 'pitch', 'seed') if k in spec}
        y, meta = bank.render(spec['sound'], peak_db=-1.0, sr=SR, **kw)
        x = np.asarray(y, np.float64)
        made = f"earshot {spec['sound']}" + ''.join(f' {k} {v}' for k, v in kw.items())
        warn = meta.get('checks') or {}
        if warn and not warn.get('ok', True):
            made += ' (earshot check: ' + '; '.join(w['msg'] for w in warn.get('warnings', [])) + ')'
    elif src == 'synth':
        fn = {'dither': dither, 'blip': blip, 'hair': hair}[spec['sound']]
        args = spec.get('args', {})
        x = fn(**args)
        made = f"synth {spec['sound']}" + ''.join(f' {k} {v}' for k, v in args.items())
    elif src == 'take':
        sys.path.insert(0, HERE)
        from score import Score
        plan = json.load(open(os.path.join(AUDIO, 'plan.json')))
        y, seed = Score(1.0, plan).take(spec['take'])
        if y is None:
            return None
        if spec.get('seg'):
            y = y[S.n(spec['seg'][0]): S.n(spec['seg'][1])]
        x = finish_take(y)
        made = f"Stable Audio take {spec['take']} seed {seed}"
    else:
        raise ValueError(f'{name}: unknown source {src}')
    if x.ndim == 1:
        x = np.stack([x, x], 1)
    x = x * S.db(-1.0) / max(np.abs(x).max(), 1e-9)
    return x, made


def build(plan, force=False):
    import soundfile as sf
    os.makedirs(FX, exist_ok=True)
    path = os.path.join(FX, 'palette.json')
    pal = json.load(open(path)) if os.path.exists(path) else {}
    changed = False
    for name, spec in plan['fx']['palette'].items():
        f = os.path.join(FX, f'{name}.wav')
        key = json.dumps(spec, sort_keys=True)
        if not force and os.path.exists(f) and pal.get(name, {}).get('spec') == key:
            continue
        r = render_one(name, spec)
        if r is None:
            print(f'{name}: not made (its take is missing)', file=sys.stderr)
            continue
        x, made = r
        sf.write(f, x.astype(np.float32), SR, subtype='FLOAT')
        pal[name] = {'file': os.path.relpath(f, AUDIO), 'made': made, 'spec': key, **measure(x)}
        changed = True
        print(f"{name}: {made}; {pal[name]['dur_s']:.3f} s, peak at {pal[name]['peak_s']:.3f} s, "
              f"l50 {pal[name]['l50']:.1f}")
    if changed or not os.path.exists(path):
        json.dump(pal, open(path, 'w'), indent=1)
    return pal


def load(plan):
    """the palette, rendering whatever is missing or changed"""
    return build(plan)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--force', action='store_true')
    a = ap.parse_args()
    plan = json.load(open(os.path.join(AUDIO, 'plan.json')))
    build(plan, a.force)


if __name__ == '__main__':
    main()
