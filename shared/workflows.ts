/** Per-message Pstack workflows. The draft/queue carries a selector, never a provider prompt. */
export const WORKFLOWS = {
  standard: 'Standard',
  rigorous: 'Rigorous',
  autonomous: 'Autonomous',
  optimization: 'Optimization',
  verified: 'Verified Coding',
  review: 'Independent Review',
} as const;

/** Evidence bound to one submitted message. The proof concerns the Bend laws only. */
export interface CodingEvidence {
  status: 'pending' | 'interrupted' | 'passed' | 'failed' | 'unavailable';
  detail: string;
  lawsDigest?: string;
  snapshot?: string;
  checks: 'unverified' | 'passed' | 'failed';
  commands: number;
  accepted: boolean;
}

export type Workflow = keyof typeof WORKFLOWS;
export type AgentWorkflow = Exclude<Workflow, 'standard' | 'review'>;
export const WORKFLOW_COMMAND = 'poteto-mode';
export const WORKFLOW_USAGE = 'Use /poteto-mode [standard|rigorous|autonomous|optimization|verified|review] <task>';
export const REVIEW_FOCUS_LIMIT = 3000;

function route(task: string): Workflow {
  if (/^(?:(?:please|independently)\s+)*(?:review|audit|double[- ]check|verify independently|check independently|independent review)\b/i.test(task)) return 'review';
  if (/\b(?:optimi[sz](?:e|ing|ation)|benchmarks?|hill[- ]?climb(?:ing)?|latency|throughput|profil(?:e|ing)|performance|minimi[sz](?:e|ing)|maximi[sz](?:e|ing)|speed up|reduce (?:memory|runtime|cost|mass|weight|material))\b/i.test(task)) return 'optimization';
  if (/\b(?:autonomous(?:ly)?|unattended|end[- ]to[- ]end|until (?:the )?(?:tests?|checks?|build|it) (?:pass(?:es)?|succeed(?:s)?|works?))\b/i.test(task)) return 'autonomous';
  return 'rigorous';
}

export function parseWorkflow(text: string) {
  const prefix = /^\s*\/(?:pstack:)?poteto-mode(?:\s+|$)/i.exec(text);
  if (!prefix) return;
  const rest = text.slice(prefix[0].length);
  const token = /^\S+/.exec(rest)?.[0].toLowerCase();
  const explicit = token && Object.hasOwn(WORKFLOWS, token) ? token as Workflow : undefined;
  const task = explicit ? rest.slice(explicit.length).trimStart() : rest;
  return { mode: explicit ?? route(task), task, explicit };
}

/** Keep the entire draft, including newlines and the caret's trailing space, when switching. */
export function workflowDraft(mode: Workflow, text: string) {
  const task = parseWorkflow(text)?.task ?? text;
  return mode === 'standard' ? task : `/${WORKFLOW_COMMAND} ${mode} ${task}`;
}

export function workflowError(task: string) {
  if (!task.trim()) return WORKFLOW_USAGE;
  if (/^\/[^\s/]+(?:\s|$)/.test(task.trimStart())) return 'Choose a workflow for a task, or run the slash command on its own.';
}

/** Queued messages are delivered to the chat's agent. Only turn.check can start a review. */
export function queuedWorkflowError(request: NonNullable<ReturnType<typeof parseWorkflow>>) {
  return workflowError(request.task) ?? (request.mode === 'review'
    ? 'Start Independent Review in the composer of the chat with the finished changes.'
    : undefined);
}
