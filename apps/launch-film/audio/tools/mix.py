"""The launch film's soundtrack in one command: score, effects from the scenes' sync files, mix and master.

    PY=/root/leonxlnx/earshot/.venv/bin/python
    $PY audio/tools/mix.py                  -> audio/out/mix.wav (48 kHz stereo, 24-bit, exactly the film's length)
                                               audio/out/mix.json (loudness, peaks, every effect placed or dropped)
                                               audio/out/cues.json (the effects as cues, for earshot timeline --cues)
    $PY audio/tools/mix.py --stems          also audio/out/stems/<stem>.wav at their place in the mix (pre-master)
    $PY audio/tools/mix.py --picture        also audio/out/mix.png: waveform over spectrogram (ffmpeg)

Light: about half a minute, no models, no lock needed (scripts/audio-mix.sh wraps it). It reads, every time:
src/timeline.json (sections), audio/plan.json (gains, sends, sidechain, the effects' rules and palette, the master)
and the sync files plan.json names (design/sync-story.json, design/sync-relate.json; a missing file is no effects).
A sync file is a list of {t, kind, about} (or {"events": [...]}); optional per event: x (0..1920, pans the effect),
gain (dB on top of the rule), sound (a palette name instead of the kind's own).

The chain: stems (score.py) at their gains -> the kick's sidechain written as an envelope -> one room (sends) and
the arp's ping-pong -> the music's stops (silence before a drop) -> effects levelled against the music where they
land -> the narration (plan.json voice, if on) with the rest ducked under it -> the sum, faded at the end and digital silence after silent_from -> gain to the loudness target -> a 4x
oversampled true-peak limiter -> checked again (BS.1770 integrated, true peak) and written.
"""
import argparse, json, os, subprocess, sys, time

import numpy as np
from scipy import signal

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import fx as FX  # noqa: E402
import score as SC  # noqa: E402
import synth as S  # noqa: E402

AUDIO = os.path.dirname(HERE)
FILM = os.path.dirname(AUDIO)
OUT = os.path.join(AUDIO, 'out')
SR = S.SR


# ── sync ──

def read_sync(plan, files=None):
    """every event of every sync file, fresh, with the file it came from; bad rows are reported and skipped"""
    events, notes = [], []
    for rel in files or plan['fx'].get('sync', []):
        path = rel if os.path.isabs(rel) else os.path.join(FILM, rel)
        if not os.path.exists(path):
            notes.append(f'{rel}: not there yet')
            continue
        try:
            data = json.load(open(path))
        except Exception as e:  # a file mid-write: say so, mix without it
            notes.append(f'{rel}: unreadable ({e})')
            continue
        rows = data if isinstance(data, list) else (data.get('events') or data.get('cues') or data.get('sync') or [])
        for k, e in enumerate(rows):
            try:
                t, kind = float(e['t']), str(e['kind'])
            except Exception:
                notes.append(f'{rel} row {k}: no t or kind')
                continue
            events.append({**e, 't': t, 'kind': kind, 'src': rel})
    events.sort(key=lambda e: e['t'])
    return events, notes


def section_of(tl, t):
    for s in tl['sections']:
        if s['t0'] <= t < s['t1']:
            return s['id']
    return None


def thin(events, plan, tl, kicks, hits, dur):
    """which effects play: known kinds only, inside the film, the kind's own gap, never on the score's own hits,
    then no two within thin.gap (the higher priority stays; on a tie the earlier)"""
    kinds, th = plan['fx']['kinds'], plan['fx']['thin']
    kick_arr = np.array(sorted(kicks)) if kicks else np.array([-99.0])
    hit_t = np.array([h[0] for h in hits]) if hits else np.array([-99.0])
    kept, dropped, last = [], [], {}
    run_t, run_i, cell_t, run_n = {}, {}, {}, {}
    fade0 = float(plan['master']['fade_out'][0])
    for e in events:
        k = kinds.get(e['kind'])
        why = None
        cells = k.get('cells') if k else None
        if cells and 0 <= e['t'] < fade0:
            # a burst of events of one kind (the cells of the mark lighting one after another) is a run: its first
            # event plays the kind's sound, the later ones a cell each, no closer than cells.every
            if e['t'] - run_t.get(e['kind'], -99) < cells['run']:
                run_t[e['kind']] = e['t']
                run_i[e['kind']] += 1
                if e['t'] - cell_t[e['kind']] < cells['every']:
                    dropped.append({**e, 'why': f"a cell within {cells['every']} s of the last"})
                else:
                    cell_t[e['kind']] = e['t']
                    run_n[e['kind']] += 1
                    kept.append({**e, 'cell': run_n[e['kind']]})
                continue
            run_t[e['kind']], run_i[e['kind']], cell_t[e['kind']], run_n[e['kind']] = e['t'], 0, e['t'], 0
        if k is None:
            why = 'unknown kind'
        elif not (0 <= e['t'] < dur - 0.6):
            why = 'outside the film'
        elif e['t'] >= fade0:
            why = 'in the closing fade'
        elif section_of(tl, e['t']) in k.get('skip_in', []):
            why = 'the score plays it'
        elif k.get('skip_near_score_hit') and np.abs(hit_t - e['t']).min() < th['score_hit']:
            why = 'on a hit of the score'
        elif k.get('skip_on_kick') and np.abs(kick_arr - e['t']).min() < th['kick']:
            why = 'on a kick'
        elif e['t'] - last.get(e['kind'], -99) < k['min_gap']:
            why = f"within {k['min_gap']} s of the last {e['kind']}"
        if why:
            dropped.append({**e, 'why': why})
            continue
        last[e['kind']] = e['t']
        kept.append(e)
    out = []
    for e in kept:
        pr = kinds[e['kind']]['priority']
        clash = [o for o in out if abs(o['t'] - e['t']) < th['gap']]
        if not clash:
            out.append(e)
        elif all(kinds[o['kind']]['priority'] < pr for o in clash):
            for o in clash:
                out.remove(o)
                dropped.append({**o, 'why': f"{e['kind']} at {e['t']:.3f} s is near and outranks it"})
            out.append(e)
        else:
            dropped.append({**e, 'why': f"an effect of higher or equal rank within {th['gap']} s"})
    return out, dropped


def bed_level(music, t, centre):
    """the music in the effect's own octave band: the median of its 50 ms levels over the second before t, as dB of
    mean square (None: next to nothing there, so the effect takes its quiet level)"""
    b, e = S.n(max(0.0, t - 1.0)), S.n(max(0.0, t))
    seg = music[b:e]
    w = S.n(0.05)
    k = len(seg) // w
    if k < 1:
        return None
    y = S.biquad(seg, 'bp', centre, 1.41)
    z = (y ** 2).sum(1)[: k * w].reshape(k, w).mean(1)
    lv = float(10 * np.log10(np.median(z) + 1e-24))
    return None if lv < -62 else lv


def place_fx(events, plan, pal, music, N, seed=5):
    import soundfile as sf
    kinds = plan['fx']['kinds']
    bus = np.zeros((N, 2))
    rng = np.random.default_rng(seed)
    turn, rows = {}, []
    files = {}
    for e in events:
        k = kinds[e['kind']]
        i = turn.get(e['kind'], 0)
        if not e.get('cell'):
            turn[e['kind']] = i + 1
        name = e.get('sound') if e.get('sound') in pal else k['sounds'][i % len(k['sounds'])]
        if e.get('cell'):
            c = k['cells']
            midi = c['pitched'][min(e['cell'] - 1, len(c['pitched']) - 1)]
            x = FX.cell(midi, seed=e['cell'])
            x = np.stack([x, x], 1) * S.db(-1.0) / np.abs(x).max()
            meta = FX.measure(x)
            name = f'cell {midi}'
            k = {**k, 'align': 'onset', 'offset_ms': 0, **{q: c[q] for q in ('bed_db', 'quiet_lufs', 'cap_dbfs')}}
        elif k.get('pitched'):
            midi = k['pitched'][i % len(k['pitched'])]
            x = FX.blip(midi)
            x = np.stack([x, x], 1) * S.db(-1.0) / np.abs(x).max()
            meta = FX.measure(x)
            name = f'blip {midi}'
        else:
            if name not in pal:
                continue
            if name not in files:
                y, _ = sf.read(os.path.join(AUDIO, pal[name]['file']), always_2d=True)
                files[name] = y if y.shape[1] == 2 else np.repeat(y, 2, 1)
            x, meta = files[name], pal[name]
        align = k.get('align', 'onset')
        start = e['t'] + float(k.get('offset_ms', 0)) / 1000 - (meta['peak_s'] if align == 'peak' else meta['onset_s'])
        if start < 0:   # a sound that would begin before the film begins at its onset instead, never cut into
            start = max(0.0, e['t'] - meta['onset_s'])
        band = meta.get('band') or FX.band_of(x)
        own = meta.get('band_l50') if meta.get('band_l50') is not None else FX.band_level(x, band)
        bed = bed_level(music, e['t'], band)
        g = (bed + k['bed_db'] - own) if bed is not None else (k['quiet_lufs'] - meta['l50'])
        g += float(e.get('gain', 0))
        g = min(g, k['cap_dbfs'] - meta['peak_db'])
        pan = (float(e['x']) / 1920 * 2 - 1) * 0.6 if 'x' in e else float(rng.uniform(-0.2, 0.2))
        a = (pan + 1) * np.pi / 4
        y = x * np.array([np.cos(a), np.sin(a)]) * np.sqrt(2)
        S.add(bus, y, start, S.db(g))
        rows.append({'t': round(e['t'], 3), 'kind': e['kind'], 'sound': name, 'start': round(start, 4),
                     'gain_db': round(g, 2), 'band_hz': band, 'bed_band_db': None if bed is None else round(bed, 1),
                     'capped': bool(g >= k['cap_dbfs'] - meta['peak_db'] - 1e-6),
                     'pan': round(pan, 2), 'src': e['src'], 'about': e.get('about', '')})
    return bus, rows


# ── the music bus ──

PRODUCE = {}


def produced_layers(sc, plan):
    """(stems to leave out, {group: layer}) from produce.py's chunks, per group (plan `produce`, `produce_beat`);
    a group that is off or misses a chunk of the current score plays its code layers, which PRODUCE says"""
    import produce as PR
    skip, out = [], {}
    for grp in PR.GROUPS:
        spec = plan.get(grp) or {}
        if not spec.get('enabled'):
            continue
        x = PR.layer_input(sc, plan, grp)
        rows = PR.plan_chunks(x, spec)
        y, lags = PR.assemble(x, spec, rows)
        if y is None:
            missing = sum(1 for r in rows if r['seg'] is not None and not os.path.exists(PR.path_of(r['key'])))
            PRODUCE[grp] = {'state': f'{missing} of {len(rows)} chunks missing: the code layers play '
                                     f'(run produce.py make --group {grp})'}
            continue
        mx = float(spec.get('mix', 1.0))
        PRODUCE[grp] = {'state': 'on', 'chunks': len(rows), 'lags_ms': lags, 'mix': mx}
        skip += spec['layers']
        out[grp] = mx * y + (1 - mx) * x
    return tuple(skip), out


def music_bus(sc, plan):
    m = plan['music']
    N = sc.N
    dry = {}
    room_in = np.zeros((N, 2))
    duck = m['duck']
    skip, made = produced_layers(sc, plan)
    for grp, y in made.items():
        d = duck['depth'].get(plan[grp].get('duck', ''))
        if d and sc.kicks:
            y = y * SC.duck_env(N, sc.kicks, d, duck['release'])[:, None]
        dry[{'produce': 'harm', 'produce_beat': 'beat'}[grp]] = y
        room_in += y * float(np.mean([m['sends'].get(k, 0) for k in plan[grp]['layers']]))
    for k, x in sc.st.items():
        if not np.any(x) or k in skip:
            continue
        y = x * S.db(m['gains'].get(k, 0))
        d = duck['depth'].get(k)
        if d and sc.kicks:
            y = y * SC.duck_env(N, sc.kicks, d, duck['release'])[:, None]
        if k == 'arp':
            y = y + 0.32 * S.pingpong(y, 0.375, fb=0.4, taps=5, lp=3200)
        if m.get('chorus', {}).get(k):
            y = S.chorus(y, m['chorus'][k])
        dry[k] = y
        room_in += y * m['sends'].get(k, 0)
    ir = S.room_ir(rt60=1.7, seed=11)
    room = S.convolve(S.biquad(S.biquad(room_in, 'hp', 180), 'lp', 7000), ir) * 0.9
    # the stops: everything but the risers and swells that lead into them goes quiet before a drop; the room comes
    # back over half a second after it, so the tail of what stood before the stop is not heard again
    g, gr = np.ones(N), np.ones(N)
    f = S.n(0.006)
    for t0, t1 in sc.stops:
        i, j = S.n(t0), S.n(t1)
        g[i:j] = 0
        g[i:i + f] = np.linspace(1, 0, f)
        gr[i:j] = 0
        gr[i:i + f] = np.minimum(gr[i:i + f], np.linspace(1, 0, f))
        r = S.n(0.5)
        gr[j:j + r] = np.minimum(gr[j:j + r], np.linspace(0, 1, min(r, N - j)))
    textures = dry.get('textures', np.zeros((N, 2)))
    bus = (sum(dry.values()) - textures) * g[:, None] + textures + room * gr[:, None]
    return bus * ride(sc, plan)[:, None], dry, room


def ride(sc, plan):
    """the music bus's level per section (plan music.section_db), with 40 ms ramps at each section's start"""
    rides = plan['music'].get('section_db', {})
    N = sc.N
    lv = np.zeros(N)
    secs = SC.timeline()['sections']
    for s in secs:
        lv[S.n(s['t0']): S.n(s['t1'])] = float(rides.get(s['id'], 0))
    if secs:
        lv[S.n(secs[-1]['t1']):] = float(rides.get(secs[-1]['id'], 0))
    w = S.n(0.04)
    lv = np.convolve(np.pad(lv, (w, w), mode='edge'), np.ones(w) / w, 'same')[w:-w]
    return S.db(lv)




def stop_gate(sc, plan):
    """the effects respect the score's stops too: from fx.stop_grace s into a stop to its end they are silent (the
    grace lets a tick placed just before the stop finish); a 6 ms fade in and out"""
    g = np.ones(sc.N)
    grace, f = float(plan['fx'].get('stop_grace', 0.05)), S.n(0.006)
    for t0, t1 in sc.stops:
        i, j = S.n(t0 + grace), S.n(t1)
        if j - i <= 2 * f:
            continue
        g[i:j] = 0
        g[i:i + f] = np.linspace(1, 0, f)
        g[j - f:j] = np.linspace(0, 1, f)
    return g


# ── voice ──

def voice_bus(plan, bed, N):
    """the narration (audio/tools/voice.py) over the bed: the bed ducks by duck_db while it speaks, and the voice is
    set over_db above the ducked bed, both measured (BS.1770) over the stretches where it speaks"""
    v = plan.get('voice') or {}
    if not v.get('enabled'):
        return None, None, {'state': 'off'}
    path = os.path.join(AUDIO, v['file'])
    if not os.path.exists(path):
        return None, None, {'state': f"on, but {v['file']} is not there (audio/tools/voice.py pick)"}
    import soundfile as sf
    if v.get('chain'):
        # the voice's own colour (plan.json voice.chain), by ffmpeg, before anything here measures it
        import io
        r = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-af', v['chain'], '-ar', str(SR), '-ac', '1',
                            '-c:a', 'pcm_f32le', '-f', 'wav', '-'], capture_output=True, check=True)
        x, sr = sf.read(io.BytesIO(r.stdout), dtype='float64')
    else:
        x, sr = sf.read(path, dtype='float64')
    if x.ndim > 1:
        x = x.mean(1)
    if sr != SR:
        return None, None, {'state': f'{v["file"]} is {sr} Hz, not {SR}'}
    x = np.pad(x, (0, max(0, N - len(x))))[:N]
    x = S.biquad(x, 'hp', v.get('hp', 90), 0.7)
    # where it speaks: 30 ms RMS over -45 dB of the voice's peak, held over short breaths, then smoothed so the bed
    # goes down in about 80 ms before a line and comes back over about 400 ms after it
    w = S.n(0.03)
    e = np.sqrt(np.convolve(x ** 2, np.ones(w) / w, 'same'))
    act = (e > np.abs(x).max() * S.db(-45)).astype(float)
    hold = S.n(v.get('hold', 0.35))
    act = np.convolve(act, np.ones(hold), 'same') > 0
    act = act.astype(float)
    fall, rise = S.n(0.08), S.n(0.4)
    env = np.convolve(act, np.ones(fall) / fall, 'same')
    env = np.maximum(env, signal.lfilter([1 - np.exp(-1 / rise)], [1, -np.exp(-1 / rise)], act))
    env = np.clip(env, 0, 1)
    duck = S.db(-v['duck_db'] * env)
    speaks = act > 0.5
    bed_l = S.lufs(bed[speaks] * duck[speaks][:, None])
    voice_l = S.lufs(x[speaks])
    g = bed_l + v['over_db'] - voice_l
    vo = S.pan2(x * S.db(g), 0.0) / np.sqrt(2)  # centre, the same level in both channels
    return vo, duck, {'state': 'on', 'file': v['file'], 'speaks_s': round(float(speaks.sum()) / SR, 1),
                      'bed_lufs_while_speaking': round(bed_l, 2), 'voice_gain_db': round(g, 2),
                      'duck_db': v['duck_db'], 'over_db': v['over_db']}


# ── master ──

def master(x, plan):
    ms = plan['master']
    N = S.n(ms['dur'])
    x = x[:N].copy()
    a = S.n(0.003)
    x[:a] *= np.linspace(0, 1, a)[:, None]   # the film starts from silence, never on a step
    f0, f1 = ms['fade_out']
    i0, i1 = S.n(f0), S.n(f1)
    x[i0:i1] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, i1 - i0)))[:, None]
    x[i1:] = 0
    x[S.n(ms['silent_from']):] = 0
    x = S.biquad(x, 'hp', 22, 0.6)          # nothing under the kick's fundamental that a speaker cannot use
    if ms.get('tilt'):
        x = S.biquad(x, 'highshelf', ms['tilt']['f'], 0.7, ms['tilt']['db'])
    gain = ms['lufs'] - S.lufs(x)
    report = {'passes': []}
    ceil = ms['ceiling']
    for _ in range(4):
        y, gmin = S.limit(x * S.db(gain), ceil)
        y[S.n(ms['silent_from']):] = 0
        L, tp = S.lufs(y), S.true_peak(y)
        report['passes'].append({'gain_db': round(gain, 2), 'lufs': round(L, 2), 'tp': round(tp, 2),
                                 'limiter_max_gr_db': round(-S.todb(gmin), 2)})
        if abs(L - ms['lufs']) <= 0.05 and tp <= ceil + 0.05:
            break
        gain += ms['lufs'] - L
        if tp > ceil + 0.05:
            ceil -= tp - ms['ceiling'] + 0.02
    return y, report


def ebur128(path):
    p = subprocess.run(['ffmpeg', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'],
                       capture_output=True, text=True)
    txt = p.stderr[p.stderr.rfind('Summary:'):]
    import re
    g = lambda pat: float(re.search(pat, txt).group(1)) if re.search(pat, txt) else None  # noqa: E731
    return {'I': g(r'I:\s+(-?[\d.]+) LUFS'), 'LRA': g(r'LRA:\s+(-?[\d.]+) LU'), 'TP': g(r'Peak:\s+(-?[\d.]+) dBFS')}


def picture(path, png):
    flt = ('[0:a]aformat=channel_layouts=stereo,showspectrumpic=s=1920x540:legend=1:scale=log:fscale=lin:'
           'color=intensity:start=0:stop=16000[s];'
           '[0:a]aformat=channel_layouts=mono,showwavespic=s=2040x200:colors=0xE8E6E0:scale=sqrt[w];'
           '[w]pad=2040:200:0:0:color=0x141414[wp];[wp][s]vstack=inputs=2:shortest=0[o]')
    # showspectrumpic adds its own legend margins: line the waveform up by padding it to the same width
    r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', path, '-filter_complex', flt.replace(
        '[wp][s]vstack=inputs=2:shortest=0[o]', '[s]scale=2040:-1[s2];[wp][s2]vstack=inputs=2[o]'),
        '-map', '[o]', '-frames:v', '1', png], capture_output=True, text=True)
    if r.returncode:
        print(r.stderr[-600:], file=sys.stderr)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--stems', action='store_true')
    ap.add_argument('--picture', action='store_true')
    ap.add_argument('--no-fx', action='store_true', help='the music alone (for checks)')
    ap.add_argument('--sync', default='', help='comma-separated sync files instead of plan.json fx.sync (tests)')
    a = ap.parse_args()
    t_start = time.time()
    import soundfile as sf
    plan = json.load(open(os.path.join(AUDIO, 'plan.json')))
    events, notes = read_sync(plan, [f for f in a.sync.split(',') if f] or None)
    sc, tl = SC.render(plan, events)
    dur = float(plan['master']['dur'])
    if abs(dur - float(tl['dur'])) > 1e-6:
        notes.append(f"plan master.dur {dur} differs from the timeline's {tl['dur']}: the timeline wins")
        dur = float(tl['dur'])
        plan['master']['dur'] = dur
    music, dry, room = music_bus(sc, plan)
    pal = FX.load(plan)
    kept, dropped = thin(events, plan, tl, sc.kicks, sc.hits, dur)
    fxbus, rows = place_fx([] if a.no_fx else kept, plan, pal, music, sc.N)
    if np.any(fxbus):
        fxbus = fxbus + 0.18 * S.convolve(S.biquad(fxbus, 'hp', 300), S.room_ir(rt60=1.2, seed=12))
        fxbus = fxbus * stop_gate(sc, plan)[:, None]
    mix = music + fxbus
    vo, duck, vrep = voice_bus(plan, mix, sc.N)
    if vo is not None:
        mix = mix * duck[:, None] + vo
    y, rep = master(mix, plan)
    os.makedirs(OUT, exist_ok=True)
    wav = os.path.join(OUT, 'mix.wav' if not a.no_fx else 'music.wav')
    part = wav + '.part'  # the render may be reading the old one: replace it in one step
    sf.write(part, y.astype(np.float32), SR, subtype='PCM_24', format='WAV')
    os.replace(part, wav)
    meas = ebur128(wav)
    tail = y[S.n(plan['master']['silent_from']):]
    report = {
        'file': os.path.relpath(wav, FILM), 'dur_s': len(y) / SR, 'samples': len(y), 'sr': SR,
        'target': {k: plan['master'][k] for k in ('lufs', 'true_peak', 'ceiling')},
        'measured_here': {'lufs': round(S.lufs(y), 2), 'true_peak_dbtp': round(S.true_peak(y), 2),
                          'sample_peak_dbfs': round(S.todb(np.abs(y).max()), 2),
                          'tail_silent': bool(not np.any(tail)), 'tail_s': len(tail) / SR},
        'ffmpeg_ebur128': meas, 'master_passes': rep['passes'],
        'score': {'kicks': len(sc.kicks), 'hits': sc.hits, 'stops': sc.stops,
                  'takes': {k: v[1] for k, v in sc.takes.items()}, 'produced': {k: dict(v) for k, v in PRODUCE.items()}},
        'sync': {'events': len(events), 'placed': len(rows), 'dropped': len(dropped), 'notes': notes},
        'voice': vrep,
        'effects': rows, 'dropped': [{k: d.get(k) for k in ('t', 'kind', 'src', 'why', 'about')} for d in dropped],
        'seconds': round(time.time() - t_start, 1),
    }
    name = 'mix' if not a.no_fx else 'music'
    json.dump(report, open(os.path.join(OUT, f'{name}.json'), 'w'), indent=1)
    cues = [{'t': r['t'], 'label': f"{r['kind']} {r['sound']}"} for r in rows]
    cues += [{'t': h[0], 'label': f'score {h[1]}'} for h in sc.hits]
    json.dump(sorted(cues, key=lambda c: c['t']), open(os.path.join(OUT, 'cues.json'), 'w'), indent=1)
    if a.stems:
        sd = os.path.join(OUT, 'stems')
        os.makedirs(sd, exist_ok=True)
        N = S.n(dur)
        for k, x in list(dry.items()) + [('room', room), ('fx', fxbus)] + ([('voice', vo)] if vo is not None else []):
            sf.write(os.path.join(sd, f'{k}.wav'), x[:N].astype(np.float32), SR, subtype='FLOAT')
    if a.picture:
        picture(wav, os.path.join(OUT, f'{name}.png'))
    print(f"{report['file']}: {report['dur_s']:.3f} s; {report['measured_here']['lufs']} LUFS, "
          f"{report['measured_here']['true_peak_dbtp']} dBTP here; ffmpeg I {meas['I']} LUFS, LRA {meas['LRA']} LU, "
          f"true peak {meas['TP']} dBFS; tail silent {report['measured_here']['tail_silent']}; "
          f"effects {len(rows)} placed, {len(dropped)} dropped of {len(events)}; {report['seconds']} s")
    print(f"  voice: {vrep['state']}" + (f", {vrep['voice_gain_db']} dB, bed {vrep['bed_lufs_while_speaking']} LUFS while it speaks" if vo is not None else ''))
    for nline in notes:
        print('  ' + nline)
    for grp, v in PRODUCE.items():
        print(f"  {grp}: {v['state']}")


if __name__ == '__main__':
    main()
