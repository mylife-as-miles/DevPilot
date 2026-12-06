import { fork, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GraphRequest, GraphResult, GraphScope } from './graph';
import type { OwnerRequest } from './owner';

const MAX_OWNERS = 4;
const MAX_QUEUE = 24;
const QUERY_MS = 5500;
const IDLE_MS = 30_000;

class Owner {
  readonly child: ChildProcess;
  pending = 0;
  closed = false;
  private seq = 0;
  private tail = Promise.resolve();
  private idle?: NodeJS.Timeout;
  private killTimer?: NodeJS.Timeout;
  private running?: { seq: number; finish: (error?: Error, result?: GraphResult) => void };
  private stopped: Promise<void>;

  constructor(store: string, profile: string, private removed: () => void) {
    const local = path.dirname(fileURLToPath(import.meta.url));
    const resources = typeof process.resourcesPath === 'string' && path.join(process.resourcesPath, 'intelligence', 'owner.cjs');
    const sibling = path.join(local, 'intelligence-owner.cjs');
    const bundled = resources && existsSync(resources) ? resources : existsSync(sibling) ? sibling : undefined;
    const entry = bundled ?? path.join(local, 'owner.ts');
    const env: NodeJS.ProcessEnv = { ELECTRON_RUN_AS_NODE: process.versions.electron ? '1' : undefined };
    // A database process needs OS loader settings, and no account or project environment.
    for (const key of ['SystemRoot', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR']) {
      if (process.env[key]) env[key] = process.env[key];
    }
    if (!process.versions.electron && process.env.DEVPILOT_INTELLIGENCE_DEBUG === '1') env.DEVPILOT_INTELLIGENCE_DEBUG = '1';
    this.child = fork(entry, [store, profile], {
      cwd: path.dirname(entry), env, windowsHide: true,
      execArgv: bundled ? [] : ['--import', createRequire(import.meta.url).resolve('tsx')],
      stdio: ['ignore', 'ignore', env.DEVPILOT_INTELLIGENCE_DEBUG ? 'inherit' : 'ignore', 'ipc'],
    });
    this.stopped = new Promise(resolve => {
      this.child.once('exit', () => resolve());
      this.child.once('error', () => resolve());
    });
    this.child.on('message', (message: { seq: number; value?: GraphResult; error?: string }) => {
      if (this.running?.seq === message.seq) this.running.finish(message.error ? new Error(message.error) : undefined, message.value);
    });
    this.child.on('error', () => this.failed('The RelateDB process could not start.'));
    this.child.on('exit', () => this.failed('The RelateDB process exited.'));
  }

  private failed(message: string) {
    this.closed = true;
    clearTimeout(this.idle);
    clearTimeout(this.killTimer);
    this.running?.finish(new Error(message));
    this.removed();
  }

  call(scope: GraphScope, request: GraphRequest, guard?: () => void): Promise<GraphResult> {
    if (this.pending >= MAX_QUEUE) return Promise.reject(new Error('Project memory is busy. Try again shortly.'));
    const until = Date.now() + QUERY_MS;
    this.pending++;
    clearTimeout(this.idle);
    const result = this.tail.then(() => new Promise<GraphResult>((resolve, reject) => {
      if (this.closed || !this.child.connected) return reject(new Error('Project memory is unavailable.'));
      const left = until - Date.now();
      if (left <= 0) return reject(new Error('Project memory timed out while waiting.'));
      guard?.();
      const seq = ++this.seq;
      const timer = setTimeout(() => {
        this.running?.finish(new Error('RelateDB timed out.'));
        this.closed = true;
        this.child.kill();
        // Keep the owner registered until the child actually releases the store.
        this.killTimer = setTimeout(() => this.child.kill('SIGKILL'), 800);
        this.killTimer.unref();
      }, left);
      this.running = { seq, finish: (error, value) => {
        clearTimeout(timer);
        this.running = undefined;
        if (error) reject(error);
        else resolve(value ?? null);
      } };
      this.child.send({ seq, scope, request } satisfies OwnerRequest, (err) => {
        if (err && this.running?.seq === seq) this.running.finish(new Error('Could not reach RelateDB.'));
      });
    }));
    this.tail = result.then(() => {}, () => {}).finally(() => {
      if (!--this.pending && !this.closed) {
        this.idle = setTimeout(() => void this.close(), IDLE_MS);
        this.idle.unref();
      }
    });
    return result;
  }

  async close() {
    if (this.closed) return this.stopped;
    this.closed = true;
    clearTimeout(this.idle);
    await this.tail;
    if (this.child.connected) this.child.disconnect();
    const timer = setTimeout(() => this.child.kill(), 800);
    try { await this.stopped; } finally { clearTimeout(timer); }
  }
}

export class DatabaseOwners {
  private owners = new Map<string, Owner>();
  private closed = false;
  constructor(private root: string) {}

  async execute<T extends GraphResult>(scope: GraphScope, request: GraphRequest, guard?: () => void): Promise<T> {
    if (this.closed) throw new Error('Project memory is closing.');
    let owner = this.owners.get(scope.projectId);
    if (owner?.closed) {
      await owner.close();
      owner = this.owners.get(scope.projectId);
    }
    if (!owner && this.owners.size >= MAX_OWNERS) {
      const idle = [...this.owners.values()].find(candidate => !candidate.pending && !candidate.closed);
      if (!idle) throw new Error('All project memory stores are busy.');
      await idle.close();
      return this.execute(scope, request, guard);
    }
    if (this.closed) throw new Error('Project memory is closing.');
    if (!owner) {
      const store = path.join(this.root, 'projects', scope.projectId, 'knowledge');
      owner = new Owner(store, path.dirname(this.root), () => { if (this.owners.get(scope.projectId) === owner) this.owners.delete(scope.projectId); });
      this.owners.set(scope.projectId, owner);
    }
    return await owner.call(scope, request, guard) as T;
  }

  async dispose() {
    this.closed = true;
    await Promise.allSettled([...this.owners.values()].map(owner => owner.close()));
  }
}
