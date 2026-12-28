"""Measure and draw the mix: loudness per section and per stem, bands, and one picture to look at.

    PY=/root/leonxlnx/earshot/.venv/bin/python
    $PY audio/tools/look.py [audio/out/mix.wav]     -> audio/out/look.png and audio/out/look.json

The picture, top to bottom: the waveform (peak and RMS per 20 ms), the 3 s short-term loudness with the -14 LUFS
line, a log-frequency spectrogram from 30 Hz to 16 kHz, every one with the sections of src/timeline.json marked
and the effects of audio/out/mix.json ticked along the top. look.json: each section's loudness (integrated over the
section), each stem's loudness in each section from audio/out/stems (written by mix.py --stems), the mix's bands.
Light (no models).
"""
import json, os, sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import synth as S  # noqa: E402

AUDIO = os.path.dirname(HERE)
FILM = os.path.dirname(AUDIO)
OUT = os.path.join(AUDIO, 'out')
SR = S.SR
BANDS = [('sub', 20, 60), ('low', 60, 200), ('lowmid', 200, 500), ('mid', 500, 2000), ('presence', 2000, 5000),
         ('air', 5000, 10000), ('top', 10000, 20000)]


def seg_lufs(x):
    return S.lufs(x) if np.abs(x).max() > 1e-6 and len(x) > S.n(0.5) else None


def bands(x):
    m = x.mean(1)
    f, p = __import__('scipy.signal', fromlist=['welch']).welch(m, SR, nperseg=8192)
    tot = p.sum()
    return {k: round(10 * np.log10(p[(f >= a) & (f < b)].sum() / tot + 1e-20), 1) for k, a, b in BANDS}


def main():
    import soundfile as sf
    path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(OUT, 'mix.wav')
    x, sr = sf.read(path, always_2d=True)
    tl = json.load(open(os.path.join(FILM, 'src', 'timeline.json')))
    secs = [(s['id'], s['t0'], s['t1']) for s in tl['sections']]
    res = {'file': os.path.relpath(path, FILM), 'sections': {}, 'stems': {}, 'bands': bands(x)}
    for sid, a, b in secs:
        res['sections'][sid] = round(seg_lufs(x[S.n(a): S.n(b)]) or -70, 1)
    sd = os.path.join(OUT, 'stems')
    if os.path.isdir(sd):
        for f in sorted(os.listdir(sd)):
            y, _ = sf.read(os.path.join(sd, f), always_2d=True)
            row = {}
            for sid, a, b in secs:
                v = seg_lufs(y[S.n(a): S.n(b)])
                if v is not None and v > -60:
                    row[sid] = round(v, 1)
            res['stems'][f[:-4]] = row
    json.dump(res, open(os.path.join(OUT, 'look.json'), 'w'), indent=1)
    print('sections', res['sections'])
    print('bands', res['bands'])
    for k, row in res['stems'].items():
        print(f'{k:9s}', ' '.join(f'{s[:4]} {v:6.1f}' for s, v in row.items()))

    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    import librosa
    import librosa.display
    m = x.mean(1)
    fig, ax = plt.subplots(3, 1, figsize=(20, 10), sharex=True, gridspec_kw={'height_ratios': [1, 1, 2.4]})
    w = S.n(0.02)
    k = len(m) // w
    blk = np.abs(x[: k * w]).max(1).reshape(k, w)
    tt = (np.arange(k) + 0.5) * w / SR
    ax[0].fill_between(tt, -blk.max(1), blk.max(1), color='#9a968e', lw=0)
    rms = np.sqrt((x[: k * w] ** 2).mean(1).reshape(k, w).mean(1))
    ax[0].fill_between(tt, -rms, rms, color='#2b2a27', lw=0)
    ax[0].set_ylim(-1, 1)
    ax[0].set_ylabel('wave')
    te, st = S.short_term(x)
    ax[1].plot(te, st, color='#2b2a27', lw=1)
    ax[1].axhline(-14, color='#d97757', lw=0.8)
    ax[1].set_ylim(-40, -6)
    ax[1].set_ylabel('short-term LUFS')
    D = librosa.amplitude_to_db(np.abs(librosa.stft(m.astype(np.float32), n_fft=4096, hop_length=1024)), ref=np.max)
    librosa.display.specshow(D, sr=SR, hop_length=1024, x_axis='time', y_axis='log', ax=ax[2], cmap='magma',
                             vmin=-90, vmax=0)
    ax[2].set_ylim(30, 16000)
    for a in ax:
        for sid, t0, t1 in secs:
            a.axvline(t0, color='#4a8', lw=0.6)
    for sid, t0, t1 in secs:
        ax[0].text(t0 + 0.2, 0.85, sid, fontsize=9)
    mj = os.path.join(OUT, 'mix.json')
    if os.path.exists(mj):
        for r in json.load(open(mj)).get('effects', []):
            ax[0].plot([r['t'], r['t']], [0.92, 1.0], color='#d97757', lw=0.8)
    ax[2].set_xlim(0, len(m) / SR)
    fig.tight_layout()
    png = os.path.join(OUT, 'look.png')
    fig.savefig(png, dpi=80)
    print(png)


if __name__ == '__main__':
    main()
