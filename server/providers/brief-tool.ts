import { z } from 'zod';
import type { OwnTool } from './own-tools';

/**
 * `propose_brief`: the agent's answer to `/brief <task>` (`shared/brief.ts`). Devpilot looks the files
 * up, adds what the project's memory holds and shows a card; the person starts the work from it. The
 * call is answered at once and writes nothing (`server/services/briefs.ts`).
 */

const said = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 200) : '');

export const BRIEF_TOOL_SPEC: OwnTool = {
  name: 'propose_brief',
  title: 'Propose a brief',
  // In every request of a Codex chat: each sentence has to earn its place.
  description: `Shows the user a brief for a task, only when they ask for one. Another agent does the task from it in a fresh chat, so it must stand on its own. First look through the project, its memory and code index where you have them. Name the few files to start with, not every file it touches. Then stop: the user starts it.`,
  shape: {
    title: z.string().describe('A few words.'),
    goal: z.string().describe('What is true once it is done, one or two sentences.'),
    read: z.array(z.object({ path: z.string(), why: z.string().optional() })).describe('Existing files or folders to start with, from the project\'s root, 12 at most.'),
    skip: z.array(z.string()).optional().describe('What it does not need, so nobody reads it.'),
    know: z.array(z.string()).optional().describe('Decisions, limits, dead ends.'),
    steps: z.array(z.string()).describe('In order, one sentence each, 10 at most.'),
    result: z.string().describe('What the user looks at to say it is done.'),
    check: z.string().optional().describe('One command that fails now and exits 0 once it is done.'),
  },
  readOnly: true,
  hint: 'Devpilot brief: write a brief for a task',
  offered: () => true,
  describe: (input) => {
    const title = said((input as { title?: unknown } | undefined)?.title);
    return { kind: 'proposal', title: title ? `Brief: ${title}` : 'Propose a brief', detail: {} };
  },
};
