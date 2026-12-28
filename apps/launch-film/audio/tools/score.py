"""The launch film's score, written on the 120 BPM grid of src/timeline.json and rendered to stems in code.

    PY=/root/leonxlnx/earshot/.venv/bin/python
    $PY audio/tools/score.py            -> audio/gen/score/<stem>.wav, every stem alone at its mix gain (for checks)

mix.py imports render(). Every hit is placed on the clock to the sample: drums, pulse, bass, keys, arp, pad, lead
and the plucks are synthesised here (tools/synth.py); the Stable Audio takes (booms, risers, swells, shimmer,
glitch, air) are laid on the grid from plan.json's `takes`, cut and faded where the grid says.

The key is D minor (Dorian colour, warm sevenths and ninths). One loop of four bars, i VI III VII
(Dm9 Bbmaj9 Fmaj9 C6/9), turns through Gm9 and A7sus4. The film's five things (a decision, a file, a test, a
handover, an account) are five notes, D5 F5 A5 C6 E6: plucked one at a time as the open's nodes appear, they sum to
the Dm9 of the drop; the peak's lead plays them as a line; the end plucks them once more and lets them ring.

Sections are read from the timeline, so a section the director moves by whole bars takes its music with it.
"""
import json, os, sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import synth as S  # noqa: E402

AUDIO = os.path.dirname(HERE)
FILM = os.path.dirname(AUDIO)
TIMELINE = os.path.join(FILM, 'src', 'timeline.json')
GEN = os.path.join(AUDIO, 'gen')
SR = S.SR
BEAT, BAR, STEP = 0.5, 2.0, 0.125

STEMS = ('kick', 'clap', 'hats', 'perc', 'bass', 'pad', 'keys', 'arp', 'pluck', 'lead', 'pulse', 'textures')

CHORDS = {
    #          bass root   pad / keys voicing     arpeggio (octave 5)
    'Dm9':    (38, [53, 57, 60, 64], [62, 65, 69, 72, 76]),
    'Bbmaj9': (34, [50, 53, 57, 60], [62, 65, 69, 72, 74]),
    'Fmaj9':  (41, [52, 55, 57, 60], [60, 64, 67, 69, 72]),
    'C69':    (36, [52, 55, 57, 62], [60, 62, 64, 67, 69]),
    'Gm9':    (43, [53, 57, 58, 62], [62, 65, 67, 70, 74]),
    'A7sus4': (33, [52, 55, 57, 62], [62, 64, 67, 69, 74]),
    'Dmadd9': (38, [50, 53, 57, 64], [62, 64, 65, 69, 74]),
}
LOOP = ['Dm9', 'Bbmaj9', 'Fmaj9', 'C69']

# the stomp score (10 Dec): D major, bright and open. bass root, piano voicing, guitar (open-chord strings low to high),
# pad voicing. The loop is I V vi IV (D A Bm G); the five things are D F# A C# E, the Dmaj9 of the drop.
UP = {
    'D':     (38, [62, 66, 69, 74], [50, 57, 62, 66], [50, 57, 62, 66]),
    'A':     (33, [61, 64, 69, 73], [45, 52, 57, 61, 64], [49, 52, 57, 61]),
    'Bm':    (35, [62, 66, 71, 74], [47, 54, 59, 62, 66], [50, 54, 59, 62]),
    'G':     (31, [62, 67, 71, 74], [43, 47, 50, 55, 59, 67], [50, 55, 59, 62]),
    'Em':    (40, [64, 67, 71, 76], [40, 47, 52, 55, 59, 64], [52, 55, 59, 64]),
    'Asus4': (33, [62, 64, 69, 74], [45, 52, 57, 62, 64], [50, 52, 57, 62]),
    'Dadd9': (38, [62, 64, 66, 69, 76], [50, 57, 62, 64, 66], [50, 57, 62, 64, 66]),
}
UP_LOOP = ['D', 'A', 'Bm', 'G']
UP_CHAPTER = ['G', 'D', 'A', 'Bm', 'Asus4']
UP_NODES = [74, 78, 81, 85, 88]       # D5 F#5 A5 C#6 E6
CHAPTER = ['Dm9', 'Bbmaj9', 'Fmaj9', 'C69', 'A7sus4']
NODES = [74, 77, 81, 84, 88]          # D5 F5 A5 C6 E6: the five things, the Dm9 of the drop
FEATURES = ('memory', 'codebase', 'handover', 'failures')


def timeline():
    return json.load(open(TIMELINE))


class Score:
    def __init__(self, dur, plan, seed=7):
        self.dur = dur
        self.N = S.n(dur + 4.0)
        self.st = {k: np.zeros((self.N, 2)) for k in STEMS}
        self.kicks = []            # times of every kick: the sidechain is written from them
        self.claps = []            # times of every gang clap (the stomp score: a word on a clap needs no hit of its own)
        self.hits = []             # (t, what): the score's own accents, so effects do not double them
        self.stops = []            # (t0, t1): the music stops for a breath before a hit
        self.plan = plan
        self.rng = np.random.default_rng(seed)
        self._cache = {}
        self.takes = {}

    # ── one-shot samples, made once ──

    def sample(self, key, make):
        if key not in self._cache:
            self._cache[key] = make()
        return self._cache[key]

    def vel(self, v, spread=0.06):
        return float(np.clip(v * (1 + self.rng.uniform(-spread, spread)), 0, 1.5))

    # ── drums ──

    def kick(self, t, v=1.0, kind='main'):
        k = self.sample(('kick', kind), lambda: {
            'main': S.kick(1), 'soft': S.biquad(S.kick(2, f0=110, decay=0.22, click=0.05, drive=0.8), 'lp', 900),
            'big': S.kick(3, f0=190, f1=46, decay=0.5, click=0.3, length=0.9, drive=1.8)}[kind])
        S.add(self.st['kick'], k, t, self.vel(v, 0.03))
        if kind != 'soft':
            self.kicks.append(t)

    def clap(self, t, v=1.0):
        c = self.sample(('clap', int(self.rng.integers(3))), lambda: S.clap(int(self.rng.integers(100))))
        S.add(self.st['clap'], c, t, self.vel(v))

    def snare(self, t, v=1.0):
        c = self.sample(('snare', int(self.rng.integers(3))), lambda: S.snare(int(self.rng.integers(100, 200))))
        S.add(self.st['clap'], c, t, self.vel(v), pan=0.05)

    def hat(self, t, v=1.0, open_=False, pan=0.3):
        h = self.sample(('hat', open_, int(self.rng.integers(4))),
                        lambda: S.hat(int(self.rng.integers(200, 300)), decay=0.16 if open_ else 0.035))
        S.add(self.st['hats'], h, t, self.vel(v, 0.1), pan=pan)

    def shaker(self, t, v=1.0):
        h = self.sample(('shaker', int(self.rng.integers(4))), lambda: S.shaker(int(self.rng.integers(300, 400))))
        S.add(self.st['hats'], h, t, self.vel(v, 0.12), pan=-0.45)

    def rim(self, t, v=1.0, pan=-0.2):
        h = self.sample(('rim',), lambda: S.rim(5))
        S.add(self.st['perc'], h, t, self.vel(v), pan=pan)

    def crash(self, t, v=1.0):
        h = self.sample(('crash',), lambda: S.crash(9))
        S.add(self.st['hats'], h, t, 0.6 * v)

    def roll(self, t0, t1, v0=0.2, v1=0.9, rate0=STEP * 2, rate1=STEP / 2):
        """a snare roll that speeds up from rate0 to rate1 and grows from v0 to v1 (each hit on a 32nd)"""
        t, out = t0, []
        while t < t1 - 1e-6:
            out.append(t)
            f = (t - t0) / (t1 - t0)
            step = rate0 + (rate1 - rate0) * f
            t += max(STEP / 2, round(step / (STEP / 2)) * (STEP / 2))
        for t in out:
            f = (t - t0) / (t1 - t0)
            self.snare(t, v0 + (v1 - v0) * f ** 1.5)

    # ── tonal ──

    def bass(self, t, midi, dur, v=1.0, bright=1.0):
        x = S.bass_note(midi, dur, v, cut=380 * bright, env_amt=700 * bright)
        S.add(self.st['bass'], x, t, 1.0)

    def sub(self, t, midi, dur, v=1.0):
        S.add(self.st['bass'], S.sub(midi, dur, v), t, 1.0)

    def pad(self, t, chord, dur, cut=1600.0, v=1.0, cut_to=None, attack=0.35, release=0.7):
        midis = CHORDS[chord][1]
        L = S.n(dur + release)
        curve = None if cut_to is None else np.geomspace(cut, cut_to, L)
        x = S.pad(midis, dur, seed=int(self.rng.integers(1000)), cutoff=cut, cut_curve=curve, attack=attack,
                  release=release)
        S.add(self.st['pad'], x, t, v)

    def keys(self, t, chord, dur, v=1.0, bright=1.0, notes=None):
        midis = notes or CHORDS[chord][1]
        for k, m in enumerate(midis):
            x = S.ep(m, dur, v * (0.9 if k else 1.0), seed=k, bright=bright)
            S.add(self.st['keys'], x, t + 0.004 * k, 0.32, pan=-0.4 + 0.8 * k / max(1, len(midis) - 1))

    def arp(self, t0, chord, bars=1, v=0.7, rate=STEP, bright=1.0, pattern=(0, 1, 2, 3, 4, 3, 2, 1)):
        notes = CHORDS[chord][2]
        steps = int(round(bars * BAR / rate))
        for i in range(steps):
            m = notes[pattern[i % len(pattern)]]
            acc = 1.0 if i % 4 == 0 else 0.72
            x = self.sample(('arp', m, round(rate, 4), round(bright, 2)), lambda m=m: S.saw_pluck(
                S.hz(m), max(0.16, rate * 1.6), 1.0, seed=m, cut0=3800 * bright, cut1=420, tau=0.07))
            S.add(self.st['arp'], x, t0 + i * rate, self.vel(v * acc, 0.05), pan=0.35 if i % 2 else -0.35)

    def pluck(self, t, midi, v=1.0, ring=1.6, pan=0.0):
        S.add(self.st['pluck'], S.pluck(midi, ring + 0.6, v, decay=ring * 0.5), t, 1.0, pan=pan)

    def lead(self, t, midi, dur, v=1.0, pan=0.0):
        L = S.n(dur + 0.5)
        tt = np.arange(L) / SR
        f = S.hz(midi) * (1 + 0.004 * np.sin(2 * np.pi * 5.2 * np.maximum(tt - 0.25, 0)) * np.minimum(tt / 0.6, 1))
        x = 0.6 * S.saw(f, L) + 0.5 * S.square(f * 1.002, L, 0.3, 0.35)
        x = S.svf(x, 900 + 2600 * np.exp(-tt / 0.25), 0.9, 'lp')
        x *= S.adsr(L, 0.012, 0.3, 0.7, 0.35, gate=dur) * v
        S.add(self.st['lead'], S.fade(x, 0.001, 0.05), t, 0.5, pan=pan)

    def pulse(self, t, v=1.0, kind='beat'):
        """the open's heartbeat: a low round D with a soft knock in it"""
        x = self.sample(('pulse', kind), lambda: S.biquad(
            S.sine(S.hz(38) * (1 + 0.6 * np.exp(-np.arange(S.n(0.5)) / SR / 0.012)), S.n(0.5))
            * S.perc(S.n(0.5), 0.002, 0.16 if kind == 'beat' else 0.09)
            + 0.25 * S.sine(S.hz(50), S.n(0.5)) * S.perc(S.n(0.5), 0.002, 0.05), 'lp', 600 if kind == 'beat' else 900))
        S.add(self.st['pulse'], x, t, self.vel(v, 0.03))

    # ── stomp and clap (10 Dec) ──

    def stomp(self, t, v=1.0, k=4, big=False):
        """a gang of feet on a wooden stage; it is the beat's kick (the sidechain is written from it)"""
        key = ('stomp', big, int(self.rng.integers(4)))
        x = self.sample(key, lambda: S.gang(lambda sd, r: S.stomp(sd, r.uniform(0.9, 1.1) * (0.85 if big else 1.0),
                                                                   1.3 if big else 1.0), k + (2 if big else 0),
                                            int(self.rng.integers(1000)), 12.0, 0.55))
        S.add(self.st['kick'], x, t, self.vel(v, 0.04) * (1.4 if big else 1.0))
        self.kicks.append(t)

    def gclap(self, t, v=1.0, k=5):
        """a gang of hand claps, a few ms apart across the stereo field"""
        x = self.sample(('gclap', k, int(self.rng.integers(4))), lambda: S.gang(
            lambda sd, r: S.hand_clap(sd, r.uniform(0.9, 1.1)), k, int(self.rng.integers(1000, 2000)), 16.0, 0.8))
        S.add(self.st['clap'], x, t, self.vel(v))
        self.claps.append(t)

    def snp(self, t, v=1.0, pan=0.25):
        x = self.sample(('snap', int(self.rng.integers(3))), lambda: S.snap(int(self.rng.integers(2000, 3000))))
        S.add(self.st['perc'], x, t, self.vel(v, 0.1), pan=pan)

    def tambo(self, t, v=1.0, hit=0.0, pan=0.35):
        x = self.sample(('tamb', hit > 0, int(self.rng.integers(4))),
                        lambda: S.tamb(int(self.rng.integers(3000, 4000)), 0.07 if hit == 0 else 0.11, 1.0 if hit else 0.0))
        S.add(self.st['hats'], x, t, self.vel(v, 0.12), pan=pan)

    def guitar(self, t, chord, dur, v=1.0, down=True, mute=None):
        midis = UP[chord][2]
        x = self.sample(('strum', chord, down, round(dur, 3), mute), lambda: S.strum(
            midis, dur, 1.0, seed=len(midis) * 7 + (0 if down else 3), down=down, mute=mute))
        S.add(self.st['arp'], x, t, self.vel(v, 0.08), pan=-0.3 if down else 0.3)

    def piano_ch(self, t, chord, dur, v=1.0, bright=1.0):
        for k, m in enumerate(UP[chord][1]):
            x = self.sample(('piano', m, round(dur, 3), round(bright, 2)), lambda m=m, k=k: S.piano(m, dur, 1.0, k, bright))
            S.add(self.st['keys'], x, t + 0.003 * k, 0.5 * self.vel(v, 0.05), pan=-0.3 + 0.6 * k / 3)

    def upad(self, t, chord, dur, cut=1600.0, v=1.0, cut_to=None, attack=0.25, release=0.6):
        L = S.n(dur + release)
        curve = None if cut_to is None else np.geomspace(cut, cut_to, L)
        x = S.pad(UP[chord][3], dur, seed=int(self.rng.integers(1000)), cutoff=cut, cut_curve=curve, attack=attack,
                  release=release)
        S.add(self.st['pad'], x, t, v)

    def glk(self, t, midi, v=1.0, stem='pluck', pan=0.0, ring=1.6):
        x = self.sample(('glock', midi, ring), lambda: S.glock(midi, ring))
        S.add(self.st[stem], x, t, self.vel(v, 0.04), pan=pan)

    def sub_drop(self, t, v=1.0):
        x = self.sample(('drop',), lambda: S.sub_drop(4, f0=110.0, f1=S.hz(26), dur=1.8))
        S.add(self.st['bass'], x, t, v)

    def stop(self, t0, t1):
        self.stops.append((t0, t1))

    # ── Stable Audio takes ──

    def take(self, tid):
        """a chosen Stable Audio take, decoded at 48 kHz stereo and levelled to -20 LUFS (None while not made)"""
        if tid in self.takes:
            return self.takes[tid]
        spec = self.plan['takes'].get(tid, {})
        checks = json.load(open(os.path.join(AUDIO, 'check.json'))) if os.path.exists(
            os.path.join(AUDIO, 'check.json')) else {}
        seed = spec.get('pick') or checks.get(tid, {}).get('best') or (spec.get('seeds') or [None])[0]
        path = os.path.join(GEN, 'sa', f'{tid}_s{seed}.wav')
        x = None
        if os.path.exists(path):
            import soundfile as sf
            import soxr
            y, sr = sf.read(path, always_2d=True)
            y = y[:, :2] if y.shape[1] >= 2 else np.repeat(y, 2, 1)
            if sr != SR:
                y = soxr.resample(y, sr, SR)
            y = y - y.mean(0)
            x = y * S.db(-20 - S.lufs(y)) if np.abs(y).max() > 1e-5 else None
        self.takes[tid] = (x, seed)
        return self.takes[tid]

    def texture(self, tid, t, gain_db, align='start', cut=None, seg=None, fin=0.004, fout=0.05, hp=None, lp=None):
        """place a take: align 'start' puts its onset (first frame within 30 dB of its peak) on t; 'peak' puts its
        loudest 50 ms on t. seg = [a, b] seconds of the take to use; cut = a time on the clock where it stops"""
        x, seed = self.take(tid)
        if x is None:
            return None
        if seg:
            x = x[S.n(seg[0]): S.n(seg[1])]
        env = np.abs(x).max(1)
        w = S.n(0.05)
        rms = np.sqrt(np.convolve(env ** 2, np.ones(w) / w, 'same'))
        if align == 'peak':
            start = t - np.argmax(rms) / SR
        else:
            on = np.nonzero(env > env.max() * S.db(-30))[0]
            x = x[max(0, (on[0] if len(on) else 0) - S.n(0.002)):]
            start = t
        if cut is not None:
            keep = S.n(cut - start)
            if keep <= 0:
                return None
            x = x[:keep]
        if hp:
            x = S.biquad(x, 'hp', hp)
        if lp:
            x = S.biquad(x, 'lp', lp)
        x = S.fade(x, fin, fout)
        S.add(self.st['textures'], x, start, S.db(gain_db))
        return seed


# ── the arrangement ──

def section_map(tl):
    return {s['id']: (float(s['t0']), float(s['t1'])) for s in tl['sections']}


def bars_of(t0, t1):
    return [t0 + BAR * i for i in range(int(round((t1 - t0) / BAR)))]


def chord_at(prog, i, nbars, last=None):
    if last and i >= nbars - len(last):
        return last[i - (nbars - len(last))]
    return prog[i % len(prog)]


def drums_bar(sc, t, style, bar_i=0, last=False, first_kick=True):
    """one bar of drums in a style: half, four, drive, peak, fast (first_kick False: a hit already stands on 1)"""
    for s in range(16):
        ts = t + s * STEP
        if style == 'half':
            if s in (0, 10) and (s or first_kick):
                sc.kick(ts, 0.95)
            if s == 8:
                sc.clap(ts, 0.9)
            if s in (2, 6, 10, 14):
                sc.hat(ts, 0.55)
            if s % 2 == 1:
                sc.shaker(ts, 0.25)
            continue
        if s % 4 == 0 and (s or first_kick):
            sc.kick(ts, 1.0)
        if s in (4, 12):
            sc.clap(ts, 0.95 if style != 'four' else 0.85)
        if style == 'four':
            if s in (2, 6, 10, 14):
                sc.hat(ts, 0.6)
            if s % 2 == 1:
                sc.shaker(ts, 0.22)
        elif style == 'drive':
            if s in (2, 6, 10, 14):
                sc.hat(ts, 0.5, open_=True)
            elif s % 2 == 1:
                sc.hat(ts, 0.35)
            if s in (3, 11):
                sc.rim(ts, 0.45)
            if s % 2 == 1:
                sc.shaker(ts, 0.2)
        elif style in ('peak', 'fast'):
            acc = {0: 0.55, 2: 0.75, 4: 0.5, 6: 0.75, 8: 0.55, 10: 0.75, 12: 0.5, 14: 0.75}
            sc.hat(ts, acc.get(s, 0.38), open_=(s in (2, 10) and style == 'peak'))
            if s in (3, 7, 11, 15):
                sc.rim(ts, 0.4 if s % 8 == 3 else 0.3, pan=0.25 if s > 8 else -0.25)
            if style == 'fast':
                if s in (7, 15):
                    sc.snare(ts, 0.28)
                if s == 14 and bar_i % 2 == 1 and not last:
                    sc.kick(ts, 0.8)
            sc.shaker(ts, 0.18)


def bass_bar(sc, t, chord, style, v=1.0):
    root = CHORDS[chord][0]
    if style == 'hold':
        sc.bass(t, root, BAR - 0.05, v * 0.85, bright=0.8)
    elif style == 'off':
        for s in (2, 6, 10, 14):
            sc.bass(t + s * STEP, root + (12 if s == 14 else 0), 0.19, v)
    elif style == 'roll':
        for s in range(16):
            if s % 4 == 0:
                continue
            m = root + (12 if s in (7, 15) else 0)
            sc.bass(t + s * STEP, m, 0.1, v * (0.95 if s % 2 == 0 else 0.75), bright=1.2)


def keys_bar(sc, t, chord, style, v=1.0, bright=1.0):
    if style == 'hold':
        sc.keys(t, chord, BAR * 0.92, v, bright)
    elif style == 'stab':
        for s, d in ((0, 0.34), (3, 0.2), (6, 0.3), (10, 0.42)):
            sc.keys(t + s * STEP, chord, d, v * (1.0 if s == 0 else 0.8), bright)
    elif style == 'chop':
        for s in (2, 6, 10, 14):
            sc.keys(t + s * STEP, chord, 0.1, v * 0.8, bright)


def lift(sc, t, v=1.0, boom=-10.0, crash=0.8):
    """the start of a chapter: a crash, a full kick, a soft boom under it"""
    sc.crash(t, crash * v)
    sc.texture('boom', t, boom, 'start', fout=1.2, lp=2500)
    sc.hits.append((t, 'lift'))


def fill(sc, t_end, beats=1.0, v=0.8):
    """a snare fill in the last beats before t_end"""
    sc.roll(t_end - beats * BEAT, t_end, 0.25 * v, v, rate0=STEP, rate1=STEP / 2)


def arrange(sc, tl, sync):
    sec = section_map(tl)
    get = lambda k: sec.get(k)  # noqa: E731

    # open: a pulse, the air, single plucks as the things appear, the pad from the third bar, the rise
    if get('open'):
        t0, t1 = get('open')
        bars = bars_of(t0, t1)
        prog = ['Dm9', 'Dm9', 'Bbmaj9', 'Bbmaj9', 'Fmaj9', 'Fmaj9', 'A7sus4']
        sc.texture('air', t0, -14, 'start', seg=[1.0, 9.6], cut=t1 - 0.25, fin=1.5, fout=0.3)
        sc.texture('air', t0 + 7.6, -14, 'start', seg=[1.4, 9.6], cut=t1 - 0.25, fin=1.0, fout=0.3)
        for i, tb in enumerate(bars):
            last = i == len(bars) - 1
            for b in range(4):
                tt = tb + b * BEAT
                if tt >= t1 - 0.25:
                    continue
                prog_v = 0.5 + 0.5 * min(1.0, (tt - t0) / (t1 - t0 - 2))
                sc.pulse(tt, prog_v)
                if i >= 4 and not last:
                    sc.pulse(tt + 0.25, prog_v * 0.45, 'off')
            ch = prog[i % len(prog)]
            if i >= 2:
                sc.pad(tb, ch, BAR if not last else BAR - 0.3, cut=420 + 220 * i, cut_to=560 + 260 * i,
                       v=0.25 + 0.08 * i, attack=1.2 if i == 2 else 0.3, release=0.25 if last else 0.7)
            if i >= 5:
                sc.bass(tb, CHORDS[ch][0], BAR - (0.3 if last else 0.05), 0.5, bright=0.6)
        nodes = [e['t'] for e in sync if e['kind'] == 'node' and t0 <= e['t'] < t1 - 0.5]
        if not nodes:
            nodes = [t0 + x for x in (4.0, 4.75, 5.5, 6.25, 7.0)]   # until the scene says where its nodes are
        for k, tn in enumerate(sorted(nodes)):
            m = NODES[k % len(NODES)] + 12 * (k // len(NODES))
            sc.pluck(tn, m, 0.75, ring=1.8, pan=[-0.35, 0.3, -0.15, 0.4, 0.0][k % 5])
        rise = t1 - 0.25
        sc.texture('riser', rise, -9, 'peak', cut=rise, fin=0.5, fout=0.012, hp=300)
        sc.roll(t1 - 2.0, rise, 0.1, 0.55, rate0=BEAT / 2, rate1=STEP / 2)
        sc.stop(rise, t1)

    # title: the first drop, half time under the mark and the name
    if get('title'):
        t0, t1 = get('title')
        bars = bars_of(t0, t1)
        sc.kick(t0, 1.15, 'big')
        sc.sub_drop(t0, 0.9)
        sc.crash(t0, 1.0)
        sc.texture('boom', t0, -4, 'start', fout=1.5)
        sc.hits.append((t0, 'drop'))
        for i, tb in enumerate(bars):
            ch = LOOP[i % 4]
            drums_bar(sc, tb, 'half', first_kick=i > 0)
            bass_bar(sc, tb, ch, 'hold', 0.9)
            keys_bar(sc, tb, ch, 'hold', 0.95, 1.1 if i == 0 else 0.9)
            sc.pad(tb, ch, BAR, cut=2600 if i == 0 else 1900, v=0.9)
        fill(sc, t1, 1.0, 0.8)

    # app: driving, precise, warm; the arp joins halfway; the last bar turns through Gm9
    if get('app'):
        t0, t1 = get('app')
        bars = bars_of(t0, t1)
        sc.crash(t0, 0.6)
        sc.hits.append((t0, 'section'))
        for i, tb in enumerate(bars):
            last = i == len(bars) - 1
            ch = chord_at(LOOP, i, len(bars), last=['Gm9'])
            drums_bar(sc, tb, 'four' if i < 4 else 'drive')
            bass_bar(sc, tb, ch, 'off', 0.95)
            keys_bar(sc, tb, ch, 'stab', 0.85)
            sc.pad(tb, ch, BAR, cut=1300 + (300 if i >= 4 else 0), v=0.6)
            if i >= 4:
                sc.arp(tb, ch, 1, v=0.45 + 0.08 * (i - 4))
            if i % 4 == 3 and not last:
                fill(sc, tb + BAR, 0.5, 0.55)
        fill(sc, t1, 1.0, 0.7)

    # relate: the turn, a breath with no drums, Bbmaj9 then A7sus4, a swell into the features
    if get('relate'):
        t0, t1 = get('relate')
        sc.kick(t0, 0.9)
        sc.crash(t0, 0.55)
        sc.texture('boom', t0, -12, 'start', fout=1.5, lp=1800)
        sc.hits.append((t0, 'turn'))
        prog = ['Bbmaj9', 'A7sus4']
        for i, tb in enumerate(bars_of(t0, t1)):
            ch = prog[i % 2]
            last = i == len(prog) - 1
            sc.pad(tb, ch, BAR - (0.25 if last else 0), cut=2200, cut_to=3000 if last else 2200, v=0.8,
                   attack=0.12, release=0.2 if last else 0.8)
            sc.keys(tb, ch, BAR * 0.9 - (0.25 if last else 0), 0.6, 0.7)
            sc.sub(tb, CHORDS[ch][0], BAR - (0.3 if last else 0.05), 0.35)
            for b in range(4):
                if tb + b * BEAT < t1 - 0.5:
                    sc.pulse(tb + b * BEAT, 0.35)
        sc.texture('swell', t1, -8, 'peak', cut=t1, fin=0.3, fout=0.012)
        sc.stop(t1 - 0.25, t1)

    # the features: four chapters of five bars, each opening with a lift, each a layer richer than the last
    for ci, fid in enumerate(FEATURES):
        if not get(fid):
            continue
        t0, t1 = get(fid)
        bars = bars_of(t0, t1)
        lift(sc, t0, 1.0, boom=-6 if ci == 0 else -11)
        for i, tb in enumerate(bars):
            ch = CHAPTER[i % len(CHAPTER)]
            last = i == len(bars) - 1
            style = ['four', 'four', 'drive', 'peak'][ci]
            drums_bar(sc, tb, style)
            bass_bar(sc, tb, ch, 'roll' if ci >= 2 else 'off', 0.95)
            keys_bar(sc, tb, ch, 'hold' if ci == 2 else 'stab', 0.8, 0.9 + 0.1 * ci)
            sc.pad(tb, ch, BAR, cut=1200 + 250 * ci, v=0.55 + 0.05 * ci)
            if ci >= 1:
                sc.arp(tb, ch, 1, v=0.42 + 0.06 * ci, bright=0.9 + 0.12 * ci)
            if ci == 0 and i < 2:
                pass
        if fid != 'failures':
            fill(sc, t1, 1.0 if ci < 2 else 1.5, 0.6 + 0.1 * ci)
        else:
            rise = t1 - 0.25
            sc.texture('riser', rise, -6, 'peak', cut=rise, fin=0.6, fout=0.012, hp=250)
            sc.roll(t1 - 2.0, rise, 0.18, 0.8, rate0=BEAT / 2, rate1=STEP / 2)
            sc.stop(rise, t1)

    # graph: the peak; the lead plays the five things as one line
    if get('graph'):
        t0, t1 = get('graph')
        bars = bars_of(t0, t1)
        sc.kick(t0, 1.15, 'big')
        sc.sub_drop(t0, 1.0)
        sc.crash(t0, 1.1)
        sc.texture('boom', t0, -3, 'start', fout=1.5)
        sc.hits.append((t0, 'peak'))
        prog = ['Dm9', 'Bbmaj9', 'C69']
        for i, tb in enumerate(bars):
            ch = prog[i % 3]
            drums_bar(sc, tb, 'peak', first_kick=i > 0)
            bass_bar(sc, tb, ch, 'off', 1.0)
            sc.sub(tb, CHORDS[ch][0], BAR - 0.05, 0.45)
            keys_bar(sc, tb, ch, 'hold', 0.95, 1.2)
            sc.pad(tb, ch, BAR, cut=3600, v=1.0)
            sc.arp(tb, ch, 1, v=0.6, bright=1.3)
        line = [(0.0, NODES[0], 0.45), (0.5, NODES[1], 0.45), (1.0, NODES[2], 0.45), (1.5, NODES[3], 0.45),
                (2.0, NODES[4], 1.7), (4.0, 86, 1.6)]
        for dt, m, d in line:
            if t0 + dt < t1:
                sc.lead(t0 + dt, m, d, 0.9)
        fill(sc, t1, 1.0, 0.9)

    # montage: the fastest; rolling bass, chopped keys, a stutter at the end of every second bar
    if get('montage'):
        t0, t1 = get('montage')
        bars = bars_of(t0, t1)
        sc.crash(t0, 0.9)
        sc.hits.append((t0, 'section'))
        g = 0
        for i, tb in enumerate(bars):
            last = i == len(bars) - 1
            ch = chord_at(LOOP, i, len(bars), last=['A7sus4'])
            drums_bar(sc, tb, 'fast', i, last)
            bass_bar(sc, tb, ch, 'roll', 1.0)
            keys_bar(sc, tb, ch, 'chop', 0.85, 1.1)
            sc.pad(tb, ch, BAR, cut=2200, v=0.6)
            sc.arp(tb, ch, 1, v=0.55, bright=1.25)
            if i % 2 == 1 and not last:
                st = tb + 3 * BEAT
                for k in range(8):
                    sc.hat(st + k * STEP / 2, 0.3 + 0.05 * k, pan=0.4 if k % 2 else -0.4)
                sc.texture('glitch', st, -15, 'start', seg=[0.3 + 0.9 * (g % 5), 0.8 + 0.9 * (g % 5)],
                           cut=tb + BAR, fout=0.02, hp=400)
                g += 1
        rise = t1 - 0.25
        sc.texture('riser', rise, -8, 'peak', cut=rise, fin=0.5, fout=0.012, hp=300)
        sc.roll(t1 - 1.0, rise, 0.25, 0.9, rate0=STEP, rate1=STEP / 2)
        sc.stop(rise, t1)

    # end: the last hit, then the pad resolves and the five things ring once more
    if get('end'):
        # the end card lands on a hit, the loop turns to Bbmaj9, the five nodes rise once more over it (all five are
        # its chord tones) and the last one lands with the button: D minor add9, a full hit at body level, ringing out
        # into the fade. The button sits where the scene's own last impact in the end is, else at plan music.end_button
        t0, t1 = get('end')
        sc.kick(t0, 1.1, 'big')
        sc.sub_drop(t0, 0.8)
        sc.crash(t0, 0.9)
        sc.texture('boom', t0, -4, 'start', fout=2.0)
        sc.hits.append((t0, 'end'))
        sc.keys(t0, 'Dm9', 1.8, 0.9, 1.0)
        sc.pad(t0, 'Dm9', BAR, cut=2400, cut_to=1800, v=0.9)
        sc.sub(t0, 38, 1.6, 0.7)
        own = [e['t'] for e in sync if e['kind'] in ('impact', 'drop') and t0 + BAR + BEAT <= e['t'] <= t1 - 2.0]
        tb = max(own) if own else float(sc.plan['music'].get('end_button') or 0) or None
        if tb is None:   # no button: the older soft resolve
            sc.pad(t0 + BAR, 'Bbmaj9', BAR, cut=1800, cut_to=1400, v=0.8, attack=0.2)
            sc.keys(t0 + BAR, 'Bbmaj9', 1.7, 0.55, 0.7)
            sc.pad(t0 + 2 * BAR, 'Dmadd9', t1 - 1.4 - (t0 + 2 * BAR), cut=1500, cut_to=700, v=0.85, attack=0.2,
                   release=0.9)
            for k, m in enumerate(NODES):
                sc.pluck(t0 + 2 * BAR + k * 0.25, m, 0.6 - 0.05 * k, ring=1.5, pan=[-0.35, 0.3, -0.15, 0.4, 0.0][k])
            for b in range(4):
                sc.pulse(t0 + BAR + b * BEAT, 0.3 - 0.06 * b)
            return
        tb = round(tb / STEP) * STEP
        sc.pad(t0 + BAR, 'Bbmaj9', tb - t0 - BAR, cut=1600, cut_to=2600, v=0.75, attack=0.3, release=0.12)
        sc.keys(t0 + BAR, 'Bbmaj9', 1.7, 0.5, 0.7)
        sc.sub(t0 + BAR, CHORDS['Bbmaj9'][0], tb - t0 - BAR - 0.1, 0.45)
        for b in range(int(round((tb - t0 - BAR) / BEAT))):
            sc.pulse(t0 + BAR + b * BEAT, 0.28 + 0.05 * b)
        for k, m in enumerate(NODES[:4]):
            sc.pluck(tb - 1.0 + k * 0.25, m, 0.5 + 0.04 * k, ring=1.2, pan=[-0.35, 0.3, -0.15, 0.4][k])
        sc.texture('swell', tb, -10, 'peak', cut=tb, fout=0.02)
        tail = max(1.0, t1 - 0.9 - tb)
        sc.kick(tb, 0.62, 'big')
        sc.sub(tb, 38, min(1.4, tail), 0.6)
        sc.crash(tb, 0.6)
        sc.texture('boom', tb, -10, 'start', fout=1.2)
        sc.hits.append((tb, 'button'))
        sc.keys(tb, 'Dmadd9', tail, 0.85, 1.0)
        sc.pad(tb, 'Dmadd9', tail, cut=2600, cut_to=900, v=0.85, attack=0.01, release=0.9)
        sc.pluck(tb, NODES[4], 0.75, ring=2.2, pan=0.0)
        sc.pluck(tb + 0.004, NODES[0], 0.45, ring=2.2, pan=-0.2)


# ── the stomp score (10 Dec: "a more upbeat sound like Apple kinetic stomp typography") ──
#
# The whole film on one stomp-and-clap groove in D major, I V vi IV: a gang of feet on a wooden stage is the kick,
# a gang of hand claps the backbeat, a tambourine the eighths, a strummed guitar and a bright piano bouncing on the
# off-beats, a plucked bass, a glockenspiel for the five things. Every caption word lands on an eighth note
# (src/kit/beat.ts) and is a hit: where the groove has no stomp or clap there, a snap or a small clap marks it.

def stomp_bar(sc, t, style, v=1.0, first=True, last=False, bar_i=0):
    """one bar of the groove: anthem (stomp stomp clap), bounce, drive, peak, fast"""
    for k in range(16):
        ts = t + k * STEP
        if style == 'anthem':
            if k in (0, 2, 8, 10) and (k or first):
                sc.stomp(ts, v * (1.0 if k % 8 == 0 else 0.82))
            if k in (4, 12):
                sc.gclap(ts, v * 0.95)
            continue
        if style == 'bounce':
            if k in (0, 8) and (k or first):
                sc.stomp(ts, v)
            if k == 6 or (k == 14 and bar_i % 2 == 1 and not last):
                sc.stomp(ts, v * 0.62)
            if k in (4, 12):
                sc.gclap(ts, v * 0.95)
            if k in (2, 6, 10, 14):
                sc.tambo(ts, v * 0.5)
            continue
        if k % 4 == 0 and (k or first):
            sc.stomp(ts, v)
        if style in ('peak', 'fast') and k in (6, 14) and not (last and k == 14):
            sc.stomp(ts, v * 0.55)
        if k in (4, 12):
            sc.gclap(ts, v)
        if style == 'peak' and k == 15 and not last:
            sc.gclap(ts, v * 0.5, k=3)
        if style == 'fast' and k in (7, 15) and not last:
            sc.gclap(ts, v * 0.45, k=3)
        acc = 0.62 if k % 4 == 2 else (0.34 if k % 2 == 0 else 0.2)
        if style == 'drive' and k % 2 == 1:
            continue
        sc.tambo(ts, v * acc, hit=1.0 if (k % 4 == 2 and style != 'drive') else 0.0, pan=0.35 if k % 2 == 0 else -0.25)


def ubass_bar(sc, t, chord, style, v=1.0):
    root = UP[chord][0]
    if style == 'hold':
        sc.bass(t, root, BAR - 0.05, v * 0.85, bright=0.9)
    elif style == 'bounce':     # the root on the beat, its octave popping on the off-beat
        for k in range(0, 16, 2):
            on = k % 4 == 0
            sc.bass(t + k * STEP, root + (0 if on else 12), 0.22 if on else 0.11, v * (1.0 if on else 0.7), bright=1.1)
    elif style == 'drive':      # driving eighths, the fifth and the octave walking at the bar's end
        for k in range(0, 16, 2):
            m = root + {10: 7, 12: 12, 14: 7}.get(k, 0)
            sc.bass(t + k * STEP, m, 0.13, v * (1.0 if k % 4 == 0 else 0.8), bright=1.25)


def upiano_bar(sc, t, chord, style, v=1.0, bright=1.0):
    if style == 'hold':
        sc.piano_ch(t, chord, BAR * 0.9, v, bright)
    elif style == 'off':        # the upbeat bounce: a short chord on every off-beat
        for k in (2, 6, 10, 14):
            sc.piano_ch(t + k * STEP, chord, 0.15, v * (1.0 if k in (2, 10) else 0.86), bright)
    elif style == 'push':       # pop pushes: on one, the and of two, three and the and of four
        for k, d in ((0, 0.32), (6, 0.22), (8, 0.3), (14, 0.16)):
            sc.piano_ch(t + k * STEP, chord, d, v * (1.0 if k in (0, 8) else 0.85), bright)


def guitar_bar(sc, t, chord, style, v=1.0):
    if style == 'strum':        # down, down up, up down up
        for k, down in ((0, True), (4, True), (6, False), (10, False), (12, True), (14, False)):
            sc.guitar(t + k * STEP, chord, 0.45 if k in (0, 12) else 0.26, v * (1.0 if down else 0.68), down)
    elif style == 'chop':       # muted eighths
        for k in range(0, 16, 2):
            sc.guitar(t + k * STEP, chord, 0.14, v * (0.92 if k % 4 == 0 else 0.62), k % 4 == 0, mute=0.09)


def clap_roll(sc, t_end, beats=1.0, v=0.85):
    """claps that speed up into t_end: eighths, then sixteenths"""
    t0 = t_end - beats * BEAT
    t, k = t0, 0
    while t < t_end - 1e-6:
        f = (t - t0) / (t_end - t0)
        sc.gclap(t, v * (0.35 + 0.65 * f ** 1.4), k=3 if f < 0.5 else 5)
        t += STEP if f >= 0.5 else STEP * 2
        k += 1


def stomp_lift(sc, t, v=1.0, boom=-10.0):
    """a chapter starts: the gang stomps together with a crash, a boom under it"""
    sc.stomp(t, v, big=True)
    sc.gclap(t, 0.7 * v)
    sc.crash(t, 0.8 * v)
    sc.texture('boom', t, boom, 'start', fout=1.2, lp=2500)
    sc.hits.append((t, 'lift'))


def word_hits(sc, sync):
    """stomp typography: every caption word is a hit. On a stomp or a clap of the groove it needs nothing more; elsewhere
    a finger snap marks it (a small clap where the groove is loud), and the effects thin themselves around it"""
    words = sorted({round(float(e['t']), 3) for e in sync if e.get('kind') == 'word'})
    have = np.array(sorted(sc.kicks + sc.claps) or [-99.0])
    for t in words:
        if np.abs(have - t).min() < 0.03:
            sc.hits.append((t, 'word'))
            continue
        sc.snp(t, 0.85, pan=0.3 if int(round(t / STEP)) % 2 else -0.3)
        sc.gclap(t, 0.42, k=2)
        sc.hits.append((t, 'word'))


def arrange_stomp(sc, tl, sync):
    sec = section_map(tl)
    get = lambda k: sec.get(k)  # noqa: E731

    # open: the feet and the hands alone, stomp stomp clap; the five things ring on a glockenspiel as they appear;
    # a pad and the bass come in under the close-ups; "Scattered." is the whole gang at once; claps roll into the drop
    if get('open'):
        t0, t1 = get('open')
        bars = bars_of(t0, t1)
        prog = ['D', 'D', 'G', 'G', 'Bm', 'G', 'Asus4']
        scatter = next((e['t'] for e in sync if e['kind'] == 'impact' and t0 + 8 <= e['t'] < t1 - 2), t0 + 10.0)
        for i, tb in enumerate(bars):
            last = i == len(bars) - 1
            v = 0.62 + 0.06 * i
            if tb + BAR <= scatter - 0.1 or tb >= scatter:
                stomp_bar(sc, tb, 'anthem', v, first=not (abs(tb - scatter) < 1e-6), last=last)
            else:   # the bar that ends on the scatter: its last beat breathes
                for k in (0, 2, 4, 8):
                    (sc.stomp if k != 4 else sc.gclap)(tb + k * STEP, v)
            if i >= 2:
                sc.upad(tb, prog[i], BAR - (0.3 if last else 0), cut=500 + 260 * i, cut_to=700 + 300 * i,
                        v=0.22 + 0.07 * i, attack=1.0 if i == 2 else 0.25, release=0.25 if last else 0.6)
            if 3 <= i and not last:
                sc.bass(tb, UP[prog[i]][0], BAR - 0.05, 0.5, bright=0.7)
            if i >= 2:
                for k in (2, 6, 10, 14):
                    if tb + k * STEP < t1 - 0.5:
                        sc.tambo(tb + k * STEP, 0.3 + 0.05 * i)
        nodes = [e['t'] for e in sync if e['kind'] == 'node' and t0 <= e['t'] < t1 - 0.5]
        for k, tn in enumerate(sorted(nodes)):
            m = UP_NODES[k % len(UP_NODES)] + 12 * (k // len(UP_NODES))
            sc.glk(tn, m, 0.7, pan=[-0.35, 0.3, -0.15, 0.4, 0.0][k % 5])
        sc.stomp(scatter, 1.0, big=True)
        sc.gclap(scatter, 0.9, k=7)
        sc.crash(scatter, 0.55)
        sc.hits.append((scatter, 'scatter'))
        rise = t1 - 0.25
        sc.texture('riser', rise, -9, 'peak', cut=rise, fin=0.5, fout=0.012, hp=300)
        clap_roll(sc, rise, 4.0, 0.8)
        sc.stop(rise, t1)

    # title: the drop; the whole band, bouncing
    if get('title'):
        t0, t1 = get('title')
        bars = bars_of(t0, t1)
        sc.stomp(t0, 1.2, big=True)
        sc.gclap(t0, 0.9, k=7)
        sc.sub_drop(t0, 0.8)
        sc.crash(t0, 1.0)
        sc.texture('boom', t0, -5, 'start', fout=1.5)
        sc.hits.append((t0, 'drop'))
        for i, tb in enumerate(bars):
            ch = UP_LOOP[i % 4]
            stomp_bar(sc, tb, 'bounce', 0.95, first=i > 0, bar_i=i)
            ubass_bar(sc, tb, ch, 'bounce', 0.9)
            upiano_bar(sc, tb, ch, 'off', 0.9, 1.1)
            guitar_bar(sc, tb, ch, 'strum', 0.8)
            sc.upad(tb, ch, BAR, cut=2200, v=0.55)
        clap_roll(sc, t1, 1.0, 0.8)

    # app: the groove settles in, then drives; the last bar turns on Asus4
    if get('app'):
        t0, t1 = get('app')
        bars = bars_of(t0, t1)
        sc.crash(t0, 0.6)
        sc.hits.append((t0, 'section'))
        for i, tb in enumerate(bars):
            last = i == len(bars) - 1
            ch = 'Asus4' if last else UP_LOOP[i % 4]
            drive = i >= 4
            stomp_bar(sc, tb, 'drive' if drive else 'bounce', 0.95, bar_i=i, last=last)
            ubass_bar(sc, tb, ch, 'drive' if drive else 'bounce', 0.9)
            upiano_bar(sc, tb, ch, 'push' if drive else 'off', 0.85)
            guitar_bar(sc, tb, ch, 'chop' if drive else 'strum', 0.75)
            sc.upad(tb, ch, BAR, cut=1500, v=0.45)
            if i % 4 == 3 and not last:
                clap_roll(sc, tb + BAR, 0.5, 0.6)
        clap_roll(sc, t1, 1.0, 0.75)

    # relate: the turn; only the feet and the hands, G then Asus4 held, a swell into the features
    if get('relate'):
        t0, t1 = get('relate')
        sc.stomp(t0, 1.0, big=True)
        sc.crash(t0, 0.55)
        sc.texture('boom', t0, -12, 'start', fout=1.5, lp=1800)
        sc.hits.append((t0, 'turn'))
        for i, tb in enumerate(bars_of(t0, t1)):
            ch = ['G', 'Asus4'][i % 2]
            last = i == 1
            stomp_bar(sc, tb, 'anthem', 0.8, first=i > 0, last=last)
            sc.upad(tb, ch, BAR - (0.25 if last else 0), cut=2200, cut_to=3000 if last else 2200, v=0.7, attack=0.12,
                    release=0.2 if last else 0.8)
            sc.piano_ch(tb, ch, BAR * 0.9 - (0.25 if last else 0), 0.6, 0.9)
            sc.sub(tb, UP[ch][0], BAR - (0.3 if last else 0.05), 0.35)
        sc.texture('swell', t1, -8, 'peak', cut=t1, fin=0.3, fout=0.012)
        sc.stop(t1 - 0.25, t1)

    # the features: four chapters of five bars, each opening on the gang stomping together, each a layer richer
    for ci, fid in enumerate(FEATURES):
        if not get(fid):
            continue
        t0, t1 = get(fid)
        bars = bars_of(t0, t1)
        stomp_lift(sc, t0, 1.0, boom=-7 if ci == 0 else -11)
        for i, tb in enumerate(bars):
            ch = UP_CHAPTER[i % len(UP_CHAPTER)]
            last = i == len(bars) - 1
            style = ['bounce', 'bounce', 'drive', 'peak'][ci]
            stomp_bar(sc, tb, style, 0.95, first=i > 0, bar_i=i, last=last)
            ubass_bar(sc, tb, ch, 'drive' if ci >= 2 else 'bounce', 0.9)
            upiano_bar(sc, tb, ch, 'push' if ci == 2 else 'off', 0.82, 0.95 + 0.07 * ci)
            guitar_bar(sc, tb, ch, 'chop' if ci >= 2 else 'strum', 0.7 + 0.04 * ci)
            sc.upad(tb, ch, BAR, cut=1300 + 250 * ci, v=0.45 + 0.04 * ci)
            if ci in (1, 3):   # the glockenspiel climbs the chord on the off-beats
                tones = sorted(set(m % 12 for m in UP[ch][1]))
                for j, k in enumerate((2, 6, 10, 14)):
                    m = 74 + ((tones[j % len(tones)] - 2) % 12)
                    sc.glk(tb + k * STEP, m, 0.35 + 0.05 * ci, stem='lead', pan=0.4 if j % 2 else -0.4, ring=0.8)
        if fid != 'failures':
            clap_roll(sc, t1, 1.0 if ci < 2 else 1.5, 0.65 + 0.08 * ci)
        else:
            rise = t1 - 0.25
            sc.texture('riser', rise, -6, 'peak', cut=rise, fin=0.6, fout=0.012, hp=250)
            clap_roll(sc, rise, 4.0, 0.9)
            sc.stop(rise, t1)

    # graph: the peak; the glockenspiel plays the five things as one line over the whole band
    if get('graph'):
        t0, t1 = get('graph')
        bars = bars_of(t0, t1)
        sc.stomp(t0, 1.25, big=True)
        sc.gclap(t0, 1.0, k=7)
        sc.sub_drop(t0, 0.9)
        sc.crash(t0, 1.1)
        sc.texture('boom', t0, -4, 'start', fout=1.5)
        sc.hits.append((t0, 'peak'))
        prog = ['D', 'A', 'G']
        for i, tb in enumerate(bars):
            ch = prog[i % 3]
            stomp_bar(sc, tb, 'peak', 1.0, first=i > 0, bar_i=i, last=i == len(bars) - 1)
            ubass_bar(sc, tb, ch, 'drive', 1.0)
            upiano_bar(sc, tb, ch, 'off', 0.95, 1.2)
            guitar_bar(sc, tb, ch, 'strum', 0.85)
            sc.upad(tb, ch, BAR, cut=3400, v=0.7)
        line = [(0.0, UP_NODES[0]), (0.25, UP_NODES[1]), (0.5, UP_NODES[2]), (0.75, UP_NODES[3]), (1.0, UP_NODES[4]),
                (2.0, 86), (2.5, 85), (3.0, 81), (4.0, 86)]
        for dt, m in line:
            if t0 + dt < t1:
                sc.glk(t0 + dt, m, 0.85, stem='lead', ring=1.4)
        clap_roll(sc, t1, 1.0, 0.9)

    # montage: the fastest; stomps on every beat, claps doubling, a clap stutter at the end of every second bar
    if get('montage'):
        t0, t1 = get('montage')
        bars = bars_of(t0, t1)
        sc.crash(t0, 0.9)
        sc.stomp(t0, 1.1, big=True)
        sc.hits.append((t0, 'section'))
        for i, tb in enumerate(bars):
            last = i == len(bars) - 1
            ch = 'Asus4' if last else UP_LOOP[i % 4]
            stomp_bar(sc, tb, 'fast', 1.0, first=i > 0, bar_i=i, last=last)
            ubass_bar(sc, tb, ch, 'drive', 1.0)
            upiano_bar(sc, tb, ch, 'off', 0.88, 1.15)
            guitar_bar(sc, tb, ch, 'chop', 0.8)
            sc.upad(tb, ch, BAR, cut=2200, v=0.5)
            if i % 2 == 1 and not last:
                st = tb + 3 * BEAT
                for k in range(4):
                    sc.gclap(st + k * STEP, 0.35 + 0.12 * k, k=3)
        rise = t1 - 0.25
        sc.texture('riser', rise, -8, 'peak', cut=rise, fin=0.5, fout=0.012, hp=300)
        clap_roll(sc, rise, 2.0, 0.9)
        sc.stop(rise, t1)

    # end: the last stomp, the chord ringing; the feet and hands once more, quieter; the button: everyone at once on
    # D add9, the glockenspiel playing the five things, ringing into the fade
    if get('end'):
        t0, t1 = get('end')
        sc.stomp(t0, 1.2, big=True)
        sc.gclap(t0, 0.9, k=7)
        sc.sub_drop(t0, 0.7)
        sc.crash(t0, 0.9)
        sc.texture('boom', t0, -5, 'start', fout=2.0)
        sc.hits.append((t0, 'end'))
        sc.piano_ch(t0, 'D', 1.8, 0.9, 1.0)
        sc.guitar(t0, 'D', 1.6, 0.8, True)
        sc.upad(t0, 'D', BAR, cut=2400, cut_to=1800, v=0.75)
        sc.sub(t0, 38, 1.6, 0.6)
        own = [e['t'] for e in sync if e['kind'] in ('impact', 'drop') and t0 + BAR + BEAT <= e['t'] <= t1 - 2.0]
        tb = max(own) if own else float(sc.plan['music'].get('end_button') or 113.0)
        tb = round(tb / STEP) * STEP
        for b in bars_of(t0 + BAR, tb - 0.01):
            stomp_bar(sc, b, 'anthem', 0.55, last=True)
        sc.upad(t0 + BAR, 'G', tb - t0 - BAR, cut=1600, cut_to=2600, v=0.6, attack=0.3, release=0.12)
        sc.piano_ch(t0 + BAR, 'G', 1.7, 0.5, 0.8)
        for k, m in enumerate(UP_NODES[:4]):
            sc.glk(tb - 1.0 + k * 0.25, m, 0.45 + 0.04 * k, pan=[-0.35, 0.3, -0.15, 0.4][k])
        sc.texture('swell', tb, -10, 'peak', cut=tb, fout=0.02)
        tail = max(1.0, t1 - 0.9 - tb)
        sc.stomp(tb, 1.1, big=True)
        sc.gclap(tb, 0.9, k=7)
        sc.sub(tb, 38, min(1.4, tail), 0.6)
        sc.crash(tb, 0.6)
        sc.texture('boom', tb, -10, 'start', fout=1.2)
        sc.hits.append((tb, 'button'))
        sc.piano_ch(tb, 'Dadd9', tail, 0.85, 1.0)
        sc.guitar(tb, 'Dadd9', tail, 0.75, True)
        sc.upad(tb, 'Dadd9', tail, cut=2600, cut_to=900, v=0.75, attack=0.01, release=0.9)
        sc.glk(tb, UP_NODES[4], 0.75, ring=2.2)

    word_hits(sc, sync)


def duck_env(N, kicks, depth_db, release):
    """the sidechain as an envelope from the kick times: down within 4 ms of each kick, back over `release` s"""
    g = np.ones(N)
    floor = S.db(-depth_db)
    L = S.n(release)
    a = S.n(0.004)
    shape = np.concatenate([np.linspace(0, 1, a, endpoint=False), (1 - np.linspace(0, 1, L)) ** 2])  # 1 = down
    for t in kicks:
        i = S.n(t) - a
        j = min(N, i + len(shape))
        if j <= max(i, 0):
            continue
        seg = 1 - (1 - floor) * shape[max(0, -i): j - i]
        g[max(i, 0): j] = np.minimum(g[max(i, 0): j], seg)
    return g


def render(plan, sync=(), dur=None):
    """render every stem; returns (Score, timeline)"""
    tl = timeline()
    sc = Score(dur or float(tl['dur']), plan)
    style = plan.get('music', {}).get('style', 'synth')
    (arrange_stomp if style == 'stomp' else arrange)(sc, tl, list(sync))
    return sc, tl


def main():
    import soundfile as sf
    plan = json.load(open(os.path.join(AUDIO, 'plan.json')))
    sc, tl = render(plan)
    out = os.path.join(GEN, 'score')
    os.makedirs(out, exist_ok=True)
    gains = plan['music']['gains']
    for k, x in sc.st.items():
        y = x[: S.n(sc.dur)] * S.db(gains.get(k, 0))
        sf.write(os.path.join(out, f'{k}.wav'), y.astype(np.float32), SR, subtype='FLOAT')
        pk = np.abs(y).max()
        print(f'{k}: peak {S.todb(pk):.1f} dBFS, {S.lufs(y) if pk > 1e-6 else -70:.1f} LUFS')
    print(f'kicks {len(sc.kicks)}, hits {sc.hits}, stops {sc.stops}')


if __name__ == '__main__':
    main()
