import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdtemp, open, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { killGroup } from './util/proc';
import { findProgram, inside, projectFolders, trustedPathDirs } from './util/which';

export { acceptEvidence } from '../shared/verification';

export interface CapturedLaws {
  root: string;
  realRoot: string;
  digest: string;
}

export interface ProofResult {
  status: 'passed' | 'failed' | 'unavailable';
  detail: string;
  snapshot?: string;
}

const LAWS = 'LAWS.bend';
const PROOF = 'PROOF.bend';
const MAX_FILE = 256 * 1024;
const digest = (source: string) => createHash('sha256').update(source).digest('hex');
class InvalidInput extends Error {}

// File names come from the restricted import syntax below. Reject links, devices and oversized files,
// including a file that changes between the directory lookup and the read.
async function source(root: string, name: string, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  const file = path.join(root, name);
  try {
    const before = await lstat(file);
    if (!before.isFile() || before.size > MAX_FILE || before.nlink !== 1) throw new Error();
    const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.ino !== before.ino || stat.dev !== before.dev || stat.size !== before.size) throw new Error();
      const buffer = Buffer.alloc(stat.size + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      if (bytesRead !== stat.size) throw new Error();
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer.subarray(0, bytesRead));
    } finally {
      await handle.close();
    }
  } catch {
    throw new InvalidInput(`Use a regular UTF-8 ${name} file in the project folder (up to 256 KiB).`);
  }
}

// Bend can otherwise resolve remote packages or walk out of the project. The checker only sees
// the snapshot of Base imports and local sibling modules. Never execute or compile a project program.
function imports(text: string): string[] {
  const files = [];
  if (/\r(?!\n)|\0/.test(text)) throw new InvalidInput('Use UTF-8 Bend source with LF or CRLF line endings.');
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*#/.test(line) || !/\bimport\b/.test(line)) continue;
    const match = /^import[ \t]+(?:Base|\.\/([a-zA-Z_][a-zA-Z_0-9-]{0,80}\.bend))(?:[ \t]+as[ \t]+[a-zA-Z_][a-zA-Z_0-9]*)?[ \t]*(?:#.*)?$/.exec(line);
    if (!match || /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])\./i.test(match[1] ?? '')) {
      throw new InvalidInput('Only import Base or sibling files such as import ./Model.bend as Model.');
    }
    if (match[1]) files.push(match[1]);
  }
  return files;
}

/** Freeze the human's laws before the first provider call. Never accept a digest from the model. */
export async function captureLaws(cwd: string, signal: AbortSignal): Promise<CapturedLaws> {
  if (!path.isAbsolute(cwd)) throw new InvalidInput('Choose a local project folder for Verified Coding.');
  const root = path.resolve(cwd);
  const realRoot = await realpath(root).catch(() => { throw new InvalidInput('Cannot open the project folder.'); });
  const laws = await source(realRoot, LAWS, signal);
  if (!/^law[ \t]+[A-Za-z_][\w.]*[ \t]*:/m.test(laws)) throw new InvalidInput('Define at least one law in LAWS.bend before starting.');
  imports(laws);
  signal.throwIfAborted();
  return { root, realRoot, digest: digest(laws) };
}

async function snapshot(initial: CapturedLaws, signal: AbortSignal) {
  const files = new Map<string, string>();
  const pending = new Set([LAWS, PROOF]);
  let size = 0;
  if (await realpath(initial.root) !== initial.realRoot) throw new InvalidInput('The project folder changed during verification.');
  for (const name of pending) {
    if (pending.size > 32) throw new InvalidInput('Use at most 32 Bend files in a verification.');
    const text = await source(initial.realRoot, name, signal);
    if (name === LAWS && digest(text) !== initial.digest) throw new InvalidInput('LAWS.bend changed. Review the rules and start a new verified turn.');
    size += Buffer.byteLength(text);
    if (size > 1024 * 1024) throw new InvalidInput('Keep the proof and imported files within 1 MiB.');
    const deps = imports(text);
    if (name === PROOF && !deps.includes(LAWS)) throw new InvalidInput('PROOF.bend must import ./LAWS.bend.');
    for (const dep of deps) pending.add(dep);
    files.set(name, text);
  }
  return { files, id: digest(JSON.stringify([...files])) };
}

// A nonzero exit, cancellation, excessive output or a timeout must never look like a valid proof.
function run(file: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, signal: AbortSignal, timeout: number) {
  signal.throwIfAborted();
  return new Promise<{code: number | null; stdout: string; stderr: string}>((resolve, reject) => {
    const child = spawn(file, args, { cwd, env, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', stopped = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      killGroup(child, 300);
    };
    const timer = setTimeout(stop, timeout);
    signal.addEventListener('abort', stop, { once: true });
    child.stdout.setEncoding('utf8').on('data', part => {
      if (!stopped && (stdout += part).length > 8192) stop();
    });
    child.stderr.setEncoding('utf8').on('data', part => {
      if (!stopped && (stderr += part).length > 8192) stop();
    });
    child.on('error', () => { stopped = true; });
    child.once('close', code => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      if (stopped || signal.aborted) reject(new Error());
      else resolve({ code, stdout: stdout.trim(), stderr });
    });
  });
}

// Bend builds its bundled kernel with lean and leanc on first use. Exclude symlinked
// project tools as well as relative search paths, including when the chat is in a subfolder.
async function toolPath(outside: string[]) {
  const dirs = trustedPathDirs(process.env.PATH ?? '', process.platform, outside);
  const names = process.platform === 'win32' ? ['lean.exe', 'leanc.exe'] : ['lean', 'leanc'];
  const safe = await Promise.all(dirs.map(async dir => {
    const paths = await Promise.all([dir, ...names.map(name => path.join(dir, name))].map(
      entry => realpath(entry).catch(() => undefined),
    ));
    return paths[0] && !paths.some(file => file && outside.some(folder => inside(folder, file))) ? dir : undefined;
  }));
  return safe.filter(Boolean).join(path.delimiter);
}

export async function checkProof(initial: CapturedLaws, signal: AbortSignal): Promise<ProofResult> {
  let dir: string | undefined;
  try {
    const { files, id } = await snapshot(initial, signal);
    const outside = projectFolders(initial.root);
    const bend = findProgram('bend', { outside });
    const unavailable = { status: 'unavailable', detail: 'Use Bend 2.0.41 with Lean 4.34.0 on your local PATH.' } as const;
    if (!bend) return unavailable;
    // Use the installed checker, never a project-supplied executable, BENDTT override or shell.
    const env: NodeJS.ProcessEnv = { PATH: await toolPath(outside), BEND_NO_TELEMETRY: '1' };
    for (const key of ['HOME', 'USERPROFILE', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR', 'LANG']) {
      if (process.env[key]) env[key] = process.env[key];
    }
    const tmp = await realpath(tmpdir());
    if (outside.some(folder => inside(folder, tmp))) return { status: 'unavailable', detail: 'Use a temporary folder outside the project.' };
    dir = await mkdtemp(path.join(tmp, 'devpilot-proof-'));
    const version = await run(bend, ['version'], dir, env, signal, 5000);
    if (version.code !== 0 || version.stdout !== 'bend 2.0.41') return unavailable;
    for (const [name, text] of files) await writeFile(path.join(dir, name), text, { flag: 'wx', mode: 0o600, signal });
    const result = await run(bend, [PROOF, '--verdict'], dir, env, signal, 90_000);
    if (result.stderr.includes('BendTT infrastructure')) return unavailable;
    if (result.code !== 0 || result.stdout !== 'ALL PROOFS CHECK') {
      return { status: 'failed', detail: 'Bend rejected the proof. Check PROOF.bend with bend PROOF.bend --verdict.', snapshot: id };
    }
    const current = await snapshot(initial, signal);
    signal.throwIfAborted();
    if (current.id !== id) return { status: 'failed', detail: 'Proof inputs changed during verification. Run a fresh check.' };
    return { status: 'passed', detail: 'Bend 2.0.41 checked the project laws and proofs. This covers the Bend model only.', snapshot: id };
  } catch (error) {
    if (error instanceof InvalidInput && !signal.aborted) return { status: 'failed', detail: error.message };
    return { status: 'unavailable', detail: signal.aborted ? 'Proof check cancelled.' : 'Bend could not finish. Check the local installation and proof size.' };
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
