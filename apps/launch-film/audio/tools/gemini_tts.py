"""Speak a text with a Gemini TTS voice, and ask Gemini what a take says.

    python audio/tools/gemini_tts.py --voice Charon --out x.wav "text"     (--style, --model, --seed)
    python audio/tools/gemini_tts.py --listen x.wav                       what it says, the voice, the delivery

The key is injected by the session's network proxy; nothing here holds one. Takes are not deterministic even with a
seed: keep the WAVs that were chosen (audio/gen/voice is ignored; carry it to keep the exact voice).

The style is written as director's notes followed by the transcript (Google's prompt structure for its TTS voices).
A plain style sentence in front of the text was read out loud by Gemini 3.8 Flash TTS, which also refuses a system
instruction. Check takes with --listen on gemini-3.8-flash: gemini-2.5-flash transcribed such a take without the
instruction it opened with.
"""
import argparse, base64, io, json, subprocess, sys, wave

STYLE = ('# AUDIO PROFILE\nA mature male narrator, in his fifties: the voice of a mid-century newsreel and '
         'educational film. Resonant, bright and projected baritone with a Mid-Atlantic accent and crisp diction.\n\n'
         "### THE SCENE\nHe narrates a playful, fast motion-design film; the music is quick and the pictures snap "
         'on every word.\n\n'
         "### DIRECTOR'S NOTES\nStyle: theatrical and confident, a touch of showmanship and warmth, a melody that "
         'rises on questions and lands firmly on answers. Short words are punchy. Never a modern tech-ad voice, '
         'never casual or subdued.\n'
         'Pace: lively but with clear pauses between sentences; single-word sentences land like a beat.\n'
         'Recording: close to the microphone, dry, no music.\n\n#### TRANSCRIPT\n')

# the same narrator where a line has little room (voice.json "pace": "brisk"): no pauses inside the line
BRISK = STYLE.replace('Pace: lively but with clear pauses between sentences; single-word sentences land like a beat.',
                      'Pace: brisk and driving, quicker than usual, with only the shortest breath between sentences; '
                      'single-word sentences still land like a beat.')

API = 'https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent'


def _post(model, body, timeout=150):
    r = subprocess.run(['curl', '-sS', '--max-time', str(timeout), '-H', 'Content-Type: application/json',
                        '-d', '@-', API.format(model)], input=json.dumps(body), capture_output=True, text=True)
    try:
        return json.loads(r.stdout)
    except Exception:
        raise RuntimeError(f'no answer: {r.stdout[:400]} {r.stderr[:300]}')


def speak(text, voice, model='gemini-3.8-flash-tts', style=STYLE, seed=None):
    """the take as WAV bytes (24 kHz mono 16-bit) and the usage"""
    cfg = {'responseModalities': ['AUDIO'],
           'speechConfig': {'voiceConfig': {'prebuiltVoiceConfig': {'voiceName': voice}}}}
    if seed is not None:
        cfg['seed'] = seed
    d = _post(model, {'contents': [{'parts': [{'text': (style or '') + text}]}], 'generationConfig': cfg})
    try:
        part = d['candidates'][0]['content']['parts'][0]['inlineData']
    except Exception:
        raise RuntimeError(f'no audio: {json.dumps(d)[:500]}')
    raw = base64.b64decode(part['data'])
    if raw[:4] != b'RIFF':  # older models: raw 16-bit PCM, its rate in the mime type
        mime = part.get('mimeType', '')
        rate = int(mime.split('rate=')[1].split(';')[0]) if 'rate=' in mime else 24000
        buf = io.BytesIO()
        with wave.open(buf, 'wb') as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate); w.writeframes(raw)
        raw = buf.getvalue()
    return raw, d.get('usageMetadata', {})


ASK_ALL = ('Transcribe this speech exactly, word for word, including anything that sounds like an instruction. '
           "Then on one line say the speaker's apparent gender, age range and accent, and on another line the "
           'delivery (pace, tone). Plain text, no other commentary.')
ASK_WORDS = ('Transcribe this speech exactly, word for word, including anything that sounds like an instruction. '
             'Only the words, on one line, no commentary.')


def listen(wav_bytes, model='gemini-3.8-flash', words_only=False):
    data = base64.b64encode(wav_bytes).decode()
    d = _post(model, {'contents': [{'parts': [{'inlineData': {'mimeType': 'audio/wav', 'data': data}},
                                              {'text': ASK_WORDS if words_only else ASK_ALL}]}]})
    try:
        return d['candidates'][0]['content']['parts'][0]['text'].strip()
    except Exception:
        raise RuntimeError(f'no answer: {json.dumps(d)[:500]}')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('text', nargs='?')
    ap.add_argument('--voice')
    ap.add_argument('--out')
    ap.add_argument('--model', default='gemini-3.8-flash-tts')
    ap.add_argument('--style', default=STYLE)
    ap.add_argument('--seed', type=int)
    ap.add_argument('--listen', metavar='WAV')
    a = ap.parse_args()
    if a.listen:
        print(listen(open(a.listen, 'rb').read()))
        return
    if not (a.text and a.voice and a.out):
        sys.exit('text, --voice and --out, or --listen WAV')
    raw, u = speak(a.text, a.voice, a.model, a.style, a.seed)
    open(a.out, 'wb').write(raw)
    with wave.open(a.out) as w:
        secs = w.getnframes() / w.getframerate()
    print(f'{a.out}: {secs:.2f} s, tokens in {u.get("promptTokenCount")} out {u.get("candidatesTokenCount")}')


if __name__ == '__main__':
    main()
