import { z } from 'zod';
import type { OwnTool } from './own-tools';

/**
 * `show_proof` and `record_proof`: what the agent shows for its work (`shared/proof.ts`). Devpilot
 * takes the pictures and copies the results itself (`server/services/proofs.ts`); the agent only
 * says what they show. `show_proof` is in every request, so its words are few; `record_proof`
 * waits behind the agent's tool search.
 */

export const PROOF_TOOLS: readonly OwnTool[] = [
  {
    name: 'show_proof',
    title: 'Show proof',
    description:
      'Shows the user proof of a change, as a card they review instead of the diff. Use it after a change that can be seen or run, before you say it is done: run it first, then show one or two claims, not a report. Devpilot takes the picture and copies the command\'s result itself. List a claim you could not prove with no evidence.',
    shape: {
      claims: z.array(
        z.object({
          say: z.string().describe('What works now, one sentence.'),
          evidence: z.array(
            z.object({
              kind: z.enum(['picture', 'recording', 'command', 'diagram']).describe('picture: the Browser tab now. recording: the last from record_proof. diagram: a drawing, not proof.'),
              command: z.string().optional().describe('command: one you already ran here, exactly.'),
              mermaid: z.string().optional(),
              caption: z.string().optional(),
            }),
          ),
        }),
      ),
    },
    readOnly: true,
    offered: () => true,
    describe: () => ({ kind: 'proof', title: 'Proof', detail: {} }),
  },
  {
    name: 'record_proof',
    title: 'Record the Browser tab',
    description:
      'Records what the Browser tab shows, as proof that something works in motion. Open the page, call this with "start", work the page with the browser tools as a user would, then call it with "stop" and show it with show_proof (evidence kind "recording"). At most a minute; it also ends with your turn. Keep it to the few steps that prove the claim.',
    shape: { action: z.enum(['start', 'stop']) },
    readOnly: true,
    hint: 'Devpilot proof: record the Browser tab',
    offered: () => true,
    describe: (input) => ({ kind: 'browser', title: (input as { action?: unknown } | undefined)?.action === 'stop' ? 'Stop recording' : 'Record the Browser tab', detail: {} }),
  },
];
