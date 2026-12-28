"""DSP for the launch film's score: oscillators, envelopes, filters, drums, a room, a limiter and a loudness meter.

numpy for everything that can be done on whole arrays, numba for the few loops that must run sample by sample (the
state-variable filter, the limiter's release). Every random thing takes a seed, so a render is the same every time.
"""
import math

import numpy as np
from numba import njit
from scipy import signal
from scipy.ndimage import minimum_filter1d, uniform_filter1d

SR = 48000


def n(sec):
    return int(round(sec * SR))


def hz(midi):
    return 440.0 * 2.0 ** ((np.asarray(midi, np.float64) - 69.0) / 12.0)


def db(x):
    return 10.0 ** (x / 20.0)


def todb(v):
    return 20.0 * math.log10(max(float(v), 1e-12))


# ── oscillators ──

def _blep(p, dt):
    """polyBLEP residual for a phase p in [0, 1) at phase step dt (arrays)"""
    out = np.zeros_like(p)
    a = p < dt
    t = p[a] / dt[a]
    out[a] = 2 * t - t * t - 1
    b = p > 1 - dt
    t = (p[b] - 1) / dt[b]
    out[b] = t * t + 2 * t + 1
    return out


def phase_of(freq, length, phase0=0.0):
    """running phase in cycles for a constant or per-sample frequency"""
    f = np.broadcast_to(np.asarray(freq, np.float64), (length,))
    return phase0 + np.cumsum(f) / SR - f[0] / SR, f / SR


def saw(freq, length, phase0=0.0):
    ph, dt = phase_of(freq, length, phase0)
    p = ph % 1.0
    return 2 * p - 1 - _blep(p, dt)


def square(freq, length, phase0=0.0, width=0.5):
    ph, dt = phase_of(freq, length, phase0)
    p = ph % 1.0
    s = np.where(p < width, 1.0, -1.0)
    s += _blep(p, dt)
    s -= _blep((p - width) % 1.0, dt)
    return s


def sine(freq, length, phase0=0.0):
    ph, _ = phase_of(freq, length, phase0)
    return np.sin(2 * np.pi * ph)


def tri(freq, length, phase0=0.0):
    ph, _ = phase_of(freq, length, phase0)
    p = ph % 1.0
    return 4 * np.abs(p - 0.5) - 1


def noise(length, seed, color='white'):
    rng = np.random.default_rng(seed)
    x = rng.standard_normal(length)
    if color == 'pink':
        b, a = [0.049922035, -0.095993537, 0.050612699, -0.004408786], [1, -2.494956002, 2.017265875, -0.522189400]
        x = signal.lfilter(b, a, x) * 3.5
    elif color == 'brown':
        x = signal.lfilter([1.0], [1, -0.995], x) * 0.1
    return x


# ── envelopes ──

def adsr(length, a=0.005, d=0.1, s=0.7, r=0.2, gate=None):
    """attack, decay to sustain until gate (s), release; length in samples covers the release"""
    t = np.arange(length) / SR
    gate = gate if gate is not None else length / SR - r
    e = np.where(t < a, t / max(a, 1e-6), s + (1 - s) * np.exp(-(t - a) / max(d, 1e-6)))
    level_at_gate = (gate / max(a, 1e-6)) if gate < a else s + (1 - s) * math.exp(-(gate - a) / max(d, 1e-6))
    rel = t >= gate
    e[rel] = level_at_gate * np.exp(-(t[rel] - gate) / max(r / 4.6, 1e-6))
    return e


def perc(length, a=0.002, decay=0.2, curve=1.0):
    """a struck envelope: a short linear attack, then an exponential decay with time constant `decay`"""
    t = np.arange(length) / SR
    e = np.exp(-np.maximum(t - a, 0) / decay) ** curve
    e[t < a] = t[t < a] / max(a, 1e-6)
    return e


def fade(x, fin=0.002, fout=0.01):
    x = np.array(x, np.float64, copy=True)
    i, o = min(len(x), n(fin)), min(len(x), n(fout))
    if i:
        x[:i] *= np.linspace(0, 1, i)[(...,) + (None,) * (x.ndim - 1)]
    if o:
        x[-o:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, o)))[(...,) + (None,) * (x.ndim - 1)]
    return x


# ── filters ──

@njit(cache=True)
def _svf(x, cutoff, q, mode):
    out = np.empty_like(x)
    ic1 = 0.0
    ic2 = 0.0
    k = 1.0 / q
    nyq = 0.49 * 48000.0
    for i in range(x.shape[0]):
        fc = cutoff[i]
        if fc > nyq:
            fc = nyq
        if fc < 10.0:
            fc = 10.0
        g = math.tan(math.pi * fc / 48000.0)
        a1 = 1.0 / (1.0 + g * (g + k))
        a2 = g * a1
        a3 = g * a2
        v3 = x[i] - ic2
        v1 = a1 * ic1 + a2 * v3
        v2 = ic2 + a2 * ic1 + a3 * v3
        ic1 = 2.0 * v1 - ic1
        ic2 = 2.0 * v2 - ic2
        if mode == 0:
            out[i] = v2
        elif mode == 1:
            out[i] = v1
        else:
            out[i] = x[i] - k * v1 - v2
    return out


def svf(x, cutoff, q=0.707, mode='lp'):
    """a state-variable filter (topology-preserving) with a per-sample cutoff; works on mono or (n, ch)"""
    m = {'lp': 0, 'bp': 1, 'hp': 2}[mode]
    x = np.asarray(x, np.float64)
    c = np.broadcast_to(np.asarray(cutoff, np.float64), (x.shape[0],)).copy()
    if x.ndim == 1:
        return _svf(x, c, float(q), m)
    return np.stack([_svf(np.ascontiguousarray(x[:, i]), c, float(q), m) for i in range(x.shape[1])], 1)


def biquad(x, kind, f, q=0.707, gain_db=0.0):
    """a static biquad (RBJ cookbook): lp, hp, bp, peak, lowshelf, highshelf"""
    w = 2 * np.pi * f / SR
    cw, sw = np.cos(w), np.sin(w)
    alpha = sw / (2 * q)
    A = 10 ** (gain_db / 40)
    if kind == 'lp':
        b = [(1 - cw) / 2, 1 - cw, (1 - cw) / 2]; a = [1 + alpha, -2 * cw, 1 - alpha]
    elif kind == 'hp':
        b = [(1 + cw) / 2, -(1 + cw), (1 + cw) / 2]; a = [1 + alpha, -2 * cw, 1 - alpha]
    elif kind == 'bp':
        b = [alpha, 0, -alpha]; a = [1 + alpha, -2 * cw, 1 - alpha]
    elif kind == 'peak':
        b = [1 + alpha * A, -2 * cw, 1 - alpha * A]; a = [1 + alpha / A, -2 * cw, 1 - alpha / A]
    elif kind == 'lowshelf':
        sa = 2 * np.sqrt(A) * alpha
        b = [A * ((A + 1) - (A - 1) * cw + sa), 2 * A * ((A - 1) - (A + 1) * cw), A * ((A + 1) - (A - 1) * cw - sa)]
        a = [(A + 1) + (A - 1) * cw + sa, -2 * ((A - 1) + (A + 1) * cw), (A + 1) + (A - 1) * cw - sa]
    elif kind == 'highshelf':
        sa = 2 * np.sqrt(A) * alpha
        b = [A * ((A + 1) + (A - 1) * cw + sa), -2 * A * ((A - 1) + (A + 1) * cw), A * ((A + 1) + (A - 1) * cw - sa)]
        a = [(A + 1) - (A - 1) * cw + sa, 2 * ((A - 1) - (A + 1) * cw), (A + 1) - (A - 1) * cw - sa]
    else:
        raise ValueError(kind)
    b, a = np.array(b) / a[0], np.array(a) / a[0]
    return signal.lfilter(b, a, x, axis=0)


def sat(x, drive=1.0):
    """soft saturation that keeps unity gain for small signals"""
    if drive <= 0:
        return x
    return np.tanh(drive * x) / drive


# ── placing ──

def pan2(x, pan=0.0):
    """mono to stereo, constant power; pan -1 left .. +1 right"""
    a = (pan + 1) * np.pi / 4
    return np.stack([x * np.cos(a), x * np.sin(a)], 1) * math.sqrt(2)


def add(buf, sig, t, gain=1.0, pan=0.0):
    """add a mono or stereo signal into a stereo buffer starting at t seconds (clipped to the buffer)"""
    sig = np.asarray(sig, np.float64)
    if sig.ndim == 1:
        sig = pan2(sig, pan)
    i = n(t)
    if i < 0:
        sig, i = sig[-i:], 0
    j = min(len(buf), i + len(sig))
    if j > i:
        buf[i:j] += sig[: j - i] * gain


# ── drums ──

def kick(seed=0, f0=160.0, f1=49.0, decay=0.32, click=0.25, length=0.6, drive=1.4):
    L = n(length)
    t = np.arange(L) / SR
    f = f1 + (f0 - f1) * np.exp(-t / 0.028)
    body = sine(f, L) * perc(L, 0.0015, decay)
    nz = biquad(noise(L, seed), 'hp', 2500) * perc(L, 0.0005, 0.004) * click
    return fade(sat(body + nz, drive), 0.0005, 0.02)


def sub_drop(seed=0, f0=98.0, f1=36.7, dur=1.6):
    L = n(dur)
    t = np.arange(L) / SR
    f = f1 + (f0 - f1) * np.exp(-t / 0.22)
    return fade(sat(sine(f, L) * perc(L, 0.004, 0.55), 1.2), 0.003, 0.2)


def clap(seed=0, decay=0.16, tone=190.0):
    L = n(0.5)
    nz = biquad(noise(L, seed), 'bp', 1250, 0.9)
    env = np.zeros(L)
    for k, off in enumerate((0.0, 0.009, 0.018, 0.027)):
        i = n(off)
        seg = perc(L - i, 0.0008, 0.006 if k < 3 else decay)
        env[i:] = np.maximum(env[i:], seg * (0.8 if k < 3 else 1.0))
    body = sine(tone, L) * perc(L, 0.001, 0.05) * 0.35
    snap = biquad(noise(L, seed + 7), 'hp', 5000) * perc(L, 0.0005, 0.03) * 0.25
    return fade(nz * env + body + snap, 0.0005, 0.03)


def snare(seed=0, decay=0.13, tone=200.0):
    L = n(0.35)
    t = np.arange(L) / SR
    body = sine(tone * (1 + 0.25 * np.exp(-t / 0.01)), L) * perc(L, 0.001, 0.06)
    nz = biquad(noise(L, seed), 'hp', 1600) * perc(L, 0.001, decay)
    return fade(0.55 * body + 0.6 * nz, 0.0005, 0.03)


_METAL = (205.3, 304.4, 369.6, 522.7, 540.0, 800.0)


def hat(seed=0, decay=0.04, length=None, bright=7500.0):
    L = n(length or max(0.12, decay * 6))
    m = sum(square(f * 1.47, L, phase0=0.13 * k) for k, f in enumerate(_METAL)) / 6
    x = 0.55 * m + 0.6 * noise(L, seed)
    x = biquad(biquad(x, 'hp', bright, 0.8), 'hp', bright * 0.8)
    x = biquad(biquad(x, 'peak', 9000, 1.0, 2), 'lp', 11500, 0.7)
    return fade(x * perc(L, 0.0008, decay), 0.0003, 0.01)


def shaker(seed=0, decay=0.045):
    L = n(0.16)
    x = biquad(noise(L, seed), 'bp', 6500, 1.3)
    e = adsr(L, 0.012, decay, 0.0, 0.02, gate=0.03)
    return fade(x * e, 0.001, 0.01)


def rim(seed=0, f=1650.0):
    L = n(0.08)
    x = sine(f, L) * perc(L, 0.0005, 0.012) + 0.4 * biquad(noise(L, seed), 'bp', 3200, 2) * perc(L, 0.0005, 0.006)
    return fade(x, 0.0003, 0.01)


def crash(seed=0, decay=0.85, length=2.4):
    L = n(length)
    rng = np.random.default_rng(seed)
    t = np.arange(L) / SR
    parts = np.zeros(L)
    for f in rng.uniform(3000, 11000, 40):
        parts += np.sin(2 * np.pi * f * t + rng.uniform(0, 2 * np.pi)) * math.exp(-rng.uniform(0, 1.2))
    x = 0.5 * parts / 20 + noise(L, seed)
    x = biquad(x, 'hp', 3400, 0.7)
    x = svf(x, 9000 * np.exp(-t / 0.9) + 3500, 0.6, 'lp')
    st = np.stack([x, np.roll(x, n(0.0071)) * 0.9 + 0.1 * x], 1)
    return fade(st * perc(L, 0.002, decay)[:, None], 0.0005, 0.3)


# ── tonal voices ──

def ep(midi, dur, vel=1.0, seed=0, bright=1.0):
    """an FM electric piano note: a 1:1 pair with a decaying index, a faint tine, a soft bark at the attack"""
    f = float(hz(midi))
    L = n(dur + 1.4)
    t = np.arange(L) / SR
    idx = (1.6 * bright * vel) * np.exp(-t / 0.35) + 0.25
    mod = np.sin(2 * np.pi * f * t + 0.3) * idx
    car = np.sin(2 * np.pi * f * t + mod)
    tine = np.sin(2 * np.pi * f * 7.0 * t) * np.exp(-t / 0.05) * 0.12 * bright
    amp = perc(L, 0.003, 1.1 if f < 300 else 0.8)
    rel = t > dur
    amp[rel] *= np.exp(-(t[rel] - dur) / 0.18)
    trem = 1 + 0.06 * np.sin(2 * np.pi * 4.6 * t + seed)
    return fade((car + tine) * amp * trem * vel, 0.001, 0.05)


def pluck(midi, dur=1.2, vel=1.0, seed=0, decay=0.55, bright=1.0):
    """a soft glassy pluck: fundamental, octave and fifth over it, a touch of FM at the strike"""
    f = float(hz(midi))
    L = n(dur)
    t = np.arange(L) / SR
    fm = np.sin(2 * np.pi * f * 3.0 * t) * 1.2 * bright * np.exp(-t / 0.03)
    x = (np.sin(2 * np.pi * f * t + fm) + 0.32 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t / (decay * 0.45))
         + 0.12 * np.sin(2 * np.pi * 3 * f * t) * np.exp(-t / (decay * 0.25)))
    x *= perc(L, 0.002, decay) * vel
    return fade(x, 0.0005, 0.1)


def saw_pluck(freqs, dur, vel=1.0, seed=0, cut0=5200.0, cut1=500.0, tau=0.09, q=1.1):
    """an analog pluck: detuned saws through a low-pass whose cutoff falls from cut0 to cut1"""
    L = n(dur)
    t = np.arange(L) / SR
    rng = np.random.default_rng(seed)
    x = sum(saw(f * d, L, rng.uniform()) for f in np.atleast_1d(freqs) for d in (0.997, 1.003))
    cut = cut1 + (cut0 - cut1) * np.exp(-t / tau)
    x = svf(x, cut, q, 'lp') * perc(L, 0.002, dur * 0.5) * vel
    return fade(x, 0.0005, 0.02)


def pad(midis, dur, seed=0, cutoff=1800.0, detune=0.11, voices=4, attack=0.35, release=0.6, cut_curve=None):
    """a warm detuned-saw pad over a chord, stereo; cutoff is constant or follows cut_curve (Hz per sample)"""
    L = n(dur + release)
    rng = np.random.default_rng(seed)
    left, right = np.zeros(L), np.zeros(L)
    spread = np.linspace(-detune, detune, voices) if voices > 1 else [0.0]
    for m in midis:
        f0 = float(hz(m))
        for k, c in enumerate(spread):
            f = f0 * 2 ** (c / 12)
            v = saw(f * (1 + 0.0015 * np.sin(2 * np.pi * rng.uniform(0.1, 0.3) * np.arange(L) / SR)), L, rng.uniform())
            pan = (k / max(1, voices - 1)) * 2 - 1 if voices > 1 else 0
            left += v * math.cos((pan + 1) * math.pi / 4)
            right += v * math.sin((pan + 1) * math.pi / 4)
    st = np.stack([left, right], 1) / (len(midis) * max(1, voices) ** 0.5)
    cut = cut_curve if cut_curve is not None else cutoff
    if cut_curve is not None and len(cut) < L:
        cut = np.concatenate([cut, np.full(L - len(cut), cut[-1])])
    st = svf(st, cut, 0.6, 'lp')
    env = adsr(L, attack, 0.6, 0.85, release, gate=dur)
    return st * env[:, None]


def sub(midi, dur, vel=1.0):
    L = n(dur + 0.05)
    f = float(hz(midi))
    x = np.sin(2 * np.pi * f * np.arange(L) / SR) + 0.12 * np.sin(4 * np.pi * f * np.arange(L) / SR)
    e = adsr(L, 0.006, 0.2, 0.9, 0.04, gate=dur)
    return x * e * vel


def bass_note(midi, dur, vel=1.0, seed=0, cut=420.0, env_amt=900.0, tau=0.06, sub_amt=0.9):
    """a sub sine under a low-passed saw with a short filter envelope: round and present on small speakers"""
    L = n(dur + 0.05)
    t = np.arange(L) / SR
    f = float(hz(midi))
    s = saw(f, L, 0.2) + 0.5 * saw(f * 1.004, L, 0.7)
    s = svf(s, cut + env_amt * np.exp(-t / tau), 1.0, 'lp')
    x = 0.45 * s + sub_amt * np.sin(2 * np.pi * f * t)
    e = adsr(L, 0.003, 0.15, 0.85, 0.04, gate=dur)
    return sat(x * e * vel, 1.1)


# ── space ──

# ── stomp and clap (10 Dec: the author asked for "a more upbeat sound like Apple kinetic stomp typography") ──

def stomp(seed=0, pitch=1.0, wood=1.0):
    """one foot stomped on a wooden stage: a low chest thump that falls in pitch, the board's knock, a dry slap"""
    rng = np.random.default_rng(seed)
    L = n(0.45)
    t = np.arange(L) / SR
    f = (62 + 70 * np.exp(-t / 0.018)) * pitch
    body = sine(f, L) * perc(L, 0.001, 0.11)
    thump = biquad(noise(L, seed, 'brown'), 'lp', 220) * perc(L, 0.001, 0.07) * 6.0
    knock = (biquad(noise(L, seed + 1), 'bp', 170 * pitch * rng.uniform(0.95, 1.05), 4.0) * perc(L, 0.0005, 0.05)
             + 0.6 * biquad(noise(L, seed + 2), 'bp', 410 * rng.uniform(0.93, 1.07), 3.0) * perc(L, 0.0005, 0.03))
    slap = biquad(noise(L, seed + 3), 'bp', 1900, 0.8) * perc(L, 0.0003, 0.008) * 0.35
    x = body + thump * 0.8 + knock * 1.6 * wood + slap
    return fade(sat(x * 0.9, 1.6), 0.0003, 0.05)


def gang(make, k=4, seed=0, spread_ms=14.0, width=0.75, gain=None):
    """k performers on one hit: each its own take, a few ms apart, spread across the stereo field (stereo out)"""
    rng = np.random.default_rng(seed)
    parts = []
    for i in range(k):
        x = make(seed * 31 + i, rng)
        off = n(rng.uniform(0, spread_ms) / 1000.0)
        pan = (-width + 2 * width * i / max(1, k - 1)) * rng.uniform(0.8, 1.0)
        parts.append((off, pan2(x, pan) * (gain[i] if gain else rng.uniform(0.75, 1.0))))
    L = max(o + len(x) for o, x in parts)
    out = np.zeros((L, 2))
    for o, x in parts:
        out[o: o + len(x)] += x
    return out / math.sqrt(k)


def hand_clap(seed=0, bright=1.0):
    """one person's clap: a cupped or flat clap (the centre moves), three quick reflections in the palms"""
    rng = np.random.default_rng(seed)
    L = n(0.32)
    fc = rng.uniform(900, 1700) * bright
    nz = biquad(noise(L, seed), 'bp', fc, rng.uniform(0.8, 1.4))
    env = np.zeros(L)
    for k, off in enumerate((0.0, rng.uniform(0.004, 0.007), rng.uniform(0.009, 0.013))):
        i = n(off)
        env[i:] = np.maximum(env[i:], perc(L - i, 0.0004, 0.004 if k < 2 else rng.uniform(0.05, 0.075)))
    air = biquad(noise(L, seed + 5), 'hp', 4200) * perc(L, 0.0003, 0.02) * 0.3
    return fade(nz * env + air, 0.0003, 0.04)


def snap(seed=0):
    """a finger snap: a bright crack and a short knock"""
    L = n(0.15)
    x = biquad(noise(L, seed), 'bp', 2600, 1.6) * perc(L, 0.0003, 0.012) + \
        0.4 * biquad(noise(L, seed + 1), 'bp', 900, 2.0) * perc(L, 0.0003, 0.02)
    return fade(x, 0.0002, 0.02)


def tamb(seed=0, decay=0.09, hit=1.0):
    """a tambourine: the jingles (metallic partials that ring a little) and, on a hit, the skin"""
    rng = np.random.default_rng(seed)
    L = n(decay * 4 + 0.05)
    t = np.arange(L) / SR
    jing = np.zeros(L)
    for k in range(9):
        f = rng.uniform(5200, 11500)
        jing += np.sin(2 * np.pi * f * t + rng.uniform(0, 6)) * np.exp(-t / (decay * rng.uniform(0.6, 1.2)))
    nz = biquad(noise(L, seed + 2), 'hp', 6000) * perc(L, 0.001, decay * 0.6)
    j = (jing / 9 * 0.8 + nz) * (1 - np.exp(-t / 0.0015))
    skin = biquad(noise(L, seed + 3), 'bp', 380, 1.2) * perc(L, 0.0005, 0.03) * 0.5 * hit
    return fade(j + skin, 0.0003, 0.03)


@njit(cache=True)
def _ks(L, period, excite, damp, bright):
    """Karplus-Strong: a delay line of `period` samples, fed once with `excite`, averaged and damped each pass"""
    out = np.zeros(L)
    p = int(period)
    frac = period - p
    buf = np.zeros(p + 2)
    for i in range(min(p + 2, len(excite))):
        buf[i] = excite[i]
    idx = 0
    prev = 0.0
    for i in range(L):
        a = buf[idx % (p + 1)]
        b = buf[(idx + 1) % (p + 1)]
        y = a + frac * (b - a)
        out[i] = y
        avg = bright * y + (1 - bright) * prev
        prev = y
        buf[idx % (p + 1)] = avg * damp
        idx += 1
    return out


def string(midi, dur, vel=1.0, seed=0, bright=0.62, damp=0.9965):
    """a plucked steel string (Karplus-Strong), the pick's attack bright, the body a little warm"""
    f = float(hz(midi))
    L = n(dur)
    period = SR / f
    rng = np.random.default_rng(seed)
    ex = rng.uniform(-1, 1, int(period) + 2)
    ex = ex - ex.mean()
    x = _ks(L, period, ex, damp, bright)
    x = biquad(x, 'hp', 80)
    return x * vel


def strum(midis, dur, vel=1.0, seed=0, down=True, gap=0.011, mute=None):
    """a strummed acoustic guitar chord: the strings one after another (down: low to high), the body's resonance,
    the pick's scrape; `mute` (s) damps the chord after that long, as a palm or the strumming hand does"""
    order = list(midis) if down else list(midis)[::-1]
    L = n(dur + 0.4)
    out = np.zeros(L)
    for k, m in enumerate(order):
        i = n(k * gap)
        x = string(m, dur + 0.4 - k * gap, vel * (1.0 - 0.05 * k), seed + k)
        out[i: i + len(x)] += x[: L - i]
    t = np.arange(L) / SR
    if mute is not None:
        out *= np.where(t < mute, 1.0, np.exp(-(t - mute) / 0.03))
    out = biquad(out, 'peak', 180, 1.0, 3.0)
    out = biquad(out, 'peak', 2800, 0.8, 2.0)
    scrape = biquad(noise(L, seed + 50), 'bp', 3500, 0.7) * perc(L, 0.002, 0.03) * 0.08 * vel
    return fade(out * 0.35 + scrape, 0.0005, 0.06)


def piano(midi, dur, vel=1.0, seed=0, bright=1.0):
    """a bright upright piano note: stretched partials, each dying sooner the higher it is, a hammer knock"""
    f = float(hz(midi))
    L = n(dur + 0.9)
    t = np.arange(L) / SR
    B = 0.0004
    x = np.zeros(L)
    for k in range(1, 11):
        fk = f * k * math.sqrt(1 + B * k * k)
        if fk > 15000:
            break
        a = (1.0 / k ** 1.1) * (bright if k > 2 else 1.0) * (1 + 0.6 * vel * (k > 3))
        x += a * np.sin(2 * np.pi * fk * t + seed * 0.7 * k) * np.exp(-t / (1.6 / (1 + 0.35 * k) * (1.2 if f < 300 else 0.8)))
    x *= 1 - np.exp(-t / 0.0012)
    rel = t > dur
    x[rel] *= np.exp(-(t[rel] - dur) / 0.09)
    ham = biquad(noise(L, seed + 9), 'bp', min(3000, 4 * f), 1.0) * perc(L, 0.0005, 0.012) * 0.15 * vel
    return fade((x * 0.3 + ham) * vel, 0.0005, 0.04)


def glock(midi, dur=1.4, vel=1.0):
    """a glockenspiel bar: a pure tone with its bar's high partials, which die quickly"""
    f = float(hz(midi))
    L = n(dur)
    t = np.arange(L) / SR
    x = (np.sin(2 * np.pi * f * t) * np.exp(-t / 0.9) + 0.35 * np.sin(2 * np.pi * f * 2.76 * t) * np.exp(-t / 0.15)
         + 0.18 * np.sin(2 * np.pi * f * 5.4 * t) * np.exp(-t / 0.05))
    x *= 1 - np.exp(-t / 0.0008)
    return fade(x * vel * 0.5, 0.0003, 0.08)


def room_ir(rt60=1.9, seed=11, predelay=0.018, length=None, damp=0.55):
    """a stereo room: a few early reflections and a decorrelated tail whose highs die sooner than its lows"""
    L = n(length or rt60 * 1.3)
    t = np.arange(L) / SR
    rng = np.random.default_rng(seed)
    ir = np.zeros((L, 2))
    for ch in range(2):
        nz = rng.standard_normal(L)
        lo = biquad(nz, 'lp', 2400) * np.exp(-6.9 * t / rt60)
        hi = biquad(nz, 'hp', 2400) * np.exp(-6.9 * t / (rt60 * damp))
        ir[:, ch] = lo + 0.6 * hi
        for k in range(10):
            d = rng.uniform(0.004, 0.045)
            ir[n(d), ch] += rng.uniform(0.15, 0.4) * (-1) ** k
    pd = n(predelay)
    ir = np.concatenate([np.zeros((pd, 2)), ir])
    ir[: n(0.004) + pd] *= 0.0
    ir /= np.sqrt((ir ** 2).sum(0)).max()
    return ir


def convolve(x, ir):
    out = np.zeros((len(x), 2))
    for ch in range(2):
        out[:, ch] = signal.oaconvolve(x[:, ch], ir[:, ch], mode='full')[: len(x)]
    return out


def pingpong(x, delay, fb=0.38, taps=6, lp=3800.0):
    """a ping-pong echo of a stereo signal: each repeat a little darker, alternating sides"""
    out = np.zeros_like(x)
    mono = x.mean(1)
    d = n(delay)
    rep = mono
    for k in range(1, taps + 1):
        rep = biquad(rep, 'lp', lp) * fb
        side = np.zeros(len(x))
        side[k * d:] = rep[: len(x) - k * d]
        out[:, k % 2] += side
    return out


def chorus(x, mix=0.45, base_ms=(7.5, 11.0), depth_ms=1.4, rate=(0.43, 0.61), hp=220.0):
    """a stereo chorus: the mono sum through two slowly moving delays, one per side, added to the dry signal; only
    above `hp`, so the low end stays in the middle. Its point here is width: the two sides differ."""
    mono = biquad(x.mean(1), 'hp', hp)
    t = np.arange(len(x)) / SR
    out = x.copy()
    for c in range(2):
        d = (base_ms[c] + depth_ms * np.sin(2 * np.pi * rate[c] * t + c * 1.7)) / 1000.0
        out[:, c] += mix * np.interp(t - d, t, mono, left=0.0)
    return out


# ── loudness and peaks ──

_K1 = ([1.53512485958697, -2.69169618940638, 1.19839281085285], [1.0, -1.69065929318241, 0.73248077421585])
_K2 = ([1.0, -2.0, 1.0], [1.0, -1.99004745483398, 0.99007225036621])


def kweight(x):
    return signal.lfilter(*_K2, signal.lfilter(*_K1, x, axis=0), axis=0)


def lufs(x):
    """integrated loudness (ITU-R BS.1770-4: K-weighting, 400 ms blocks with 75 % overlap, both gates)"""
    x = np.asarray(x, np.float64)
    if x.ndim == 1:
        x = np.stack([x, x], 1)
    z = kweight(x) ** 2
    blk, hop = n(0.4), n(0.1)
    c = np.cumsum(np.concatenate([np.zeros((1, z.shape[1])), z]), 0)
    starts = np.arange(0, len(z) - blk + 1, hop)
    ms = (c[starts + blk] - c[starts]) / blk
    power = ms.sum(1)
    lk = -0.691 + 10 * np.log10(power + 1e-20)
    g = power[lk > -70]
    if not len(g):
        return -70.0
    rel = -0.691 + 10 * np.log10(g.mean()) - 10
    g = power[(lk > -70) & (lk > rel)]
    return float(-0.691 + 10 * np.log10(g.mean()))


def short_term(x, win=3.0, hop=0.1):
    """short-term loudness (3 s window) over time: (times at window ends, LUFS)"""
    x = np.asarray(x, np.float64)
    z = (kweight(x) ** 2).sum(1)
    c = np.concatenate([[0.0], np.cumsum(z)])
    w, h = n(win), n(hop)
    ends = np.arange(w, len(z) + 1, h)
    p = (c[ends] - c[ends - w]) / w
    return ends / SR, -0.691 + 10 * np.log10(p + 1e-20)


def oversample(x, k=4):
    return signal.resample_poly(x, k, 1, axis=0)


def true_peak(x):
    return todb(np.abs(oversample(x)).max())


@njit(cache=True)
def _release(g, coeff):
    out = np.empty_like(g)
    r = 1.0
    for i in range(g.shape[0]):
        r = r + (1.0 - r) * coeff
        if g[i] < r:
            r = g[i]
        out[i] = r
    return out


def limit(x, ceiling_db=-1.5, lookahead=0.0015, release=0.08):
    """a true-peak limiter: the gain each sample needs (from the 4x oversampled peak), a look-ahead minimum, a ramp
    over the look-ahead so it is reached before the peak, and an exponential release"""
    ceil = db(ceiling_db)
    os = np.abs(oversample(x, 4)).max(1)
    pk = os[: len(x) * 4].reshape(-1, 4).max(1)
    if len(pk) < len(x):
        pk = np.concatenate([pk, np.zeros(len(x) - len(pk))])
    need = np.minimum(1.0, ceil / np.maximum(pk, 1e-12))
    L = max(1, n(lookahead))
    m = minimum_filter1d(need, size=2 * L + 1, mode='nearest')
    s = uniform_filter1d(m, size=L, mode='nearest')
    s = np.minimum(s, m)
    g = _release(s, 1 - math.exp(-1 / (release * SR)))
    return x * g[:, None], float(g.min())
