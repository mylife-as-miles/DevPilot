import { fork, spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_CODE_FILES, type CodeFileFacts, type CodeIndexDraft } from '../../shared/codebase';
import { CODE_BATCH_BYTES, type CodeBuildOptions, type CodeEvidenceComparison, type CodeHistoryWindow, type CodeManifest } from '../../shared/code-intelligence';
import { trustedPathDirs } from '../util/which';
import {
  legacyReplySchema, MAX_CODE_WORKER_BYTES, metadataReplySchema, metadataRequestSchema,
  semanticReplySchema, semanticRequestSchema, withinMessageLimit,
  type CodeMetadataRequest, type CodeStreamHooks, type CodeWorkerRequest, type SemanticWorkerRequest,
} from './code-worker-protocol';

const MAX_SCANS = 2;
const SCAN_MS = 30_000;
const ANALYSIS_MS = 240_000;
const ANALYSIS_HEAP_MB = 1152;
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
    let reply: unknown;
    const fail = (message = SCAN_FAILED) => {
      clearTimeout(timer);
      reject(new Error(message));
    };
    const timer = setTimeout(() => {
      stop(child);
      fail('The codebase scan timed out.');
    }, SCAN_MS);
    child.once('message', (message: unknown) => { reply = message; });
    child.once('error', () => fail());
    child.once('close', (status) => {
      clearTimeout(timer);
      if (status !== 0 || !reply || Buffer.byteLength(JSON.stringify(reply)) > MAX_CODE_WORKER_BYTES) return fail();
      const parsed = legacyReplySchema.safeParse(reply);
      if (!parsed.success) return fail();
      if ('error' in parsed.data) return fail(parsed.data.error);
      const { draft } = parsed.data;
      if (draft.commit !== payload.commit) return fail();
      resolve(draft);
    });
    child.send(payload, error => {
      if (!error) return;
      stop(child);
      fail();
    });
  });
}

async function launch(root: string, heapMb: number, signal?: AbortSignal) {
  if (scans >= MAX_SCANS) throw new Error('Codebase indexing is busy. Try again shortly.');
  signal?.throwIfAborted();

  const local = path.dirname(fileURLToPath(import.meta.url));
  const resources = typeof process.resourcesPath === 'string' && path.join(process.resourcesPath, 'intelligence', 'code-worker.cjs');
  const sibling = path.join(local, 'intelligence-code-worker.cjs');
  const bundled = resources && existsSync(resources) ? resources : existsSync(sibling) ? sibling : undefined;
  if (!bundled && process.versions.electron) throw new Error('The desktop code index worker could not be loaded.');
  const entry = bundled ?? path.join(local, 'code-worker-entry.ts');
  const execArgv = [`--max-old-space-size=${heapMb}`, '--no-global-search-paths'];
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
    signal?.throwIfAborted();
    child = fork(entry, [], {
      cwd: path.dirname(entry), env: workerEnvironment(root, scratch), windowsHide: true,
      detached: DETACHED, execArgv, stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
  } catch {
    release();
    signal?.throwIfAborted();
    throw new Error('The code index worker could not be started.');
  }
  // Keep the slot and scratch directory until the process exits after a timeout.
  child.once('close', release);
  return child;
}

export async function scanCodebase(root: string, commit: string, cached: CodeFileFacts[]): Promise<CodeIndexDraft> {
  if (!path.isAbsolute(root) || !/^(?:[\da-f]{40}|[\da-f]{64})$/.test(commit) || cached.length > MAX_CODE_FILES) throw new Error(SCAN_FAILED);
  const payload: CodeWorkerRequest = { root, commit, cached };
  if (Buffer.byteLength(JSON.stringify(payload)) > MAX_CODE_WORKER_BYTES) throw new Error('The cached code index exceeds the scan limit.');
  return request(await launch(root, 384), payload);
}

export async function streamCodebase(root: string, commit: string, options: CodeBuildOptions, hooks: CodeStreamHooks,
    signal?: AbortSignal): Promise<CodeManifest> {
  const payload: SemanticWorkerRequest = semanticRequestSchema.parse({ type: 'analyze', root, commit, options });
  if (!path.isAbsolute(payload.root)) throw new Error('The codebase needs an absolute repository path.');
  const json = JSON.stringify(payload);
  if (!withinMessageLimit(json, CODE_BATCH_BYTES)) throw new Error('The codebase options exceed the worker limit.');
  const child = await launch(root, ANALYSIS_HEAP_MB, signal);
  return new Promise((resolve, reject) => {
    let manifest: CodeManifest | undefined;
    let done = false;
    let skip = false;
    let busy = false;
    let settled = false;
    const paths = new Set<string>();
    const timeout = setTimeout(() => fail(new Error('The codebase analysis timed out.')), ANALYSIS_MS);
    const finish = () => {
      settled = true;
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
    };
    function fail(error: unknown) {
      if (settled) return;
      finish();
      stop(child);
      reject(error instanceof Error ? error : new Error(SCAN_FAILED));
    }
    function abort() {
      fail(new Error('Codebase indexing was cancelled.'));
    }
    function send(message: string) {
      if (settled) return;
      child.send(message, error => { if (error) fail(new Error(SCAN_FAILED)); });
    }
    async function receive(message: unknown) {
      if (settled) return;
      if (done || busy || !withinMessageLimit(message, CODE_BATCH_BYTES)) throw new Error('Invalid code analysis worker response.');
      const data = semanticReplySchema.parse(JSON.parse(message as string));
      if (data.type === 'error') throw new Error(data.error);
      if (data.type === 'progress') {
        hooks.progress?.(data.progress);
        return;
      }
      busy = true;
      try {
        if (data.type === 'manifest') {
          if (manifest || data.manifest.commit !== commit || data.manifest.mode !== options.mode) throw new Error('Invalid code analysis manifest.');
          manifest = data.manifest;
          skip = await hooks.manifest(manifest) === false;
          send(skip ? 'skip' : 'continue');
        } else if (data.type === 'batch') {
          if (!manifest || skip) throw new Error('Unexpected code analysis batch.');
          for (const file of data.files) {
            if (paths.has(file.path)) throw new Error('The code analysis repeated a manifest path.');
            paths.add(file.path);
          }
          if (paths.size > manifest.fileCount) throw new Error('The code analysis exceeded the manifest file count.');
          await hooks.batch(data.files);
          if (!settled) hooks.progress?.({ stage: 'analyzing', completed: paths.size, total: manifest.fileCount });
          send('continue');
        } else {
          if (!manifest || !skip && paths.size !== manifest.fileCount) throw new Error('The code analysis ended with missing files.');
          done = true;
        }
      } finally {
        busy = false;
      }
    }
    child.on('message', message => { void receive(message).catch(fail); });
    child.once('error', () => fail(new Error(SCAN_FAILED)));
    child.once('close', (status, endedBy) => {
      if (settled) return;
      if (endedBy === 'SIGABRT') return fail(new Error('The code analysis worker stopped. Try indexing fewer directories.'));
      if (status !== 0 || !done || !manifest) return fail(new Error(SCAN_FAILED));
      finish();
      resolve(manifest);
    });
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    else send(json);
  });
}

async function readMetadata(payload: CodeMetadataRequest) {
  const input = JSON.stringify(metadataRequestSchema.parse(payload));
  if (!withinMessageLimit(input, CODE_BATCH_BYTES)) throw new Error('Code history arguments exceed the worker limit.');
  const child = await launch(payload.root, 192);
  return new Promise<CodeHistoryWindow | CodeEvidenceComparison>((resolve, reject) => {
    const failed = () => {
      clearTimeout(timer);
      stop(child);
      reject(new Error('Devpilot could not read the local Git revision.'));
    };
    const timer = setTimeout(failed, 12_000);
    let reply: unknown;
    child.once('message', message => { reply = message; });
    child.once('error', failed);
    child.once('close', status => {
      clearTimeout(timer);
      if (status !== 0 || !withinMessageLimit(reply, CODE_BATCH_BYTES)) return failed();
      try {
        const result = metadataReplySchema.parse(JSON.parse(reply as string));
        if (result.type !== payload.type || result.result.head !== payload.commit) return failed();
        resolve(result.result);
      } catch { failed(); }
    });
    child.send(input, error => { if (error) failed(); });
  });
}

export async function scanCodeHistory(root: string, commit: string, file: string, limit?: number) {
  const result = await readMetadata({ type: 'history', root, commit, path: file, limit: limit ?? 100 });
  if (!('items' in result)) throw new Error('Invalid code history result.');
  return result;
}

export async function scanCodeFreshness(root: string, commit: string, basis: string, files: string[]) {
  const result = await readMetadata({ type: 'freshness', root, commit, basis, files });
  if (!('files' in result)) throw new Error('Invalid code freshness result.');
  return result;
}
