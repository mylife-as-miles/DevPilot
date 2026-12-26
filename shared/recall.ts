/**
 * Looking back: `/recall <topic>` has an agent look through the project's earlier chats, and `/learn`
 * has it find what the person keeps correcting there and propose a check or a skill for it
 * (`recall_chats`, `server/services/recall.ts`; `shared/project-checks.ts`, `shared/skill.ts`).
 *
 * An agent never reads another chat unasked: one of these two messages allows it, or the person's
 * answer to a prompt does.
 */

/** An earlier chat a `recall_chats` step told from (`ToolItem.past`). */
export interface PastChat {
  id: string;
  title: string;
}

const RECALL_ASK = "Look through this project's earlier chats (recall_chats) and tell me what was decided, what was tried and what is still open, each with the title of its chat. Change nothing yet. It is about: ";
const LEARN_ASK = "Look back over this project's earlier chats (recall_chats with corrections) for what I keep correcting. Take only what came up in at least two chats. For each, propose one thing: a check where a program can decide it (propose_check), else a skill for the way to do it (propose_skill). Three at most, the most frequent first. If nothing repeats, say so and propose nothing.";
const LEARN_TOPIC = ' Look mainly at: ';

/** What `/recall <topic>` sends, in the person's own name. */
export const recallRequest = (topic: string) => RECALL_ASK + topic.trim();
/** What `/learn [topic]` sends. */
export const learnRequest = (topic = '') => LEARN_ASK + (topic.trim() ? LEARN_TOPIC + topic.trim() : '');

/** Whether a message is one of the two: it allows its chat's agent to look. */
export const asksForPast = (text: string) => text.startsWith(RECALL_ASK) || text === LEARN_ASK || text.startsWith(LEARN_ASK + LEARN_TOPIC);
