import { useEffect, useState, type RefObject } from 'react';
import type { ProofFrame } from '@shared/proof';
import { bridge } from '@/lib/bridge';
import { useNearViewport } from '@/lib/view-hooks';

/**
 * Proof pictures, asked of the bridge once their card comes near the view and kept for a while: a
 * chat switched back to shows them at once, and a long chat never holds more than the last few.
 */
const KEEP = 24;
const kept = new Map<string, Promise<string | null>>();

function picture(sessionId: string, id: string): Promise<string | null> {
  const key = `${sessionId}/${id}`;
  const had = kept.get(key);
  kept.delete(key);
  const asked =
    had ??
    bridge.call('proof.image', { sessionId, id }).then(
      (r) => r?.data ?? null,
      () => {
        // Not an answer: asked again the next time the card is built.
        kept.delete(key);
        return null;
      },
    );
  kept.set(key, asked);
  if (kept.size > KEEP) kept.delete(kept.keys().next().value!);
  return asked;
}

/** A picture by its id (a recording's: its first frame): undefined until it is here, null when it is gone. */
export function usePicture(ref: RefObject<Element | null>, sessionId: string, id: string): string | null | undefined {
  const near = useNearViewport(ref, false, true);
  const [data, setData] = useState<string | null>();
  useEffect(() => {
    if (!near) return;
    let alive = true;
    void picture(sessionId, id).then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, [near, sessionId, id]);
  return data;
}

/** A recording's frames, asked when it is played. Null when it is gone. */
export const recordingFrames = (sessionId: string, id: string): Promise<ProofFrame[] | null> =>
  bridge.call('proof.recording', { sessionId, id }).then(
    (r) => (r?.frames.length ? r.frames : null),
    () => null,
  );
