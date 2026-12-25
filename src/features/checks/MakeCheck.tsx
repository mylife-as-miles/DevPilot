import { useMemo, useState } from 'react';
import type { UserItem } from '@shared/protocol';
import { useTimeline } from '@/features/timeline/ctx';
import { mayCall } from '@/lib/remote';
import { sendMessage } from '@/state/actions';
import { useStore } from '@/state/store';
import { IconButton } from '@/ui';
import { cannotCheck, correctionIn, correctionMessage } from './make-check';

/** An act of the person's own message, beside copy: what was corrected there becomes a check. */
export function MakeCheck({ item }: { item: UserItem }) {
  const { sessionId } = useTimeline();
  // Asked on every write of the store by every message in view: the chat and the settings, never the words.
  // Not in a paired browser: it answers no proposals, so it would ask for a card it cannot use.
  const can = useStore((s) => {
    const chat = s.sessions[sessionId];
    return !!chat && !cannotCheck(chat, s.settings) && mayCall('checks.decide');
  });
  const words = useMemo(() => correctionIn(item), [item]);
  const [busy, setBusy] = useState(false);
  if (!can || !words) return null;
  return (
    <IconButton
      icon="check-square"
      label="Make it a check"
      size={14}
      tipSide="top"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void sendMessage(sessionId, correctionMessage(words)).finally(() => setBusy(false));
      }}
    />
  );
}
