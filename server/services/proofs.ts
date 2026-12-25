/**
 * Proof (`shared/proof.ts`): the tools `show_proof` and `record_proof`, and where their pictures and
 * recordings lie.
 *
 * The rule is that no evidence is the agent's word:
 *   - a picture is taken here, of the page in front of the chat's Browser tab, when the tool is
 *     called, under the permission and the sign-in hold of `browser_screenshot`;
 *   - a recording is frames of that tab taken here between two calls of `record_proof`;
 *   - a command's result is copied from the step that ran it in this chat (`commandEvidence`). A
 *     command that never ran, still runs, ran where nobody saw its end, ran before a file changed or
 *     hides its own result (`pnpm build | tail -3` ends well whatever the build did) is refused in
 *     words, and then nothing of the call is shown. The command itself is the agent's choice, and the
 *     card shows it whole: a script it wrote to say "all good" is caught by reading it, not here;
 *   - a diagram is the agent's drawing, and the card says so.
 * The call names only what to take: an id, an exit code or an output passed in it is refused.
 *
 * Pictures lie under `<home>/proofs/<session>/` as `<id>.jpg`, recordings as `<id>.rec` (one line of
 * JSON, then the frames' bytes). A file is found only under the chat it was made in, so a fork's
 * card shows its pictures as gone. Bounded per chat, the oldest first; removed with the chat.
 */
import { randomUUID } from 'node:crypto';
import { rmSync, readdirSync } from 'node:fs';
import { lstat, mkdir, open, readdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { changedAt, commandTitle, commandWords, NO_PICTURES, PROOF_BOUNDS, proven, type CommandEvidence, type PictureEvidence, type Proof, type ProofClaim, type ProofFrame, type RecordingEvidence } from '../../shared/proof';
import type { BridgeEvent, TimelineItem, ToolItem } from '../../shared/protocol';
import type { App } from '../app';
import type { SessionRuntime } from '../core/runtime';
import { digest } from '../core/until';
import { bareUrl, browserActed, browserTabEnabled, mayPicture, pageInFront, permitPicture, takePicture } from '../providers/browser-tool';
import { ownToolById, ownToolByName, type OwnToolName } from '../providers/own-tools';
import { writeDurable } from '../util/durable';
import { imageSize } from './backdrop';
import { isLocalPage } from './capture';
import { BrowserCapturer, findBrowser, type Capturer } from './capture-browser';
import { repoRoot, runGit } from './git';
import { anyPageHeld } from './sign-ins';

type Answer = { ok: boolean; text: string };
const no = (text: string): Answer => ({ ok: false, text });

const HELD = 'The page in the Browser tab is held for a sign-in: no picture of it is taken until the user gives it back.';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** A command as it stands in an answer to the agent. */
const named = (command: string) => {
  const title = commandTitle(command);
  return `\`${title.length > 120 ? `${title.slice(0, 120)}…` : title}\``;
};

// ───────────────────────────────── a command's result ─────────────────────────────────

const sameText = (s: string) => s.replace(/\r\n/g, '\n').trim();

/** Print what they are told, or what a file holds: `echo "42 passed"` is the agent's word again. */
const PRINTS = new Set(['echo', 'printf', 'cat', 'type', 'head', 'tail', 'less', 'more', 'tac', 'nl', 'write-host', 'write-output', 'get-content']);
/** Test nothing and say nothing: a folder entered, a variable set, files cleared away before the test. */
const SILENT = new Set([
  ...['true', ':', 'cd', 'pushd', 'popd', 'sleep', 'exit', 'export', 'unset', 'set', 'setlocal', 'shopt', 'wait', 'clear', 'umask', 'ulimit', 'source', '.', 'activate', 'activate.ps1', 'activate.bat'],
  ...['mkdir', 'rm', 'touch', 'cp', 'mv', 'del', 'chmod', 'kill', 'pkill', 'killall', 'taskkill', 'set-location', 'push-location', 'pop-location', 'sl', 'start-sleep', 'clear-host', 'remove-item', 'copy-item', 'move-item', 'new-item'],
]);
/** PowerShell's way to set a variable of the environment, or one of its own settings. */
const SETS = /^\$(?:env:\w+|\w+preference)\s*=/i;
/** Run the command after them. */
const WRAPS = new Set(['env', 'command', 'builtin', 'exec', 'time', 'nohup', 'nice', 'sudo', 'timeout']);
/** A script given in the command, or by a here-document: it says what it was written to say. */
const INLINE = /(?:^|\s)(?:(?:node|bun|deno|tsx|ts-node)\s+(?:-\S+\s+)*(?:-p?e|-p|--eval|--print|eval)|(?:python[\d.]*|py)\s+(?:-\S+\s+)*-c|(?:ruby|perl)\s+(?:-\S+\s+)*-\w*e|php\s+(?:-\S+\s+)*-r|(?:pwsh|powershell)\s+(?:-\S+\s+)*-c\w*)(?=\s|$)|(?:^|\s)(?:node|bun|deno|tsx|ts-node|python[\d.]*|py|ruby|perl|php)\b[^\n]*<</i;

interface Shape {
  /** Nothing in it tests anything. */
  prints: boolean;
  /** Its exit code is not that of what it tests: something after a pipe, `;` or `||` decides it. */
  hidden: boolean;
  /** What stands behind the pipe only passes the end of the output on: the counts in it are still the test's. */
  passes: boolean;
  /** Part of its output is what the command was told to say. */
  says: boolean;
}

/** What a shell would make of a command, as far as its words say. Where they leave doubt, it hides its result. */
export function shapeOf(command: string): Shape {
  // The script given to a shell is the command.
  const words = commandWords(command)
    .replace(/(^|\s)#[^\n]*/g, '$1')
    .replace(/\d*>&\d*-?|&>{1,2}/g, ' > ');
  const pipefail = /\bset\s+(?:-\w+\s+)*-\w*o\s+pipefail\b/.test(words);
  const errexit = /(?:^|[;&|\n(])\s*set\s+-(?!-)\w*e/.test(words);
  const cells = words.split(/(&&|\|\||\|&|[;|&\n])/);
  const parts: { name: string; text: string; before: string }[] = [];
  let before = '';
  for (let i = 0; i < cells.length; i += 2) {
    // A blank line, or an operator before the line's end: the stronger of the two stands.
    const op = cells[i - 1] ?? '';
    if (op && (!before || op !== '\n')) before = op;
    const text = cells[i].replace(/^[({\s]+/, '').replace(/[)}\s]+$/, '');
    if (!text) continue;
    const tokens = text.split(/\s+/);
    let at = 0;
    for (let wrap = ''; at < tokens.length; at++) {
      const t = tokens[at];
      if (/^\w+=/.test(t) || (wrap && t.startsWith('-')) || (wrap === 'timeout' && /^\d/.test(t))) continue;
      if (!WRAPS.has(t.toLowerCase())) break;
      wrap = t.toLowerCase();
    }
    const name = (tokens[at] ?? '').split(/[\\/]/).pop()!.replace(/\.exe$/i, '').toLowerCase();
    parts.push({ name, text: tokens.slice(at).join(' '), before });
    before = '';
  }
  const quiet = (p: (typeof parts)[number]) => !p.name || PRINTS.has(p.name) || SILENT.has(p.name) || SETS.test(p.text);
  // The first thing that tests: what comes before it changes nothing about its result.
  const first = parts.findIndex((p) => !quiet(p));
  const after = first < 0 ? [] : parts.slice(first + 1);
  const piped = (p: (typeof parts)[number]) => p.before === '|' || p.before === '|&';
  // `; exit $?` and its kin hand the test's own result on.
  const end = after[after.length - 1];
  const handed = end?.name === 'exit' && !piped(end) && (/^exit\s+\$\{?\??$/.test(end.text) ? after.length === 1 : /^exit\s+\$(?:lastexitcode|\{pipestatus\[[01]\]?\}?)$/i.test(end.text) && after.slice(0, -1).every(piped));
  const covered = (op: string) => op === '&&' || (errexit && (op === ';' || op === '\n')) || (pipefail && (op === '|' || op === '|&'));
  // Sent to the background, turned round, or perhaps never reached: `true || npm test`, `exit 0; npm test`.
  const lost = /&\s*$/.test(words) || parts.some((p, i) => p.name === '!' || (i <= first && (i === first ? p.before === '||' : p.name === 'exit' && p.before !== '||')));
  const hidden = lost || (!handed && after.some((p) => !covered(p.before)));
  const passesOn = (p: (typeof parts)[number]) =>
    p.name === 'tee' || p.name === 'tee-object' || p.name === 'out-string' || p.name === 'out-host' || (/^(?:tail|cat)$/.test(p.name) && p.text.split(/\s+/).slice(1).every((t) => /^[-+\d]/.test(t))) || /^(?:select|select-object)\s+-last\s+\d+$/i.test(p.text);
  const filters = (p: (typeof parts)[number]) => piped(p) && passesOn(p);
  return {
    prints: first < 0,
    hidden,
    passes: hidden && !lost && after.every(filters),
    says: parts.some((p, i) => (PRINTS.has(p.name) && !(i > first && filters(p))) || INLINE.test(p.text)),
  };
}

/**
 * The step of this chat that ran `command`, the newest first; one the person refused never ran. An
 * old step holds only the beginning of a long command, so such a one is read whole before it counts.
 */
function findRun(items: readonly TimelineItem[], command: string, whole: (item: ToolItem) => ToolItem): ToolItem | undefined {
  const wanted = sameText(command);
  const head = wanted.slice(0, 200);
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.type !== 'tool' || it.kind !== 'bash' || it.status === 'denied' || !it.detail.command) continue;
    const held = sameText(it.detail.command);
    if (held !== wanted && !(held.length > 200 && held.startsWith(head))) continue;
    const step = whole(it);
    if (sameText(step.detail.command ?? '') === wanted) return step;
  }
  return undefined;
}

/** The names of files this chat's steps changed so late that a result from before says nothing about them. */
function editedSince(items: readonly TimelineItem[], late: (at: number, it: ToolItem) => boolean): string[] {
  const names = new Set<string>();
  for (const it of items) {
    if (it.type !== 'tool') continue;
    const at = changedAt(it);
    if (at === undefined || !late(at, it)) continue;
    const paths = it.result?.diff?.map((d) => d.path) ?? [];
    if (!paths.length && it.detail.path) paths.push(it.detail.path);
    for (const p of paths.length ? paths : ['a shell command changed files']) names.add(p.split(/[\\/]/).pop() || p);
  }
  return [...names];
}

const SOURCE = /\.(?:[cm]?[jt]sx?|css|s[ac]ss|less|html?|vue|svelte|astro|py|rb|go|rs|java|kts?|swift|dart|c|cc|cpp|h|hpp|m|cs|fs|php|ex|exs|erl|lua|r|sql|sh|ps1|toml|ya?ml)$/i;
const LOOK_AT = 400;

/**
 * Source files of the chat's folder written or moved after `since`, by any hand: an edit no step shows
 * (a script that writes, the person's editor, another chat). Read from git's list of changed files and
 * their times; a folder that is no repository, or a look that takes too long, says nothing. Nor does a
 * file that is gone: nothing tells when it went (its folder's time moves with every build beside it),
 * and a step that removed it is known by its command.
 */
export async function writtenSince(cwd: string, since: number): Promise<string[]> {
  const root = await repoRoot(cwd, 2000);
  if (!root) return [];
  const ask = (untracked: 'all' | 'normal') => runGit(root, ['status', '--porcelain=v1', '-z', `--untracked-files=${untracked}`], { timeoutMs: 3000, maxBytes: 1_000_000 });
  // The files of a new folder by their names; a folder too full for that (packages nobody ignores) by its own.
  let r = await ask('all');
  if (r.code !== 0 || r.truncated) r = await ask('normal');
  if (r.code !== 0) return [];
  const files: { name: string; moved: boolean }[] = [];
  const cells = r.stdout.split('\0');
  for (let i = 0; i < cells.length; i++) {
    const moved = /^(?:R|C|.R|.C)/.test(cells[i].slice(0, 2));
    if (SOURCE.test(cells[i])) files.push({ name: cells[i].slice(3), moved });
    // The name it had before stands in a cell of its own.
    if (moved) i++;
  }
  const seen = files.slice(0, LOOK_AT);
  const late = await Promise.all(
    seen.map(async (f) => {
      const st = await lstat(path.join(root, f.name)).catch(() => null);
      // A move changes no file's own time of writing.
      return !!st && (f.moved ? Math.max(st.mtimeMs, st.ctimeMs) : st.mtimeMs) > since;
    }),
  );
  return seen.filter((_, i) => late[i]).map((f) => f.name.split('/').pop()!);
}

const list = (names: string[]) => `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`;

/** The result of a command this chat ran, copied from its step; or why it is no proof. */
export async function commandEvidence(
  items: readonly TimelineItem[],
  command: string,
  o: { whole: (item: ToolItem) => ToolItem; written: (since: number) => Promise<string[]> },
): Promise<{ evidence: CommandEvidence } | { error: string }> {
  const name = named(sameText(command));
  const shape = shapeOf(command);
  if (shape.prints) return { error: `${name} only prints what it is told, so it proves nothing. Name a command that tests the change.` };
  const run = findRun(items, command, o.whole);
  if (!run) return { error: `${name} was not run in this chat. Run it first, then show it: the command must be the same, word for word.` };
  if (run.detail.background || run.task) {
    return run.task?.state === 'running'
      ? { error: `${name} runs in the background and has not ended, so it has no result to show. Show a picture of what it serves, or a command that ends.` }
      : { error: `${name} ran in the background, where Devpilot does not see its result. Run it in the foreground, then show it.` };
  }
  if (run.status === 'pending' || run.status === 'running' || run.status === 'awaiting') return { error: `${name} has not ended. Wait for its result, then show it.` };
  if (run.status === 'cancelled' || run.result?.interrupted) return { error: `${name} was stopped before it ended, so it has no result. Run it again, then show it.` };
  const ended = run.endedAt ?? run.ts;
  // An edit the agent called just before the command, in one message, may end after the command's
  // step was made and still come first: its end decides. One of another agent's truly runs beside it.
  const edited = editedSince(items, (at, it) => it.id !== run.id && (at > ended || it.ts > run.ts || (it.parentId !== run.parentId && at > run.ts)));
  const late = edited.length ? edited : await o.written(ended + 250);
  if (late.length) return { error: `Files changed after ${name} ran (${list(late)}), so its result is out of date. Run it again, then show it.` };

  const r = run.result;
  const out = [r?.text, r?.stderr].filter((t, i, all) => t?.trim() && all.indexOf(t) === i).join('\n') || run.output || '';
  const d = digest(out);
  const failed = run.status === 'error' || !!r?.isError || !!r?.exitCode;
  const { failing } = d;
  // A count the command was told to print is no count.
  const passing = shape.says ? undefined : d.passing;
  if (shape.hidden && !failed && !(shape.passes && (failing || passing)))
    return { error: `${name} hides its own result: what stands after \`|\`, \`;\` or \`||\` (or a \`!\`, or a \`&\` at the end) decides how it ends, whatever the test did. Run the test alone, then show it.` };
  const lines = d.text.split('\n');
  const text = (lines.length > PROOF_BOUNDS.lines ? [...lines.slice(0, PROOF_BOUNDS.lines - 13), '…', ...lines.slice(-12)] : lines).join('\n').slice(0, PROOF_BOUNDS.output);
  const ms = ended - run.ts - (run.waitedMs ?? 0);
  return {
    evidence: {
      kind: 'command',
      command: sameText(run.detail.command ?? command).slice(0, 1000),
      stepId: run.id,
      exitCode: typeof r?.exitCode === 'number' && !(shape.hidden && !r.exitCode) ? r.exitCode : null,
      ...(failed ? { failed: true as const } : {}),
      ...(failing !== undefined && { failing }),
      ...(passing !== undefined && { passing }),
      ...(ms > 0 && { ms }),
      ...(text && { output: text }),
      at: ended,
    },
  };
}

// ───────────────────────────────── the call's words ─────────────────────────────────

export type Asked = { say: string; evidence: { kind: 'picture' | 'recording' | 'command' | 'diagram'; command?: string; mermaid?: string; caption?: string }[] };

const KEYS = new Set(['kind', 'command', 'mermaid', 'caption']);
const line = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** What the call asks for, or what is wrong with it. Everything in it is untrusted; nothing it says about a result counts. */
export function readClaims(input: unknown): { claims: Asked[] } | { error: string } {
  const raw = (input as { claims?: unknown } | undefined)?.claims;
  if (!Array.isArray(raw) || !raw.length) return { error: 'Give at least one claim in `claims`, each with `say` and `evidence`.' };
  if (raw.length > PROOF_BOUNDS.claims) return { error: `At most ${PROOF_BOUNDS.claims} claims. One or two are enough.` };
  const claims: Asked[] = [];
  let total = 0;
  for (const c of raw as { say?: unknown; evidence?: unknown }[]) {
    const say = line(c?.say, PROOF_BOUNDS.say);
    if (!say) return { error: 'Each claim says in `say` what works now, in one sentence.' };
    const evidence = c.evidence === undefined ? [] : c.evidence;
    if (!Array.isArray(evidence)) return { error: '`evidence` is a list; an empty one says the claim has no proof.' };
    if (evidence.length > PROOF_BOUNDS.evidence) return { error: `At most ${PROOF_BOUNDS.evidence} pieces of evidence for a claim.` };
    total += evidence.length;
    const asked: Asked['evidence'] = [];
    for (const e of evidence as Record<string, unknown>[]) {
      const kind = e?.kind;
      if (kind !== 'picture' && kind !== 'recording' && kind !== 'command' && kind !== 'diagram') return { error: '`kind` is "picture", "recording", "command" or "diagram".' };
      const extra = Object.keys(e).filter((k) => !KEYS.has(k));
      if (extra.length) return { error: `Evidence takes no \`${line(extra[0], 40)}\`: Devpilot takes the picture and copies the command's result itself.` };
      const caption = line(e.caption, PROOF_BOUNDS.caption);
      if (kind === 'command') {
        if (typeof e.command !== 'string' || !e.command.trim()) return { error: 'Give the command you ran in `command`.' };
        if (e.command.length > 20_000) return { error: 'That command is too long.' };
      }
      if (kind === 'diagram') {
        if (typeof e.mermaid !== 'string' || !e.mermaid.trim()) return { error: 'Give the drawing in `mermaid`.' };
        if (e.mermaid.length > PROOF_BOUNDS.mermaid) return { error: `The diagram is longer than ${PROOF_BOUNDS.mermaid} characters. Draw less.` };
      }
      asked.push({ kind, ...(kind === 'command' && { command: e.command as string }), ...(kind === 'diagram' && { mermaid: (e.mermaid as string).trim() }), ...(caption && { caption }) });
    }
    claims.push({ say, evidence: asked });
  }
  if (total > PROOF_BOUNDS.total) return { error: `At most ${PROOF_BOUNDS.total} pieces of evidence in one proof. Show what matters.` };
  return { claims };
}

// ───────────────────────────────── the files ─────────────────────────────────

export const KEEP = { pictures: 40, recordings: 10, bytes: 60_000_000 };
/** The largest picture kept. */
const PICTURE_MAX = 8_000_000;

const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const SESSION = /^[\w-]+$/;
const dataUrl = (jpeg: Uint8Array) => `data:image/jpeg;base64,${Buffer.from(jpeg.buffer, jpeg.byteOffset, jpeg.length).toString('base64')}`;

export interface Frame {
  at: number;
  jpeg: Buffer;
}

/** `<dir>/<session>/<id>.jpg` and `.rec`. No index: the folder is the list, so nothing can disagree with it. */
export class ProofFiles {
  constructor(
    private dir: string,
    private keep = KEEP,
  ) {}

  /** The file of an id, only under the chat it is asked for, and only where both are plain ids. */
  private file(sessionId: unknown, id: unknown, ext: 'jpg' | 'rec'): string | undefined {
    if (typeof sessionId !== 'string' || !SESSION.test(sessionId) || typeof id !== 'string' || !ID.test(id)) return undefined;
    return path.join(this.dir, sessionId, `${id}.${ext}`);
  }

  private async write(sessionId: string, ext: 'jpg' | 'rec', data: Uint8Array): Promise<string> {
    const id = randomUUID();
    const file = this.file(sessionId, id, ext);
    if (!file) throw new Error('This chat cannot keep proof.');
    await mkdir(path.dirname(file), { recursive: true });
    await writeDurable(file, data);
    await this.prune(sessionId, id);
    return id;
  }

  picture(sessionId: string, jpeg: Buffer) {
    return this.write(sessionId, 'jpg', jpeg);
  }

  recording(sessionId: string, frames: readonly Frame[]) {
    const head = Buffer.from(`${JSON.stringify({ v: 1, frames: frames.map((f) => [f.at, f.jpeg.length]) })}\n`);
    return this.write(sessionId, 'rec', Buffer.concat([head, ...frames.map((f) => f.jpeg)]));
  }

  /** A picture, or a recording's first frame (what its player shows before it is played). Null when it is not there. */
  async image(sessionId: unknown, id: unknown): Promise<string | null> {
    const jpg = this.file(sessionId, id, 'jpg');
    if (!jpg) return null;
    const jpeg = await readFile(jpg).catch(() => null);
    if (jpeg) return dataUrl(jpeg);
    const fh = await open(this.file(sessionId, id, 'rec')!).catch(() => null);
    if (!fh) return null;
    try {
      const buf = Buffer.alloc(16_384);
      const head = this.head(buf.subarray(0, (await fh.read(buf, 0, buf.length, 0)).bytesRead));
      if (!head?.frames.length) return null;
      const first = Buffer.alloc(head.frames[0][1]);
      const { bytesRead } = await fh.read(first, 0, first.length, head.from);
      return bytesRead === first.length ? dataUrl(first) : null;
    } finally {
      await fh.close();
    }
  }

  async frames(sessionId: unknown, id: unknown): Promise<ProofFrame[] | null> {
    const file = this.file(sessionId, id, 'rec');
    const data = file && (await readFile(file).catch(() => null));
    const head = data && this.head(data);
    if (!data || !head) return null;
    let from = head.from;
    const out: ProofFrame[] = [];
    for (const [at, size] of head.frames) {
      if (from + size > data.length) return null;
      out.push({ at, data: dataUrl(data.subarray(from, from + size)) });
      from += size;
    }
    return out;
  }

  private head(data: Buffer): { frames: [number, number][]; from: number } | null {
    const end = data.indexOf(10);
    try {
      const h = JSON.parse(data.subarray(0, end).toString('utf8')) as { frames?: unknown };
      const ok = end > 0 && Array.isArray(h.frames) && h.frames.length <= PROOF_BOUNDS.frames && h.frames.every((f) => Array.isArray(f) && f[0] >= 0 && Number.isInteger(f[1]) && f[1] > 0 && f[1] <= PICTURE_MAX);
      return ok ? { frames: h.frames as [number, number][], from: end + 1 } : null;
    } catch {
      return null;
    }
  }

  /** Lets the oldest go, never the one just written. */
  private async prune(sessionId: string, written: string) {
    const dir = path.join(this.dir, sessionId);
    const files = await Promise.all(
      (await readdir(dir)).filter((n) => /\.(?:jpg|rec)$/.test(n)).map(async (name) => {
        const s = await stat(path.join(dir, name)).catch(() => null);
        return { name, at: s?.mtimeMs ?? 0, size: s?.size ?? 0 };
      }),
    );
    files.sort((a, b) => b.at - a.at);
    let bytes = 0;
    const seen = { jpg: 0, rec: 0 };
    for (const f of files) {
      const kind = f.name.endsWith('.rec') ? 'rec' : 'jpg';
      bytes += f.size;
      seen[kind]++;
      if (f.name.startsWith(written)) continue;
      if (bytes > this.keep.bytes || seen[kind] > (kind === 'rec' ? this.keep.recordings : this.keep.pictures)) await rm(path.join(dir, f.name), { force: true });
    }
  }

  remove(sessionId: string) {
    if (SESSION.test(sessionId)) rmSync(path.join(this.dir, sessionId), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }

  /** Removes the proof of chats that no longer exist. */
  sweep(alive: Iterable<string>) {
    const keep = new Set(alive);
    try {
      for (const name of readdirSync(this.dir)) if (!keep.has(name)) this.remove(name);
    } catch {
      /* Nothing was ever kept. */
    }
  }
}

// ───────────────────────────────── the recording ─────────────────────────────────

/** Between two frames, from the end of one to the next (ms): at most one is ever under way. */
const FRAME_REST = 420;
/** After an act of the browser tools: the page gets a moment to show it. */
const ACT_REST = 60;
const FRAME_TIMEOUT = 4_000;
/** No frame for this long: the page is gone. */
const GONE_MS = 5_000;

type End = 'stopped' | 'time' | 'full' | 'turn' | 'gone' | 'moved' | 'held' | 'off';
const ENDED: Record<End, string> = {
  stopped: '',
  time: `It ended by itself after ${PROOF_BOUNDS.recordMs / 1000} seconds, the most a recording holds.`,
  full: 'It ended by itself when it was full.',
  turn: 'It ended with your turn.',
  gone: 'It ended by itself: the page gave no more pictures (it was closed, or it stopped working).',
  moved: 'It ended by itself when the page went to a site the user has not allowed.',
  held: 'It ended by itself: the page is held for a sign-in.',
  off: 'It ended by itself: the Browser tab was turned off for this session.',
};

interface Recording {
  rt: SessionRuntime;
  url: string;
  started: number;
  frames: Frame[];
  bytes: number;
  size: { width: number; height: number };
  /** When the page last answered with a picture, the same as before or not. */
  answered: number;
  error?: string;
  timer?: NodeJS.Timeout;
  flying?: Promise<void>;
  /** The page was acted on while a frame was under way: the next one comes soon. */
  soon?: boolean;
  /** Being stopped: its last frame is the stop's own. */
  last?: boolean;
  why?: End;
}

export interface Made {
  evidence: Omit<RecordingEvidence, 'caption'>;
  started: number;
  why: End;
}

/** Frames of a chat's Browser tab, one recording per chat at a time. Nothing runs while nothing is recorded. */
export class Recorder {
  private running = new Map<string, Recording>();
  /** Each chat's last recording, kept or on its way to disk; a reason in its place when it held nothing to show. */
  private last = new Map<string, Promise<Made | { error: string }>>();

  constructor(
    private files: ProofFiles,
    private rest = { frame: FRAME_REST, act: ACT_REST, gone: GONE_MS },
  ) {}

  active(sessionId: string) {
    return this.running.has(sessionId);
  }

  async start(rt: SessionRuntime, url: string): Promise<{ error: string } | undefined> {
    const now = Date.now();
    const r: Recording = { rt, url, started: now, frames: [], bytes: 0, size: { width: 0, height: 0 }, answered: now };
    this.running.set(rt.id, r);
    // It counts from its first picture: a page that gives none is not being recorded.
    for (let i = 0; i < 3 && !r.frames.length && !r.why; i++) {
      if (i) await new Promise((done) => setTimeout(done, 300));
      await this.shoot(r);
    }
    if (!r.frames.length) {
      this.drop(rt.id);
      return { error: r.error ?? (r.why ? ENDED[r.why] : 'The page gave no picture.') };
    }
    this.next(r);
    return undefined;
  }

  /** The page was just worked on: a frame of it now. */
  acted(rt: SessionRuntime) {
    const r = this.running.get(rt.id);
    if (!r || !r.frames.length) return;
    if (r.flying) r.soon = true;
    else this.next(r, this.rest.act);
  }

  async stop(sessionId: string, why: End = 'stopped') {
    const r = this.running.get(sessionId);
    if (!r) return;
    // The last state of the page belongs to it.
    if (why === 'stopped') {
      r.last = true;
      clearTimeout(r.timer);
      await r.flying;
      if (!r.why) await this.shoot(r);
    }
    this.end(r, why);
  }

  /** The chat's last recording, or why there is none to show; undefined when none was made since Devpilot started. */
  made(sessionId: string) {
    return this.last.get(sessionId);
  }

  drop(sessionId: string) {
    const r = this.running.get(sessionId);
    if (r) {
      r.why ??= 'gone';
      clearTimeout(r.timer);
    }
    this.running.delete(sessionId);
  }

  forget(sessionId: string) {
    this.drop(sessionId);
    this.last.delete(sessionId);
  }

  dispose() {
    for (const id of [...this.running.keys()]) this.drop(id);
  }

  private next(r: Recording, wait = r.soon ? this.rest.act : this.rest.frame) {
    clearTimeout(r.timer);
    r.soon = false;
    if (r.why || r.last) return;
    r.timer = setTimeout(() => {
      r.flying = this.shoot(r).finally(() => {
        r.flying = undefined;
        this.next(r);
      });
    }, Math.min(wait, Math.max(0, r.started + PROOF_BOUNDS.recordMs - Date.now())));
    r.timer.unref?.();
  }

  private async shoot(r: Recording) {
    const { rt } = r;
    if (Date.now() - r.started >= PROOF_BOUNDS.recordMs) return this.end(r, 'time');
    if (anyPageHeld()) return this.end(r, 'held');
    if (!browserTabEnabled(rt.meta)) return this.end(r, 'off');
    const at = Date.now() - r.started;
    const shot = await takePicture(rt, r.url, { frame: true, timeout: FRAME_TIMEOUT });
    if (r.why) return;
    // A hold that began while the frame was taken: it may already show the form.
    if (anyPageHeld()) return this.end(r, 'held');
    if ('error' in shot) {
      r.error = shot.error;
      // The page went on: followed where pictures of it may be taken without asking.
      if (shot.url && originOf(shot.url) !== originOf(r.url)) {
        if (!mayPicture(rt, shot.url)) return this.end(r, 'moved');
        r.url = shot.url;
      }
      if (Date.now() - r.answered > this.rest.gone) this.end(r, 'gone');
      return;
    }
    const size = imageSize(shot.jpeg, 'image/jpeg');
    if (!size.width || !size.height) return void (r.error = 'The picture of the page could not be read.');
    r.answered = Date.now();
    r.url = shot.url;
    // A page that stood still adds nothing: the frame before it goes on showing.
    if (r.frames.length && r.frames[r.frames.length - 1].jpeg.equals(shot.jpeg)) return;
    if (r.bytes + shot.jpeg.length > PROOF_BOUNDS.recordBytes) return this.end(r, 'full');
    if (!r.frames.length) r.size = size;
    r.frames.push({ at: r.frames.length ? at : 0, jpeg: shot.jpeg });
    r.bytes += shot.jpeg.length;
    if (r.frames.length >= PROOF_BOUNDS.frames) this.end(r, 'full');
  }

  private end(r: Recording, why: End) {
    if (r.why || this.running.get(r.rt.id) !== r) return;
    r.why = why;
    clearTimeout(r.timer);
    this.running.delete(r.rt.id);
    if (!r.frames.length) return;
    this.last.set(r.rt.id, this.save(r, why, Date.now()));
  }

  private async save(r: Recording, why: End, at: number): Promise<Made | { error: string }> {
    if (r.frames.length < 2) return { error: `Nothing on the page changed while it was recorded, so there is nothing to play.${why === 'stopped' ? '' : ` ${ENDED[why]}`} Start again, work the page with the browser tools, then stop.` };
    try {
      const id = await this.files.recording(r.rt.id, r.frames);
      const ms = Math.min(at - r.started, PROOF_BOUNDS.recordMs);
      return { started: r.started, why, evidence: { kind: 'recording', id, url: bareUrl(r.url), ...r.size, ms, frames: r.frames.length, at } };
    } catch (err) {
      return { error: `The recording could not be saved: ${(err as Error).message}` };
    }
  }
}

const originOf = (url: string) => {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
};

// ───────────────────────────────── the tools ─────────────────────────────────

export interface ProofHost {
  dir: string;
  whole(sessionId: string, item: ToolItem): ToolItem;
  /** Source files written in the chat's folder after a time, by any hand. */
  written(cwd: string, since: number): Promise<string[]>;
  /** A headless browser for local pages, where the window cannot take pictures (no desktop app). */
  capturer(): Capturer | null;
}

export class Proofs {
  readonly files: ProofFiles;
  readonly recorder: Recorder;
  private headless?: Capturer | null;

  constructor(
    private host: ProofHost,
    opts: { rest?: ConstructorParameters<typeof Recorder>[1]; keep?: typeof KEEP } = {},
  ) {
    this.files = new ProofFiles(host.dir, opts.keep);
    this.recorder = new Recorder(this.files, opts.rest);
  }

  /** The call's own step: by its id, else the newest call of the tool that has no result yet. */
  private step(rt: SessionRuntime, name: OwnToolName, itemId?: string): ToolItem | undefined {
    const own = itemId ? rt.get<ToolItem>(itemId) : undefined;
    if (own?.type === 'tool') return own;
    for (let i = rt.items.length - 1; i >= 0 && i >= rt.items.length - 60; i--) {
      const it = rt.items[i];
      if (it.type === 'tool' && (ownToolByName(it.name) ?? ownToolById(it.name))?.name === name && !it.result && it.status !== 'done') return it;
    }
    return undefined;
  }

  async show(rt: SessionRuntime, input: unknown, itemId?: string, signal?: AbortSignal): Promise<Answer> {
    const asked = readClaims(input);
    if ('error' in asked) return no(asked.error);
    const step = this.step(rt, 'show_proof', itemId);
    if (!step) return no('Devpilot could not find this call in the chat. Try again.');
    const all = asked.claims.flatMap((c) => c.evidence);

    // What was already done comes first: a refusal there takes no picture and asks the person nothing.
    const commands = new Map<string, CommandEvidence>();
    for (const e of all) {
      if (e.kind !== 'command' || commands.has(e.command!)) continue;
      const r = await commandEvidence(rt.items, e.command!, { whole: (it) => this.host.whole(rt.id, it), written: (since) => this.host.written(rt.meta.cwd, since) });
      if ('error' in r) return no(`Nothing was shown. ${r.error}`);
      commands.set(e.command!, r.evidence);
    }
    let recording: Made | undefined;
    if (all.some((e) => e.kind === 'recording')) {
      const r = await this.lastRecording(rt);
      if ('error' in r) return no(`Nothing was shown. ${r.error}`);
      recording = r;
    }
    // One picture per call: the tab shows one page now, however many claims lean on it.
    let picture: PictureEvidence | undefined;
    if (all.some((e) => e.kind === 'picture')) {
      const r = await this.picture(rt, step, signal);
      if ('error' in r) return no(`Nothing was shown. ${r.error}`);
      picture = r;
    }
    // The turn may have been stopped, or the step rewound, while the picture was taken.
    const now = rt.get<ToolItem>(step.id);
    if (signal?.aborted || !now || now.result || (now.status !== 'running' && now.status !== 'pending' && now.status !== 'awaiting')) return no('Stopped before the proof was shown.');

    const claims: ProofClaim[] = asked.claims.map((c) => ({
      say: c.say,
      evidence: c.evidence.map((e) => {
        const caption = e.caption ? { caption: e.caption } : {};
        switch (e.kind) {
          case 'picture':
            return { ...picture!, ...caption };
          case 'recording':
            return { ...recording!.evidence, ...caption };
          case 'command':
            return { ...commands.get(e.command!)!, ...caption };
          case 'diagram':
            return { kind: 'diagram', mermaid: e.mermaid!, at: Date.now(), ...caption };
        }
      }),
    }));
    const proof: Proof = { claims, at: Date.now() };
    rt.patch<ToolItem>(step.id, { proof });
    return { ok: true, text: said(proof, all.filter((e) => e.kind === 'picture').length > 1) };
  }

  /** The chat's last recording, ended now if it still runs; refused when files changed since it began. */
  private async lastRecording(rt: SessionRuntime): Promise<Made | { error: string }> {
    await this.recorder.stop(rt.id);
    const made = await this.recorder.made(rt.id);
    if (!made) return { error: 'There is no recording to show. Call record_proof with "start", work the page, then "stop".' };
    if ('error' in made) return made;
    const late = editedSince(rt.items, (at) => at > made.started);
    if (late.length) return { error: `Files changed after the recording began (${list(late)}), so it shows an older state. Record it again, then show it.` };
    return made;
  }

  private async picture(rt: SessionRuntime, step: ToolItem, signal?: AbortSignal): Promise<PictureEvidence | { error: string }> {
    if (anyPageHeld()) return { error: HELD };
    const page = await pageInFront(rt, signal);
    if ('error' in page) return page;
    const ok = await permitPicture(rt, page.url, step, signal);
    if (ok !== true) return { error: String(ok) };
    let shot = await takePicture(rt, page.url, { signal });
    let fresh = false;
    if ('error' in shot && shot.error === NO_PICTURES && isLocalPage(page.url)) {
      const other = await this.loadedAnew(page.url);
      if (!other) return { error: `${NO_PICTURES} Show a command's result instead.` };
      shot = { jpeg: other, url: page.url };
      fresh = true;
    }
    if ('error' in shot) return { error: `No picture could be taken: ${shot.error}` };
    if (anyPageHeld()) return { error: HELD };
    if (signal?.aborted) return { error: 'Stopped.' };
    const size = imageSize(shot.jpeg, 'image/jpeg');
    if (!size.width || !size.height || shot.jpeg.length > PICTURE_MAX) return { error: 'The picture of the page could not be read.' };
    const at = Date.now();
    return { kind: 'picture', id: await this.files.picture(rt.id, shot.jpeg), url: bareUrl(shot.url), ...size, ...(fresh && { fresh: true as const }), at };
  }

  /** The address loaded in a headless browser of its own: what a plain browser window can offer in place of its tab. */
  private async loadedAnew(url: string): Promise<Buffer | undefined> {
    this.headless ??= this.host.capturer();
    const r = await this.headless?.shoot(url, { phone: false }).catch(() => undefined);
    return r?.pictures.find((p) => p.view.kind === 'desktop')?.jpeg;
  }

  async record(rt: SessionRuntime, input: unknown, itemId?: string, signal?: AbortSignal): Promise<Answer> {
    const action = (input as { action?: unknown } | undefined)?.action;
    if (action === 'start') {
      if (this.recorder.active(rt.id)) return no('A recording is already running in this chat. Stop it first.');
      if (anyPageHeld()) return no(HELD);
      const page = await pageInFront(rt, signal);
      if ('error' in page) return no(page.error);
      const ok = await permitPicture(rt, page.url, this.step(rt, 'record_proof', itemId), signal, `Record ${new URL(page.url).host} in the Browser tab`);
      if (ok !== true) return no(String(ok));
      if (signal?.aborted || this.recorder.active(rt.id)) return no('The recording did not start.');
      const failed = await this.recorder.start(rt, page.url);
      if (failed) return no(`The Browser tab cannot be recorded: ${failed.error}`);
      return { ok: true, text: `Recording ${bareUrl(page.url)}, for ${PROOF_BOUNDS.recordMs / 1000} seconds at most. Work the page with the browser tools now, then call record_proof with "stop".` };
    }
    if (action !== 'stop') return no('`action` is "start" or "stop".');
    await this.recorder.stop(rt.id);
    const made = await this.recorder.made(rt.id);
    if (!made) return no('Nothing is being recorded. Call record_proof with "start" first.');
    if ('error' in made) return no(made.error);
    const e = made.evidence;
    return { ok: true, text: `The recording holds ${seconds(e.ms)} of ${e.url} in ${plural(e.frames, 'frame')}.${ENDED[made.why] ? ` ${ENDED[made.why]}` : ''} Show it with show_proof, evidence kind "recording".` };
  }

  /** Follows the bridge's events: a turn's end ends its recording, a deleted chat takes its files along. */
  feed(e: BridgeEvent) {
    if (e.type === 'session.updated') {
      if ((e.patch.status === 'idle' || e.patch.status === 'error') && this.recorder.active(e.id)) void this.recorder.stop(e.id, 'turn');
    } else if (e.type === 'session.removed') {
      this.recorder.forget(e.id);
      this.files.remove(e.id);
    }
  }

  async dispose() {
    this.recorder.dispose();
    await this.headless?.dispose().catch(() => {});
  }
}

const seconds = (ms: number) => plural(Math.max(1, Math.round(ms / 1000)), 'second');

/** What the agent is told: what the person sees, a failure as a failure. */
function said(proof: Proof, shared: boolean): string {
  const lines = proof.claims.map((c, i) => {
    const seen = c.evidence.map((e) => {
      switch (e.kind) {
        case 'picture':
          return `a picture of ${e.url} (${e.width} x ${e.height}${e.fresh ? ', from a fresh load of the address, not of the tab' : ''})`;
        case 'recording':
          return `the recording (${seconds(e.ms)})`;
        case 'command':
          return `${named(e.command)}: ${e.failed || e.failing ? 'shown as FAILED, ' : ''}${[e.exitCode === null ? 'no exit code' : `exit ${e.exitCode}`, e.failing ? `${e.failing} failing` : '', e.passing ? `${e.passing} passed` : ''].filter(Boolean).join(', ')}`;
        case 'diagram':
          return 'a diagram, marked as your drawing';
      }
    });
    return `${i + 1}. ${seen.join('; ') || 'nothing'}${proven(c) ? '' : ': the card says "No proof"'}`;
  });
  return [`The user sees the proof as a card, ${plural(proof.claims.length, 'claim')}:`, ...lines, ...(shared ? ['The pictures are one and the same: the page as it is now. For another state of the page, call show_proof again.'] : [])].join('\n');
}

// ───────────────────────────────── registration ─────────────────────────────────

/** Proof pictures and recordings, and the tools that take them. */
export function registerProofs(app: App) {
  const svc = new Proofs({
    dir: path.join(app.store.dir, 'proofs'),
    whole: (sessionId, item) => app.store.wholeItem(sessionId, item) as ToolItem,
    written: writtenSince,
    capturer: () => {
      const executable = process.env.VITEST ? undefined : findBrowser();
      return executable ? new BrowserCapturer({ executable, log: app.log }) : null;
    },
  });
  app.handleOwnTool('show_proof', (rt, input, itemId, signal) => svc.show(rt, input, itemId, signal));
  app.handleOwnTool('record_proof', (rt, input, itemId, signal) => svc.record(rt, input, itemId, signal));
  app.register('proof.image', async ({ sessionId, id }) => {
    const data = await svc.files.image(sessionId, id);
    return data ? { data } : null;
  });
  app.register('proof.recording', async ({ sessionId, id }) => {
    const frames = await svc.files.frames(sessionId, id);
    return frames ? { frames } : null;
  });
  const acted = (rt: SessionRuntime) => svc.recorder.acted(rt);
  browserActed.add(acted);
  const off = app.subscribe((e) => svc.feed(e));
  // Proof of chats deleted while Devpilot was closed: a moment after start, off the start-up path.
  // Never while the list of chats could not be read: every chat would look deleted.
  const sweep = setTimeout(() => void (app.store.registryUnavailable || svc.files.sweep(app.store.state.sessions.map((s) => s.id))), 30_000);
  sweep.unref?.();
  app.onDispose(async () => {
    clearTimeout(sweep);
    browserActed.delete(acted);
    off();
    await svc.dispose();
  });
  return svc;
}
