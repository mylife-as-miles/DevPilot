"""The narration: Gemini takes of each line of audio/voice.json, one picked per line, laid at the line's time.

    PY=/root/leonxlnx/earshot/.venv/bin/python
    $PY audio/tools/voice.py make --voice Charon   takes for every line not made yet: audio/gen/voice/<voice>/<id>-<k>.wav
    $PY audio/tools/voice.py pick                  one take per line -> audio/gen/voice/voice.wav (48 kHz mono, the
                                                   film's length) and audio/voice-picks.json (what was chosen, why)

pick, line by line in order: trim each take to its speech (silence under -40 dB of its peak; a take far longer
than its words is broken and left out), hear it (Gemini, cached in audio/gen/voice/<voice>/heard.json) until a take
says exactly the line's words, trying first the takes that fit as they are (the one nearest the takes' median length
first), then the shortest. The room a line has is voice.json's rule (about). A take longer than its room is played
faster, by up to `stretch` (ffmpeg atempo). Nothing is cut: a take that still does not fit is placed and the report
says by how much it runs over.

Light (no models here; Gemini does the speaking and hearing): the takes about 5 s a call, hearing about 4 s a take.
"""
import argparse, json, os, re, subprocess, sys, tempfile

import numpy as np
from scipy import signal

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gemini_tts as G  # noqa: E402

AUDIO = os.path.dirname(HERE)
GEN = os.path.join(AUDIO, 'gen', 'voice')
SR = 48000
DUR = 116.0


def load_cfg():
    return json.load(open(os.path.join(AUDIO, 'voice.json')))


def words(s):
    """letters only, for comparing what was said with what was asked: 'checkout.ts' and 'checkout dot T S' agree"""
    s = s.lower()
    s = re.sub(r'(?<=\w)\.(?=\w)', ' dot ', s)
    s = s.replace('4', ' four ')
    return re.sub(r'[^a-z]', '', s)


def make(cfg, voice, takes, only=None):
    d = os.path.join(GEN, voice.lower())
    os.makedirs(d, exist_ok=True)
    for ln in cfg['lines']:
        if only and ln['id'] not in only:
            continue
        # a brisk line gets its own takes beside the normal ones (<id>-b<k>.wav), in the same voice, quicker
        sets = [('', G.STYLE)] + ([('b', G.BRISK)] if ln.get('pace') == 'brisk' else [])
        for tag, style in sets:
          for k in range(ln.get('takes', takes)):
            out = os.path.join(d, f"{ln['id']}-{tag}{k}.wav")
            if os.path.exists(out):
                continue
            for attempt in range(3):
                try:
                    raw, u = G.speak(ln.get('sent', ln['text']), voice, cfg['model'], style=style, seed=1000 + k)
                    break
                except RuntimeError as e:
                    print(f"  {ln['id']}-{k}: {e}; again", file=sys.stderr)
            else:
                print(f"  {ln['id']}-{k}: no take", file=sys.stderr)
                continue
            open(out, 'wb').write(raw)
            print(f"{ln['id']}-{tag}{k}: {u.get('candidatesTokenCount')} tokens")


def read_take(path):
    import soundfile as sf
    x, sr = sf.read(path, dtype='float64')
    if x.ndim > 1:
        x = x.mean(1)
    if sr != SR:
        g = np.gcd(SR, sr)
        x = signal.resample_poly(x, SR // g, sr // g)
    return x


def trim(x, floor_db=-40.0, pre=0.04, post=0.12):
    w = int(SR * 0.02)
    e = np.sqrt(np.convolve(x ** 2, np.ones(w) / w, 'same'))
    on = np.where(e > e.max() * 10 ** (floor_db / 20))[0]
    if not len(on):
        return x[:0]
    i, j = max(0, on[0] - int(SR * pre)), min(len(x), on[-1] + int(SR * post))
    y = x[i:j].copy()
    a, b = int(SR * 0.005), int(SR * 0.03)
    y[:a] *= np.linspace(0, 1, a)
    y[-b:] *= np.linspace(1, 0, b)
    return y


def faster(x, f):
    """x played f times faster without changing its pitch (ffmpeg atempo)"""
    import soundfile as sf
    with tempfile.TemporaryDirectory() as t:
        a, b = os.path.join(t, 'a.wav'), os.path.join(t, 'b.wav')
        sf.write(a, x.astype(np.float32), SR, subtype='FLOAT')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', a, '-af', f'atempo={f:.4f}', '-c:a', 'pcm_f32le', b],
                       check=True)
        return sf.read(b, dtype='float64')[0]


def pick(cfg):
    import soundfile as sf
    voice = cfg['voice']
    if not voice:
        sys.exit('voice.json has no voice yet')
    d = os.path.join(GEN, voice.lower())
    heard_path = os.path.join(d, 'heard.json')
    heard = json.load(open(heard_path)) if os.path.exists(heard_path) else {}
    lines, ends = cfg['lines'], cfg['ends']
    out = np.zeros(int(SR * DUR))
    rows, prev_end = [], 0.0
    for i, ln in enumerate(lines):
        start = max(ln['at'] - cfg['lead'], prev_end + cfg['gap'])
        hard = min([DUR] + [e for e in ends if e > ln['at']])
        nxt = lines[i + 1]['at'] + lines[i + 1].get('drift', cfg['drift']) - cfg['gap'] if i + 1 < len(lines) else DUR
        limit = min(hard, nxt)
        room = limit - start
        n_words = len(ln['text'].split())
        takes = []
        for tag in [''] + (['b'] if ln.get('pace') == 'brisk' else []):
            for k in range(ln.get('takes', cfg['takes'])):
                p = os.path.join(d, f"{ln['id']}-{tag}{k}.wav")
                if os.path.exists(p):
                    x = trim(read_take(p))
                    dur = len(x) / SR
                    if 0 < dur <= 0.9 * n_words + 1.0:  # a take far longer than its words is a broken take
                        takes.append({'k': f'{tag}{k}', 'brisk': bool(tag), 'path': p, 'x': x, 'dur': dur})
        if not takes:
            rows.append({'id': ln['id'], 'at': ln['at'], 'note': 'no usable take'})
            print(f"{ln['id']:11s} no usable take")
            continue
        med = float(np.median([t['dur'] for t in takes]))
        # fits as it is first (the most typical of those), then the shortest
        # a normal take that fits before a brisk one that fits: the newsreel's pauses wherever there is room
        order = sorted(takes, key=lambda t: (0, t['brisk'], abs(t['dur'] - med)) if t['dur'] <= room else (1, 0, t['dur']))
        want = words(ln.get('sent', ln['text']))
        chosen = None
        for t in order:
            key = os.path.basename(t['path'])
            if key not in heard:
                try:
                    heard[key] = G.listen(open(t['path'], 'rb').read(), words_only=True)
                except RuntimeError as e:
                    heard[key] = f'(not heard: {e})'
                json.dump(heard, open(heard_path, 'w'), indent=1)
            t['heard'] = heard[key]
            if words(t['heard']) == want:
                chosen = t
                break
        exact = chosen is not None
        if not exact:  # no take heard as exactly the words: the closest, flagged
            import difflib
            chosen = max(order, key=lambda t: difflib.SequenceMatcher(None, words(t['heard']), want).ratio())
        x, dur, f = chosen['x'], chosen['dur'], 1.0
        if start < ln['at'] and start + dur <= min(limit, ln['at'] + dur):
            start = min(ln['at'], limit - dur)  # no earlier than it has to be
        if dur > room:
            f = min(cfg['stretch'], dur / room)
            x = faster(x, f)
            dur = len(x) / SR
        i0 = int(SR * start)
        seg = x[:max(0, len(out) - i0)]
        out[i0:i0 + len(seg)] += seg
        prev_end = start + dur
        rows.append({'id': ln['id'], 'text': ln['text'], 'at': ln['at'], 'start': round(start, 3),
                     'end': round(prev_end, 3), 'limit': round(limit, 3), 'take': os.path.basename(chosen['path']),
                     'faster': round(f, 3), 'over_s': round(max(0.0, prev_end - limit), 3),
                     'heard': chosen.get('heard'), 'exact': exact})
        flag = '' if exact else '  WORDS DIFFER'
        flag += f"  OVER {prev_end - limit:.2f} s" if prev_end > limit + 1e-3 else ''
        print(f"{ln['id']:11s} {start:7.2f}-{prev_end:6.2f} (line at {ln['at']:6.2f}, until {limit:6.2f}) "
              f"take {chosen['k']} x{f:.2f}{flag}")
    peak = np.abs(out).max()
    if peak > 0.98:
        out *= 0.98 / peak  # a float file; the mix sets the voice's level anyway
    os.makedirs(GEN, exist_ok=True)
    sf.write(os.path.join(GEN, 'voice.wav'), out.astype(np.float32), SR, subtype='FLOAT')
    json.dump({'voice': voice, 'model': cfg['model'], 'lines': rows}, open(os.path.join(AUDIO, 'voice-picks.json'), 'w'),
              indent=1)
    bad = [r['id'] for r in rows if not r.get('exact') or r.get('over_s')]
    print(f"{len(rows)} lines placed; {len(bad)} to look at: {', '.join(bad) or 'none'}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['make', 'pick'])
    ap.add_argument('--voice')
    ap.add_argument('--takes', type=int)
    ap.add_argument('--only', help='comma-separated line ids (make)')
    a = ap.parse_args()
    cfg = load_cfg()
    if a.voice:
        cfg['voice'] = a.voice
    if a.cmd == 'make':
        if not cfg['voice']:
            sys.exit('--voice, or a voice in voice.json')
        make(cfg, cfg['voice'], a.takes or cfg['takes'], set(a.only.split(',')) if a.only else None)
    else:
        pick(cfg)


if __name__ == '__main__':
    main()
