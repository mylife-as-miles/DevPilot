import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { ProofFrame, RecordingEvidence } from '@shared/proof';
import { Icon } from '@/icons';
import { Modal, Slider } from '@/ui';
import { recordingFrames } from './pictures';
import { clock, holds, place } from './play';

/** A frame ready to be drawn: decoded before it is shown, so none flashes. */
const decoded = async (f: ProofFrame) => {
  const img = new Image();
  img.src = f.data;
  await img.decode().catch(() => {});
  return img;
};

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/**
 * A recording: its first picture until it is played, then its frames once, from a click, with the
 * place in it and its length under it. Frame by frame with the arrow keys on the scrubber. What
 * stood still is gone through quickly (`holds`); the clock tells the real time.
 */
export function Player({ sessionId, evidence: e, poster, label, large }: { sessionId: string; evidence: RecordingEvidence; poster: string | null | undefined; label: string; large?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const asked = useRef<Promise<ProofFrame[] | null>>(undefined);
  const [frames, setFrames] = useState<ProofFrame[] | null>();
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [larger, setLarger] = useState(false);
  /** The newest wish of what to show: a slower one before it is dropped. */
  const wish = useRef(0);

  const load = useCallback(() => {
    asked.current ??= recordingFrames(sessionId, e.id).then((f) => {
      setFrames(f);
      return f;
    });
    return asked.current;
  }, [sessionId, e.id]);

  const show = useCallback(async (all: ProofFrame[], i: number) => {
    const mine = ++wish.current;
    const img = await decoded(all[i]);
    const c = canvas.current;
    const g = c?.getContext('2d');
    if (mine !== wish.current || !c || !g || !img.naturalWidth) return;
    const p = place(img.naturalWidth, img.naturalHeight, c.width, c.height);
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(img, p.x, p.y, p.width, p.height);
    setDrawn(true);
  }, []);

  const from = useRef(0);
  from.current = at;
  useEffect(() => {
    if (!playing) return;
    let live = true;
    void (async () => {
      const all = await load();
      if (!all || !live) return void (live && setPlaying(false));
      let i = from.current >= all.length - 1 ? 0 : from.current;
      for (;;) {
        const began = performance.now();
        await show(all, i);
        if (!live) return;
        setAt(i);
        if (i >= all.length - 1) break;
        await wait(Math.max(0, holds(all[i].at, all[i + 1].at) - (performance.now() - began)));
        if (!live) return;
        i++;
      }
      setPlaying(false);
    })();
    return () => {
      live = false;
    };
  }, [playing, load, show]);

  // Leaving the view leaves nothing running.
  useEffect(() => () => void wish.current++, []);

  const scrub = (i: number) => {
    setPlaying(false);
    setAt(i);
    void load().then((all) => all && show(all, Math.min(i, all.length - 1)));
  };

  const gone = poster === null || frames === null;
  const last = (frames?.length ?? e.frames) - 1;
  const time = at >= last ? e.ms : (frames?.[at]?.at ?? (e.ms * at) / Math.max(1, last));
  const act = playing ? 'Pause' : 'Play';

  return (
    <div className="proof-player" data-large={large || undefined} style={large ? ({ '--ar': e.width / e.height } as CSSProperties) : undefined}>
      {gone ? (
        <div className="proof-shot proof-gone">Recording no longer kept</div>
      ) : (
        // The pointer's own way to the key under it, which the keyboard has.
        <div className="proof-shot" aria-hidden onClick={() => poster && setPlaying(!playing)}>
          {poster && <img src={poster} alt="" draggable={false} />}
          <canvas ref={canvas} width={e.width} height={e.height} hidden={!drawn} />
          {poster && !playing && !drawn && (
            <span className="proof-play">
              <span>
                <Icon name="play" size={16} />
              </span>
            </span>
          )}
        </div>
      )}
      {!gone && (
        <div className="proof-bar">
          <button type="button" className="icon-btn proof-key" aria-label={`${act} the recording: ${label}`} disabled={!poster} onClick={() => setPlaying(!playing)}>
            <Icon name={playing ? 'pause' : 'play'} size={13} />
          </button>
          <Slider className="proof-scrub" label="Place in the recording" value={at} min={0} max={last} step={1} onChange={scrub} />
          {/* A narrow player has room for one of the two: its length, then where it stands. */}
          <span className="num proof-clock" data-moved={at > 0 || playing || undefined}>
            <span>{clock(time)}</span>
            <i> / </i>
            <span>{clock(e.ms)}</span>
          </span>
        </div>
      )}
      {!gone && !large && (
        <button type="button" className="icon-btn proof-expand" aria-label={`Open larger: ${label}`} disabled={!poster} onClick={() => (setPlaying(false), setLarger(true))}>
          <Icon name="expand" size={13} />
        </button>
      )}
      {larger && (
        <Modal open onOpenChange={(o) => !o && setLarger(false)} title={label} bare className="proof-large" width="auto">
          <Player sessionId={sessionId} evidence={e} poster={poster} label={label} large />
          <button type="button" className="image-view-close" aria-label="Close" onClick={() => setLarger(false)}>
            <Icon name="x" size={14} />
          </button>
        </Modal>
      )}
    </div>
  );
}
