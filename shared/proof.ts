/**
 * Proof: what an agent shows for its work, so a person reviews that and not the diff.
 *
 * Nothing here is the agent's word. A picture and a recording are taken by Devpilot from its own
 * Browser tab, a command's result is copied from the step that ran it; the agent only says what
 * each one shows. The one exception is a diagram, which the agent draws and which is said to be
 * drawn. A claim with nothing under it reads "No proof".
 */

import type { ToolItem } from './protocol';

export const PROOF_BOUNDS = {
  claims: 8,
  evidence: 6,
  /** Evidence of one call in all, over its claims: a proof travels whole with its chat. */
  total: 16,
  say: 240,
  caption: 160,
  mermaid: 6_000,
  /** Lines and characters kept of a command's output. */
  lines: 40,
  output: 4_000,
  /** A recording: its longest time, its frames, their width in pixels, all its bytes. */
  recordMs: 60_000,
  frames: 120,
  width: 960,
  recordBytes: 6_000_000,
} as const;

interface EvidenceBase {
  caption?: string;
  /** When it was taken, or when the command ended. */
  at: number;
}

/** A picture of the Browser tab. `id` fetches it (`proof.image`). */
export interface PictureEvidence extends EvidenceBase {
  kind: 'picture';
  id: string;
  /** The page's address without its query. */
  url?: string;
  width: number;
  height: number;
  /** Taken from a fresh load of the address, not of the tab: only where the window cannot take pictures (no desktop app). */
  fresh?: true;
}

/** What the Browser tab showed over a stretch of time, as frames. `id` fetches them (`proof.recording`). */
export interface RecordingEvidence extends EvidenceBase {
  kind: 'recording';
  id: string;
  url?: string;
  width: number;
  height: number;
  ms: number;
  frames: number;
}

/** A command the agent ran in this chat, with the result its step had. */
export interface CommandEvidence extends EvidenceBase {
  kind: 'command';
  command: string;
  /** The step it ran in. */
  stepId: string;
  /** Null when the step did not say. */
  exitCode: number | null;
  /** The step ended as failed, whatever its exit code says. */
  failed?: true;
  failing?: number;
  passing?: number;
  ms?: number;
  /** The useful part of its output. */
  output?: string;
}

/** The agent's own drawing (Mermaid): an explanation, never proof. */
export interface DiagramEvidence extends EvidenceBase {
  kind: 'diagram';
  mermaid: string;
}

export type ProofEvidence = PictureEvidence | RecordingEvidence | CommandEvidence | DiagramEvidence;

export interface ProofClaim {
  /** What works now, in a sentence. */
  say: string;
  evidence: ProofEvidence[];
}

/** On the agent's `show_proof` step (`ToolItem.proof`). */
export interface Proof {
  claims: ProofClaim[];
  at: number;
}

export interface ProofFrame {
  /** Milliseconds from the recording's start. */
  at: number;
  /** A data URL. */
  data: string;
}

/**
 * On a `browser.request` for a screenshot: one frame of a recording. The window answers with the
 * page as it is (`PROOF_BOUNDS.width` px at most) and shows nothing of it in its bar.
 */
export interface FrameRequest {
  frame?: true;
}

/** What the window answers where it cannot take a picture of a page at all (a plain browser). */
export const NO_PICTURES = 'Screenshots need the desktop app.';

/** Where nothing of the project lies: temporary folders by path or variable, a device, a stream. */
const TEMP = /^(?:\/(?:private\/)?(?:tmp|var\/tmp|var\/folders|dev)(?:\/|$)|\$\{?(?:env:)?(?:TMP|TEMP)|%(?:TMP|TEMP)|(?:.*[\\/])?appdata[\\/]local[\\/]temp(?:[\\/]|$)|\$null$|nul$|&)/i;
/** What a build or a package manager made. */
const MADE = /(?:^|[\\/])(?:dist|build|out|coverage|node_modules)(?:[\\/]|$)/i;
const counts = (target: string) => !TEMP.test(target) && !MADE.test(target);

/**
 * Shell commands that change files, as far as their words say: an edit in place, a patch, a git
 * command that moves the working tree, a formatter told to write. `fileCommand` and `sendsOut` know
 * the rest: files removed, moved, copied or written by name, output sent into a file. A script that
 * writes is not known by its command.
 */
const SHELL_EDITS = [
  /\b(?:sed|perl)\s+(?:-\S+\s+)*(?:-[a-zE]*i(?![a-z])|--in-place)/,
  /(?:^|[;&|(]|\s)patch\s+-/,
  /\bgit\s+(?:-C\s+\S+\s+)?(?:apply|am|checkout(?!\s+-b)|restore|reset|revert|merge|rebase|pull|cherry-pick|switch(?!\s+-c)|stash(?!\s+(?:list|show)))\b/,
  /\s--(?:write|fix)\b/,
];

/** Output sent into a file that is neither temporary nor made by a build. */
const sendsOut = (words: string): boolean =>
  [...words.matchAll(/(?:^|[^0-9&=<>-])>{1,2}\s*(""|[^\s;&|"']+)/g), ...words.matchAll(/\|\s*(?:tee|tee-object)\s+(?:-(?:a|append|filepath)\s+)*["']?([^\s;&|"'-][^\s;&|"']*)/gi)].some((m) => /^[\w./\\~$@{%"-]/.test(m[1]) && counts(m[1]));

const GONE = new Set(['rm', 'unlink', 'del', 'erase', 'ri', 'remove-item', 'mv', 'ren', 'rename', 'move', 'mi', 'move-item', 'rename-item', 'clear-content']);
const COPIED = new Set(['cp', 'copy', 'cpi', 'copy-item']);
const WRITTEN = new Set(['set-content', 'add-content', 'out-file', 'new-item', 'ni']);
/** What may stand before a command: it runs the command after it. */
const BEFORE = new Set(['sudo', 'env', 'command', 'exec', 'time', 'nohup', 'nice', 'xargs', 'then', 'do', 'else', 'if', '!']);

/** A command that removes, moves, copies or writes files by their names, of the project as far as those say. */
const fileCommand = (words: string): boolean =>
  words.split(/[;&|\n()]+|(?:^|\s)\{\s|\s\}/).some((part) => {
    const t = part.trim().split(/\s+/);
    let at = 0;
    let given = false;
    for (let wrapped = false; at < t.length; at++) {
      if (/^\w+=/.test(t[at]) || (wrapped && t[at].startsWith('-'))) continue;
      if (!BEFORE.has(t[at].toLowerCase())) break;
      wrapped = true;
      given ||= t[at].toLowerCase() === 'xargs';
    }
    const git = t[at]?.toLowerCase() === 'git';
    if (git) for (at++; t[at]?.startsWith('-'); at++) if (/^-[Cc]$/.test(t[at])) at++;
    const name = (t[at] ?? '').split(/[\\/]/).pop()!.replace(/\.exe$/i, '').toLowerCase();
    if (git && name !== 'rm' && name !== 'mv') return false;
    const rest = t.slice(at + 1);
    if (name === 'find') return (rest.includes('-delete') || /\s-exec(?:dir)?\s+(?:rm|mv)\s/.test(part)) && counts(rest.find((x) => !x.startsWith('-')) ?? '.');
    const gone = GONE.has(name);
    if (!gone && !COPIED.has(name) && !WRITTEN.has(name)) return false;
    const files: string[] = [];
    for (let i = 0; i < rest.length && !/[<>]/.test(rest[i]); i++) {
      if (/^-(?:ea|erroraction|encoding|value|filter|include|exclude)$/i.test(rest[i]) || (rest[i] === '-ItemType' && !/^d/i.test(rest[i + 1] ?? ''))) i++;
      else if (/^-itemtype$/i.test(rest[i])) return false;
      else if (!/^-|^\/[a-z]$/i.test(rest[i])) files.push(rest[i]);
    }
    if (gone) return given || files.some(counts);
    const target = COPIED.has(name) ? files[files.length - 1] : files[0];
    return !!target && counts(target);
  });

const QUOTED = `'([^']*)'|"((?:\\\\.|[^"\\\\])*)"`;
const SHELL = '(?:(?:ba|z|da|k)?sh|fish)';
/** What takes a script in quotes, and a shell that takes one from a here-document or a here-string. */
const GIVEN = new RegExp(
  `(^|[\\s;&|(/])(${SHELL}(?:\\s+-\\S+|\\s+pipefail)*\\s+-\\w*c|cmd(?:\\.exe)?(?:\\s+/\\w\\S*)+|(?:pwsh|powershell)(?:\\.exe)?(?:\\s+-(?!c)\\w+(?:\\s+(?!-)\\w+)?)*\\s+-c\\w*|eval|(?:npm|pnpm|yarn)\\s+exec(?:\\s+-(?!c)\\S+)*\\s+-c|npx\\s+-c|su(?:\\s+(?!-c)\\S+)*\\s+-c|ssh(?:\\s+-\\w(?:\\s+\\S+)?)*\\s+[^\\s'"-]\\S*)\\s+\\$?(?:${QUOTED})`,
  'gi',
);
const HERE = new RegExp(`(^|[\\s;&|(/])((?:${SHELL}|ssh\\s+\\S+)(?:\\s+-\\S*|\\s+pipefail)*)\\s*<<-?\\s*(["']?)(\\w+)\\3([^\\n]*)\\n([\\s\\S]*?)\\n\\s*\\4(?=\\s|$)`, 'g');
const STRING = new RegExp(`(^|[\\s;&|(/])(${SHELL}(?:\\s+-\\S+)*)\\s*<<<\\s*(?:${QUOTED})`, 'g');

/** The command with every script it gives to a shell standing open in its place: that is what runs. */
export function openScripts(command: string): string {
  const open = (by: string, script: string) =>
    `${/pipefail/.test(by) ? 'set -o pipefail; ' : ''}${/^\S*sh(?:\s+-\S+)*\s+-(?!-)\w*e/.test(by) ? 'set -e; ' : ''}( ${script} )`;
  const plain = (one?: string, two?: string) => one ?? (two ?? '').replace(/\\(["\\$`])/g, '$1');
  return command
    .replace(/\\\r?\n/g, ' ')
    .replace(HERE, (_all, front: string, by: string, _q, _end, rest: string, script: string) => `${front}${open(by, script)}${rest}`)
    .replace(STRING, (_all, front: string, by: string, one?: string, two?: string) => `${front}${open(by, plain(one, two))}`)
    .replace(GIVEN, (_all, front: string, by: string, one?: string, two?: string) => `${front}${open(by, plain(one, two))}`);
}

/**
 * The words of a command that are commands: a here-document and what stands in quotes are data, but
 * for a name (`"src/a.ts"`, also one with a blank in it), and a quote behind a backslash opens none.
 */
export const commandWords = (command: string): string =>
  openScripts(command)
    .replace(/<<-?\s*(["']?)(\w+)\1([^\n]*)\n[\s\S]*?(?:\n\s*\2(?=\s|$)|$)/g, '<<$2$3')
    .replace(/\\['"]|'[^']*'|"(?:\\.|[^"\\])*"/g, (quoted) => {
      if (quoted[0] === '\\') return '_';
      const word = quoted.slice(1, -1);
      if (/^[\w.$%~@:/\\{}+][\w.$%~@:/\\{}+=,-]*$/.test(word)) return word;
      return /[/\\]/.test(word) && /^[\w.$%~@:/\\{}][\w.$%~@:/\\{}+=,\- ]*$/.test(word) ? word.replace(/ /g, '_') : '""';
    });

/** Nearly every command has none of these: a chat of thousands of steps is read in one go when a proof comes on screen. */
const MAY_EDIT = />(?!&|\/dev\/)|sed|perl|patch|git|--write|--fix|tee|-delete|-(?:item|content)\b|out-file|\b(?:rm|mv|cp|unlink|del|erase|ri|ren|rename|move|mi|copy|cpi|ni)(?:\s|$)/i;

export const shellEdits = (command: string): boolean => {
  if (!MAY_EDIT.test(command)) return false;
  const words = commandWords(command.slice(0, 20_000));
  return SHELL_EDITS.some((re) => re.test(words)) || sendsOut(words) || fileCommand(words);
};

/**
 * When a step changed files: when it ended, or `Infinity` while it is still at it; undefined for a
 * step that changes none. One rule for the bridge (a result older than an edit is no proof) and the
 * card ("Files changed since").
 */
export function changedAt(item: Pick<ToolItem, 'kind' | 'status' | 'detail' | 'ts' | 'endedAt'>): number | undefined {
  const edit = item.kind === 'edit' || item.kind === 'write';
  if (!edit && !(item.kind === 'bash' && item.detail.command && shellEdits(item.detail.command))) return undefined;
  switch (item.status) {
    case 'done':
      return item.endedAt ?? item.ts;
    case 'pending':
    case 'running':
    case 'awaiting':
      return Infinity;
    // A shell command that failed or was stopped may have written before that; a refused edit wrote nothing.
    case 'error':
    case 'cancelled':
      return edit ? undefined : (item.endedAt ?? item.ts);
    default:
      return undefined;
  }
}

/** A command in one line, for a row that shows no more: its first line that is none of its comments. */
export function commandTitle(command: string): string {
  const lines = command.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  return lines.length > 1 ? `${lines[0]} …` : (lines[0] ?? command.trim());
}

/** Whether a claim stands on something Devpilot recorded: a drawing alone is not that. */
export const proven = (claim: ProofClaim): boolean => claim.evidence.some((e) => e.kind !== 'diagram');
