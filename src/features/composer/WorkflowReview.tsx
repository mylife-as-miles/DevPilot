import { useState } from 'react';
import type { ProviderId } from '@shared/protocol';
import { syntheticOf } from '@shared/synthetic';
import { REVIEW_FOCUS_LIMIT } from '@shared/workflows';
import { PROVIDER_NAME } from '@/art/Logo';
import { mayCall } from '@/lib/remote';
import { checkTurn } from '@/state/actions';
import { useStore } from '@/state/store';
import { Modal } from '@/ui';
import { canCheckWith, checkerOf } from '@/features/timeline/check-turn';

export interface ReviewRequest {
  sessionId: string;
  turnId: string;
  agent: ProviderId;
  focus: string;
}

/** Check only the most recent personal turn. Never give a review to the chat's writable agent. */
export function prepareReview(sessionId: string | null, focus: string, files: number): ReviewRequest | undefined {
  const { sessions, data, providers, toast } = useStore.getState();
  const refuse = (reason: string) => {
    toast(reason, 'error');
    return undefined;
  };
  if (!sessionId || !mayCall('turn.check')) return refuse('Start Independent Review in a chat with finished changes.');
  if (files) return refuse('Remove attachments to review the last turn. The reviewer only receives the changes and review focus.');
  if (focus.length > REVIEW_FOCUS_LIMIT) return refuse(`Keep the review focus within ${REVIEW_FOCUS_LIMIT} characters.`);
  const chat = sessions[sessionId];
  const agent = checkerOf(chat?.provider);
  if (!agent || !canCheckWith(providers[agent])) return refuse('Independent Review needs another signed-in agent for this chat.');
  if (['running', 'starting', 'awaiting'].includes(chat.status)) return refuse('Wait for the current turn to finish before reviewing it.');
  const d = data[sessionId];
  const turnId = d?.roots.findLast(id => {
    const item = d.items[id];
    return item?.type === 'user' && !item.steered && !item.until && item.state !== 'queued' && !syntheticOf(item);
  });
  if (!turnId) return refuse('Independent Review needs a finished turn with changes.');
  return { sessionId, turnId, agent, focus };
}

export function WorkflowReview({ request, onClose }: { request: ReviewRequest; onClose: (sent: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const { sessionId, agent, turnId, focus } = request;
  const start = async () => {
    if (busy) return;
    const now = prepareReview(sessionId, focus, 0);
    if (!now || now.turnId !== turnId || now.agent !== agent) {
      if (now) useStore.getState().toast('The conversation changed. Choose the review again.', 'error');
      return onClose(false);
    }
    setBusy(true);
    onClose(!!await checkTurn(sessionId, turnId, focus));
  };
  return (
    <Modal open title={`Review the last turn with ${PROVIDER_NAME[agent]}?`} width={420}
      description={agent === 'demo' ? 'Demo runs a scripted read-only review. It cannot verify real changes.'
        : 'A separate read-only agent will inspect the last turn’s changes. This uses the reviewer’s account and may consume credits.'}
      onOpenChange={open => { if (!open && !busy) onClose(false); }}
      footer={<>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => onClose(false)}>Cancel</button>
        <button type="button" className="btn" disabled={busy} onClick={() => void start()}>Start review</button>
      </>}>
      <p className="workflow-focus">{focus}</p>
    </Modal>
  );
}
