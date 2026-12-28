"""When each word of the narration is said, for the picture: design/voice-words.json.

    PY=/root/leonxlnx/earshot/.venv/bin/python
    $PY audio/tools/word_times.py        reads audio/gen/voice/voice.wav and audio/voice-picks.json

The scenes slam a caption's words in as they are spoken (the kinetic open and title). A line's speech is split at its
pauses (under -32 dB of the line's peak for 90 ms or more) and matched to the line's phrases (split at , . ?); within a
phrase the words share its time by their syllables. An estimate, good to a syllable or so: Gemini gives no word
times, and a forced aligner is more than this needs.
"""
import json, os, re

import numpy as np
import soundfile as sf

HERE = os.path.dirname(os.path.abspath(__file__))
AUDIO = os.path.dirname(HERE)
FILM = os.path.dirname(AUDIO)


def syllables(w):
    w = re.sub(r'[^a-z0-9]', '', w.lower())
    if re.fullmatch(r'\d+', w):
        return len(w)
    n = len(re.findall(r'[aeiouy]+', w))
    if w.endswith('e') and not w.endswith(('le', 'ee')) and n > 1:
        n -= 1
    return max(1, n)


def main():
    picks = json.load(open(os.path.join(AUDIO, 'voice-picks.json')))
    cfg = {l['id']: l for l in json.load(open(os.path.join(AUDIO, 'voice.json')))['lines']}
    x, sr = sf.read(os.path.join(AUDIO, 'gen', 'voice', 'voice.wav'), dtype='float64')
    if x.ndim > 1:
        x = x.mean(1)
    hop = int(sr * 0.01)
    out = {}
    for p in picks['lines']:
        if 'start' not in p:
            continue
        # what was said: the words sent (a spelled-out name counts as the caption's word)
        said = cfg[p['id']].get('sent', p['text'])
        a, b = int(p['start'] * sr), int(p['end'] * sr)
        seg = x[a:b]
        n = len(seg) // hop
        env = np.sqrt(np.array([np.mean(seg[i * hop:(i + 1) * hop] ** 2) for i in range(n)]) + 1e-12)
        loud = env > env.max() * 10 ** (-32 / 20)
        # speech runs, with pauses of 90 ms or more between them
        runs, i = [], 0
        while i < n:
            if loud[i]:
                j = i
                while j < n and (loud[j] or (j + 9 < n and loud[j:j + 9].any())):
                    j += 1
                runs.append([i, j])
                i = j
            else:
                i += 1
        phrases = [ph.split() for ph in re.split(r'(?<=[,.?])\s+', said.strip()) if ph.split()]
        while len(runs) > len(phrases) and len(runs) > 1:  # merge across the shortest pause
            gaps = [runs[k + 1][0] - runs[k][1] for k in range(len(runs) - 1)]
            k = int(np.argmin(gaps))
            runs[k:k + 2] = [[runs[k][0], runs[k + 1][1]]]
        if len(runs) != len(phrases):
            runs = [[runs[0][0], runs[-1][1]]] if runs else [[0, n]]
            phrases = [said.split()]
        times = []
        for (r0, r1), words in zip(runs, phrases):
            syl = [syllables(w) for w in words]
            tot = sum(syl)
            acc = 0
            for w, s in zip(words, syl):
                times.append(round(p['start'] + (r0 + (r1 - r0) * acc / tot) * 0.01, 3))
                acc += s
        out[p['id']] = {'start': p['start'], 'end': p['end'], 'said': said, 'words': times}
    path = os.path.join(FILM, 'design', 'voice-words.json')
    with open(path, 'w') as f:
        f.write('{\n' + ',\n'.join(f'  {json.dumps(k)}: {json.dumps(v)}' for k, v in out.items()) + '\n}\n')
    print(f'{path}: {len(out)} lines')
    for k in ['open-1', 'open-2', 'open-5', 'title-2']:
        print(k, out[k]['said'], out[k]['words'])


if __name__ == '__main__':
    main()
