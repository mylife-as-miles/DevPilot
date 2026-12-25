import { z } from 'zod';
import { CHECK_BOUNDS } from '../../shared/project-checks';
import type { OwnTool } from './own-tools';

/**
 * `propose_check`: the agent turns a correction into a check for the project (`shared/project-checks.ts`).
 * Devpilot tries it (it must catch the mistake and let the right way through) and shows it as a card;
 * the person decides. The call is answered at once and writes nothing (`ProjectChecks.propose`).
 */

const oneLine = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export const CHECK_TOOL_SPEC: OwnTool = {
  name: 'propose_check',
  title: 'Propose a check',
  // In every request of every chat: each sentence has to earn its place.
  description: `Propose a check for this project: Devpilot runs it over what agents write after every turn and sends back what breaks it. Use it once, after you fixed something the person corrected that an agent could do again. Never for a one-off wish or a matter of taste.
Take the strongest that fits: a type or a rule of a linter the project already uses, run as a command; else a ban, a regular expression no new line may match. Never a line of prose in a markdown file instead.
You get an answer at once. The person decides whether the project gets the check: do not wait, and do not write .devpilot/checks.json yourself.`,
  shape: {
    say: z.string().max(CHECK_BOUNDS.say).describe('What to do instead, in one sentence: the next agent that breaks it is told this.'),
    kind: z.enum(['ban', 'command']),
    pattern: z.string().max(CHECK_BOUNDS.pattern).optional().describe('ban: JavaScript regular expression, tried on one line at a time. Narrow: it must not catch correct code.'),
    ignore_case: z.boolean().optional(),
    files: z.array(z.string().max(CHECK_BOUNDS.glob)).max(CHECK_BOUNDS.globs).optional().describe('Globs from the project\'s root, like "src/**/*.{ts,tsx}".'),
    except: z.array(z.string().max(CHECK_BOUNDS.glob)).max(CHECK_BOUNDS.globs).optional().describe('ban: globs left out.'),
    bad: z.string().max(CHECK_BOUNDS.example).optional().describe('ban, required: the line that was wrong.'),
    good: z.string().max(CHECK_BOUNDS.example).optional().describe('ban: the line that is right and must pass.'),
    run: z.string().max(CHECK_BOUNDS.run).optional().describe('command: must exit 0.'),
  },
  readOnly: true,
  offered: (settings) => settings?.projectChecks !== false,
  describe: (input) => {
    const say = oneLine((input as { say?: unknown } | undefined)?.say, 200);
    return { kind: 'proposal', title: say ? `Check: ${say}` : 'Propose a check', detail: {} };
  },
};
