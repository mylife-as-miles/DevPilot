import { fork, spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_CODE_FILES, type CodeFileFacts, type CodeIndexDraft } from '../../shared/codebase';
import { trustedPathDirs } from '../util/which';
import { MAX_CODE_WORKER_BYTES, type CodeWorkerReply, type CodeWorkerRequest } from './code-worker-protocol';

const MAX_SCANS = 2;
const SCAN_MS = 30_000;
const DETACHED = process.platform !== 'win32';
const SCAN_FAILED = 'Devpilot could not scan the selected Git commit.';
let scans = 0;

function workerEnvironment(root: string, scratch: string): NodeJS.ProcessEnv {
  const pathValue = (process.platform === 'win32' ? process.env.Path ?? process.env.PATH : process.env.PATH) ?? '';
  const env: NodeJS.ProcessEnv = {
    ELECTRON_RUN_AS_NODE: process.versions.electron ? '1' : undefined,
    PATH: trustedPathDirs(pathValue, process.platform, [root]).join(path.delimiter),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: os.devNull,
    GIT_NO_LAZY_FETCH: '1',
    GIT_NO_REPLACE_OBJECTS: '1',
    TEMP: scratch, TMP: scratch, TMPDIR: scratch,
  };
  for (const key of ['SystemRoot', 'SYSTEMROOT', 'WINDIR']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return env;
}

function kill(child: ChildProcess) {
  try {
    if (DETACHED && child.pid) process.kill(-child.pid, 'SIGKILL');
    else child.kill('SIGKILL');
  } catch { /* Already exited. */ }
}

function stop(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const windows = process.env.SystemRoot;
  if (DETACHED || !child.pid || !windows || !path.isAbsolute(windows)) return kill(child);
  // On Windows, terminate the subprocess tree as well as the worker.
  const system = path.join(windows, 'System32');
  const taskkill = spawn(path.join(system, 'taskkill.exe'), ['/pid', String(child.pid), '/t', '/f'], {
    cwd: system, env: { SystemRoot: windows }, windowsHide: true, stdio: 'ignore', timeout: 1500,
  });
  taskkill.once('error', () => kill(child));
  taskkill.once('exit', code => { if (code !== 0) kill(child); });
}

function request(child: ChildProcess, payload: CodeWorkerRequest): Promise<CodeIndexDraft> {
  return new Promise((resolve, reject) => {
    let reply: CodeWorkerReply | undefined;
    const fail = (message = SCAN_FAILED) => {
      clearTimeout(timer);
      reject(new Error(message));
    };
    const timer = setTimeout(() => {
      stop(child);
      fail('The codebase scan timed out.');
    }, SCAN_MS);
    child.once('message', (message: CodeWorkerReply) => { reply = message; });
    child.once('error', () => fail());
    child.once('close', (status) => {
      clearTimeout(timer);
      if (status !== 0 || !reply || typeof reply !== 'object') return fail();
      if ('error' in reply) return fail(typeof reply.error === 'string' && reply.error.length <= 200 ? reply.error : undefined);
      const { draft } = reply;
      if (draft?.commit !== payload.commit || !Array.isArray(draft.files) || draft.files.length > MAX_CODE_FILES) return fail();
      resolve(draft);
    });
    child.send(payload, error => {
      if (!error) return;
      stop(child);
      fail();
    });
  });
}

export async function scanCodebase(root: string, commit: string, cached: CodeFileFacts[]): Promise<CodeIndexDraft> {
  if (scans >= MAX_SCANS) throw new Error('Codebase indexing is busy. Try again shortly.');
  if (!path.isAbsolute(root) || !/^(?:[\da-f]{40}|[\da-f]{64})$/.test(commit) || cached.length > MAX_CODE_FILES) throw new Error(SCAN_FAILED);
  const payload: CodeWorkerRequest = { root, commit, cached };
  if (Buffer.byteLength(JSON.stringify(payload)) > MAX_CODE_WORKER_BYTES) throw new Error('The cached code index exceeds the scan limit.');

  const local = path.dirname(fileURLToPath(import.meta.url));
  const resources = typeof process.resourcesPath === 'string' && path.join(process.resourcesPath, 'intelligence', 'code-worker.cjs');
  const sibling = path.join(local, 'intelligence-code-worker.cjs');
  const bundled = resources && existsSync(resources) ? resources : existsSync(sibling) ? sibling : undefined;
  if (!bundled && process.versions.electron) throw new Error('The desktop code index worker could not be loaded.');
  const entry = bundled ?? path.join(local, 'code-worker-entry.ts');
  const execArgv = ['--max-old-space-size=384', '--no-global-search-paths'];
  if (!bundled) execArgv.push('--import', createRequire(import.meta.url).resolve('tsx'));

  scans++;
  let scratch: string | undefined;
  let child: ChildProcess;
  const release = () => {
    scans--;
    if (scratch) void rm(scratch, { recursive: true, force: true }).catch(() => {});
  };
  try {
    scratch = await mkdtemp(path.join(os.tmpdir(), 'devpilot-code-worker-'));
    child = fork(entry, [], {
      cwd: path.dirname(entry), env: workerEnvironment(root, scratch), windowsHide: true,
      detached: DETACHED, execArgv, stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
  } catch {
    release();
    throw new Error('The code index worker could not be started.');
  }
  // Keep the slot and scratch directory until the process exits after a timeout.
  child.once('close', release);
  return request(child, payload);
}
