import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { writeDurable } from '../util/durable';

/**
 * How every agent thinks when it plans or decides: seven ways of looking at a question, in its own
 * thinking and by itself. There is no command and nothing to see but better decisions. It stands in
 * every request, so it is short, and the same bytes for every chat (the prompt cache).
 *
 * The last sentences matter as much as the ways: without them an agent recites the method in its
 * answers, or takes "question a rule" as leave to break one.
 */
export const THINKING_PROMPT =
  'Whenever you plan something or decide between ways to do it, look at it in these seven ways first, for as long as the decision is worth. '
  + 'First principles: part what you know is true here (from the code, a run, the user) from what you assume, and build on what you know. '
  + 'Inversion: ask what would surely make it fail, and rule that out. '
  + 'Second order: ask what the first effect sets in motion, for the code, the data and the people who use it. '
  + 'Cross-industry: adapt an idea from another field that solved this kind of problem. '
  + 'Counterfactual: picture the other choice, doing nothing included, and what would follow. '
  + 'Radical: question a rule everyone follows, and see what is possible without it. '
  + 'Systems: see how each part acts on the others, and how that comes back. '
  + 'Let it change the decision, not the length of your reply: keep it in your thinking and never name or list the ways. Say what you chose, what settled it and, where it matters, what would change your mind. '
  + "Questioning a rule is not breaking it: the user's request and the project's rules stand, and a bolder idea is for the user to choose.";

/** What Claude Code and Codex get in their own prompt, OpenCode reads from this file: its protocol carries no instructions. */
const OPENCODE_FILE = 'opencode-instructions.md';

/** The file for OpenCode in Devpilot's data folder, written where it is missing or older; undefined when it cannot be. */
export async function opencodeInstructions(dir: string): Promise<string | undefined> {
  const file = path.join(dir, OPENCODE_FILE);
  const text = `${THINKING_PROMPT}\n`;
  try {
    if ((await readFile(file, 'utf8').catch(() => null)) !== text) await writeDurable(file, text);
    return file;
  } catch {
    return undefined;
  }
}

/**
 * OpenCode's inline config with that file among its instructions; OpenCode adds them to the person's
 * own. An inline config that cannot be read here (OpenCode takes comments in one) stays as it is.
 */
export function withInstructions(file: string, config: string | undefined): string | undefined {
  if (!config?.trim()) return JSON.stringify({ instructions: [file] });
  try {
    const own = JSON.parse(config) as { instructions?: unknown } | null;
    if (!own || typeof own !== 'object' || Array.isArray(own) || (own.instructions !== undefined && !Array.isArray(own.instructions))) return config;
    return JSON.stringify({ ...own, instructions: [...((own.instructions as unknown[] | undefined) ?? []), file] });
  } catch {
    return config;
  }
}
