import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { MAX_CODE_RESULTS, type CodeFileResult, type CodeFileView, type CodeIndexSummary, type CodeSearchResult, type CodeSymbolMatch } from '../../shared/codebase';
import {
  CODE_DEPTH, CODE_RELATIONS, DEFAULT_CODE_POLICY, type CodeContextDelivery, type CodeExplore, type CodeFileInspection, type CodeFileInspectionResult,
  type CodeGenerationSummary, type CodeHistoryWindow, type CodeImpactResult, type CodeIndexPolicy, type CodeMode, type CodeProductionStatus,
  type CodeProgress, type CodePublication, type CodeSymbolInspection, type CodeSymbolResult,
} from '../../shared/code-intelligence';
import type { SessionRuntime } from '../core/runtime';
import { isSlashCommand } from '../core/move-context';
import { writeDurable } from '../util/durable';
import { CODE_CONTEXT_WAIT_MS, codeContextCandidates, codeFileContext, codeSymbolContext, packCodeContext } from './code-context';
import { scanCodeHistory, streamCodebase } from './code-worker';
import { privateDirectory } from './filesystem';
import type { GraphRequest, GraphResult } from './graph';
import { digest, projectScope, relativeFile, safeText, visibleText, type ProjectScope } from './scope';

export const codeMode = z.enum(['committed', 'effective']);
const queryPath = z.string().min(1).max(300);
export const codeSymbolId = z.string().min(1).max(160).regex(/^[a-z\d._:-]+$/i);
export const codeSearchInput = z.object({
  query: z.string().trim().min(1).max(80), limit: z.number().int().min(1).max(MAX_CODE_RESULTS).optional(), mode: codeMode.optional(),
}).strict();
export const codeFileInput = z.object({ path: queryPath, mode: codeMode.optional() }).strict();
export const codeSymbolInput = z.object({ id: codeSymbolId, mode: codeMode.optional() }).strict();
export const codeHistoryInput = z.object({ path: queryPath, limit: z.number().int().min(1).max(250).optional() }).strict();
export const codeExploreInput = z.object({
  path: queryPath.optional(), symbolId: codeSymbolId.optional(),
  direction: z.enum(['incoming', 'outgoing', 'both']).optional(),
  kinds: z.array(z.enum(CODE_RELATIONS)).max(CODE_RELATIONS.length).optional(),
  depth: z.number().int().min(1).max(CODE_DEPTH).optional(),
  limit: z.number().int().min(1).max(MAX_CODE_RESULTS).optional(),
}).strict().refine(input => Boolean(input.path) !== Boolean(input.symbolId), 'Choose one file or symbol.');

const prefix = z.string().trim().min(1).max(240).transform(value => relativeFile(value.replace(/[\\/]+$/, '')))
  .refine((value): value is string => !!value, 'Choose a safe project-relative path prefix.');
const prefixes = z.array(prefix).max(32);
const policySchema = z.object({
  enabled: z.boolean(), automatic: z.boolean(), paused: z.boolean(),
  include: prefixes, exclude: prefixes, untracked: z.boolean(), context: z.boolean().optional(),
}).strict();
const projectId = z.string().regex(/^[a-f\d]{64}$/);

const MAX_BUILDS = 2;
const MAX_ACTIVE = 32;
const MAX_CLEANUPS = 12;
const NOTIFY_MS = 300;
const TICK_MS = 1000;
const DEBOUNCE_MS = 1500;
const RECONCILE_MS = 45_000;
const ACTIVE_MS = 8 * 60_000;
const MAX_PROMPT_LOOKUPS = 4;

type Scoped = { rt: SessionRuntime; scope: ProjectScope; check: () => void };
type Settings = Record<string, CodeIndexPolicy>;
type Build = {
  scope: ProjectScope;
  mode: CodeMode;
  controller: AbortController;
  automatic: boolean;
  promise: Promise<CodeProductionStatus>;
  progress: CodeProgress;
  notified: number;
};
type Active = { rt: WeakRef<SessionRuntime>; at: number; due: number; root?: string };
type EventStamp = { serial: number; at: number };
type Meta = { error: string };
type Query = <T extends GraphResult>(scope: ProjectScope, operation: GraphRequest, check?: () => void) => Promise<T>;
type ContextResult = { text: string; delivery: CodeContextDelivery; accept(): void };

function sameScope(a: ProjectScope, b: ProjectScope) {
  return a.id === b.id && a.branch === b.branch && a.worktree === b.worktree && a.root === b.root && a.commitSha === b.commitSha;
}

function keyOf(scope: ProjectScope) {
  return digest(scope.id, scope.branch === 'detached' ? scope.commitSha : scope.branch, scope.worktree);
}

function safePath(value: string) {
  const file = relativeFile(value);
  if (!file) throw new Error('Choose a non-sensitive project-relative file.');
  return file;
}

function selectedMode(value?: CodeMode): CodeMode { return codeMode.parse(value ?? 'committed'); }
function isSemantic(index: CodeIndexSummary): index is CodeGenerationSummary { return 'generation' in index; }

function rules(policy: Readonly<CodeIndexPolicy>, mode: CodeMode) {
  return {
    include: [...new Set(policy.include)].sort(), exclude: [...new Set(policy.exclude)].sort(),
    untracked: mode === 'effective' && policy.untracked,
  };
}

function rulesKey(policy: Readonly<CodeIndexPolicy>, mode: CodeMode) {
  return digest('code-filter-v1', JSON.stringify(rules(policy, mode)));
}

function rulesMatch(index: CodeIndexSummary, policy: CodeIndexPolicy, mode: CodeMode) {
  const available = isSemantic(index) && index.rulesKey || rulesKey(DEFAULT_CODE_POLICY, mode);
  return available === rulesKey(policy, mode);
}

function contains(root: string, candidate: string) {
  const relative = path.relative(root, candidate);
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
}

export class CodeIntelligence {
  private readonly file: string;
  private settings?: Promise<Settings>;
  private cache: Settings = {};
  private settingsTail = Promise.resolve();
  private allowAutomatic: boolean;
  private allowContext: boolean;
  private promptLookups = 0;
  private delivered = new WeakMap<SessionRuntime, { key: string; ids: Set<string> }>();
  private closed = false;
  private active = new Map<string, Active>();
  private timer?: NodeJS.Timeout;
  private ticking = false;
  private builds = new Map<string, Build>();
  private clearing = new Set<string>();
  private cleanup = new Set<Promise<void>>();
  private metadata = new Map<string, Meta>();
  private changes = new Map<string, EventStamp>();
  private captures = new Map<string, number>();
  private observers = new Map<string, { rt: WeakRef<SessionRuntime>; root: string }>();
  private checkout = new WeakMap<SessionRuntime, { cwd: string; root: string }>();
  private serial = 0;

  constructor(private root: string, private query: Query, private guard: (rt: SessionRuntime, agent: boolean) => () => void,
      private notify: (rt: SessionRuntime) => void, private isCurrent: (rt: SessionRuntime) => boolean,
      private onScreen: (rt: SessionRuntime) => boolean) {
    this.file = path.join(root, 'code-policies.json');
    this.allowAutomatic = existsSync(this.file);
    this.allowContext = this.allowAutomatic;
  }

  private policies() {
    return this.settings ??= this.readPolicies().then(policies => {
      this.updateCache(policies);
      return policies;
    }).catch(error => {
      this.settings = undefined;
      throw error;
    });
  }

  private updateCache(policies: Settings) {
    this.cache = policies;
    this.allowAutomatic = Object.values(policies).some(policy => policy.enabled && policy.automatic && !policy.paused);
    this.allowContext = Object.values(policies).some(policy => policy.enabled && policy.context);
  }

  private async readPolicies(): Promise<Settings> {
    try {
      if (!(await lstat(this.root)).isDirectory()) throw new Error('Invalid settings directory.');
      const stat = await lstat(this.file);
      if (!stat.isFile() || stat.size > 1_000_000) throw new Error('Invalid settings file.');
      return z.record(projectId, policySchema).parse(JSON.parse(await readFile(this.file, 'utf8'))) as Settings;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw new Error('Codebase indexing settings could not be read.');
    }
  }

  private policy(scope: ProjectScope): CodeIndexPolicy { return this.cache[scope.id] ?? { ...DEFAULT_CODE_POLICY }; }

  private async resolve(rt: SessionRuntime, agent = false, deadline?: () => void): Promise<Scoped> {
    const checkSession = this.guard(rt, agent);
    const check = () => {
      checkSession();
      if (this.closed || !this.isCurrent(rt)) throw new Error('The codebase session is no longer attached.');
    };
    check();
    deadline?.();
    const scope = await projectScope(rt.meta);
    if (!scope?.git || !scope.commitSha) throw new Error('Choose a Git project with a committed revision to index its code.');
    check();
    deadline?.();
    await this.policies();
    check();
    this.checkout.set(rt, { cwd: rt.meta.cwd, root: scope.root });
    return { rt, scope, check };
  }

  private async verify(scoped: Scoped) {
    const { rt, scope, check } = scoped;
    check();
    const current = await projectScope(rt.meta);
    check();
    if (!current || !sameScope(scope, current)) throw new Error('The project or Git revision changed. Refresh the codebase index.');
  }

  private allowed(scoped: Scoped) {
    scoped.check();
    if (!this.policy(scoped.scope).enabled) throw new Error('Codebase indexing is disabled for this project.');
  }

  private metaKey(scope: ProjectScope, mode: CodeMode) { return keyOf(scope) + ':' + mode; }

  private setMeta(scope: ProjectScope, mode: CodeMode, meta?: Meta) {
    const key = this.metaKey(scope, mode);
    this.metadata.delete(key);
    if (meta) this.metadata.set(key, meta);
    if (this.metadata.size > 100) this.metadata.delete(this.metadata.keys().next().value!);
  }

  private noteChange(cwd: string) {
    if (!cwd || this.closed) return;
    const key = path.resolve(cwd);
    this.changes.delete(key);
    this.changes.set(key, { serial: ++this.serial, at: Date.now() });
    if (this.changes.size > 100) this.changes.delete(this.changes.keys().next().value!);
    for (const [id, observer] of this.observers) {
      const rt = observer.rt.deref();
      if (!rt || !this.isCurrent(rt)) this.observers.delete(id);
      else if (this.onScreen(rt) && contains(observer.root, key)) this.notify(rt);
    }
  }

  private lastChange(scope: ProjectScope) {
    for (const [cwd, event] of [...this.changes].reverse()) if (contains(scope.root, cwd)) return event;
  }

  private stale(scoped: Scoped, mode: CodeMode, index: CodeIndexSummary) {
    const { scope } = scoped;
    if (index.commit !== scope.commitSha || !rulesMatch(index, this.policy(scope), mode)) return true;
    if (mode !== 'effective' || !isSemantic(index)) return false;
    const event = this.lastChange(scope);
    if (!event) return false;
    const captured = this.captures.get(index.generation);
    return captured === undefined ? event.at >= index.indexedAt : event.serial > captured;
  }

  private async index(scoped: Scoped, mode: CodeMode): Promise<CodeIndexSummary | null> {
    const check = () => this.allowed(scoped);
    const semantic = await this.query<CodeGenerationSummary | null>(scoped.scope, { type: 'code.semanticStatus', mode }, check);
    if (semantic || mode !== 'committed') return semantic;
    return this.query<CodeIndexSummary | null>(scoped.scope, { type: 'code.status' }, check);
  }

  private async statusOf(scoped: Scoped, mode: CodeMode): Promise<CodeProductionStatus> {
    const { scope } = scoped;
    const policy = this.policy(scope);
    if (!policy.enabled) return { state: 'disabled', policy };
    const job = this.builds.get(keyOf(scope));
    const meta = this.metadata.get(this.metaKey(scope, mode));
    const details = { policy, progress: job?.mode === mode ? job.progress : undefined, lastError: meta?.error };
    const index = await this.index(scoped, mode);
    await this.verify(scoped);
    const currentCommit = scope.commitSha;
    if (!index) return { state: 'not-indexed', currentCommit, ...details };
    if (mode === 'effective') {
      this.observers.delete(scoped.rt.id);
      this.observers.set(scoped.rt.id, { rt: new WeakRef(scoped.rt), root: scope.root });
      if (this.observers.size > MAX_ACTIVE) this.observers.delete(this.observers.keys().next().value!);
    }
    return { state: this.stale(scoped, mode, index) ? 'stale' : 'ready', currentCommit, index, ...details };
  }

  async status(rt: SessionRuntime, requested?: CodeMode): Promise<CodeProductionStatus> {
    const mode = selectedMode(requested);
    let policy = { ...DEFAULT_CODE_POLICY };
    try {
      const scoped = await this.resolve(rt);
      policy = this.policy(scoped.scope);
      if (policy.automatic && this.onScreen(rt)) this.activate(rt);
      return await this.statusOf(scoped, mode);
    } catch (error) {
      return { state: 'unavailable', error: visibleText((error as Error).message), policy };
    }
  }

  async configure(rt: SessionRuntime, patch: Partial<CodeIndexPolicy>): Promise<CodeProductionStatus> {
    const update = policySchema.partial().parse(patch) as Partial<CodeIndexPolicy>;
    const scoped = await this.resolve(rt);
    const task = this.settingsTail.then(async () => {
      const all = await this.policies();
      const old = this.policy(scoped.scope);
      const policy = { ...old, ...update };
      const directory = await privateDirectory(path.dirname(this.root), this.root);
      await this.verify(scoped);
      const next = { ...all, [scoped.scope.id]: policy };
      await writeDurable(path.join(directory, path.basename(this.file)), JSON.stringify(next), { mode: 0o600 });
      this.settings = Promise.resolve(next);
      this.updateCache(next);
      for (const job of this.builds.values()) {
        if (job.scope.id !== scoped.scope.id) continue;
        const changed = rulesKey(old, job.mode) !== rulesKey(policy, job.mode);
        if (!policy.enabled || changed || job.automatic && (!policy.automatic || policy.paused)) job.controller.abort();
      }
    });
    this.settingsTail = task.catch(() => {});
    await task;
    this.activate(rt);
    const tracked = this.active.get(rt.id);
    if (tracked) tracked.due = Date.now() + DEBOUNCE_MS;
    this.notify(rt);
    return this.status(rt);
  }

  async build(rt: SessionRuntime, requested?: CodeMode): Promise<CodeProductionStatus> {
    const mode = selectedMode(requested);
    return this.start(await this.resolve(rt), mode, false);
  }

  private start(scoped: Scoped, mode: CodeMode, automatic: boolean): Promise<CodeProductionStatus> {
    const { rt, scope } = scoped;
    this.allowed(scoped);
    const policy = this.policy(scope);
    if (automatic && (!policy.automatic || policy.paused)) return this.statusOf(scoped, mode);
    const key = keyOf(scope);
    const existing = this.builds.get(key);
    if (existing?.mode === mode) return existing.promise;
    if (existing || this.builds.size >= MAX_BUILDS || this.clearing.has(key)) throw new Error('Codebase indexing is busy. Try again shortly.');
    const controller = new AbortController();
    const job: Build = {
      scope, mode, controller, automatic, progress: { stage: 'discovering', completed: 0 }, notified: Date.now(),
      promise: Promise.resolve().then(() => this.buildGeneration(scoped, job, policy)).finally(() => {
        this.builds.delete(key);
        this.notify(rt);
      }).then(() => this.statusOf(scoped, mode)),
    };
    this.builds.set(key, job);
    this.notify(rt);
    return job.promise;
  }

  private async buildGeneration(scoped: Scoped, job: Build, policy: CodeIndexPolicy) {
    const { rt, scope } = scoped;
    const { mode, controller: { signal } } = job;
    const generation = randomUUID();
    const key = rulesKey(policy, mode);
    const start = this.lastChange(scope)?.serial ?? 0;
    let staged = false;
    let published = false;
    let pendingStage: Promise<{ retired?: string }> | undefined;
    const check = () => {
      signal.throwIfAborted();
      this.allowed(scoped);
      const current = this.policy(scope);
      if (key !== rulesKey(current, mode) || job.automatic && (!current.automatic || current.paused)) throw new Error('Codebase indexing settings changed.');
    };
    const progress = (value: CodeProgress) => {
      job.progress = value;
      if (Date.now() - job.notified < NOTIFY_MS) return;
      job.notified = Date.now();
      this.notify(rt);
    };
    try {
      const current = await this.query<CodeGenerationSummary | null>(scope, { type: 'code.semanticStatus', mode }, check);
      const manifest = await streamCodebase(scope.root, scope.commitSha, {
        mode, ...rules(policy, mode),
      }, {
        progress,
        manifest: async value => {
          await this.verify(scoped);
          check();
          if (value.fingerprint === current?.fingerprint && rulesMatch(current, policy, mode)) return false;
          pendingStage = this.query<{ retired?: string }>(scope, { type: 'code.stage', generation, manifest: { ...value, rulesKey: key } }, check);
          const displaced = await pendingStage;
          staged = true;
          if (displaced?.retired) this.collect(scope, displaced.retired);
        },
        batch: async files => {
          if (!staged) throw new Error('The codebase batch arrived before its manifest.');
          await this.query(scope, { type: 'code.batch', generation, files }, check);
        },
      }, signal);
      await this.verify(scoped);
      check();
      let active = current?.generation;
      if (staged) {
        progress({ stage: 'publishing', completed: manifest.fileCount, total: manifest.fileCount });
        const result = await this.query<CodePublication>(scope, { type: 'code.publish', generation, files: manifest.fileCount }, check);
        published = true;
        active = result.index.generation;
        if (result.retired) this.collect(scope, result.retired);
      }
      if (mode === 'effective' && active) {
        this.captures.delete(active);
        this.captures.set(active, start);
        if (this.captures.size > 100) this.captures.delete(this.captures.keys().next().value!);
      }
      this.setMeta(scope, mode);
    } catch (error) {
      if (signal.aborted) return;
      this.setMeta(scope, mode, { error: visibleText((error as Error).message).slice(0, 240) });
      if (!job.automatic) throw error;
    } finally {
      if (pendingStage && !published) {
        // An abort can end the worker stream while its manifest hook awaits the database.
        // Wait for that owner request before revoking the staging token.
        await pendingStage.catch(() => {});
        await this.query(scope, { type: 'code.abort', generation }).catch(() => {});
        this.collect(scope, generation);
      }
    }
  }

  private collect(scope: ProjectScope, generation: string) {
    if (this.closed || this.cleanup.size >= MAX_CLEANUPS) return;
    const job = Promise.resolve().then(async () => {
      // Allow foreground reads between bounded owner transactions.
      for (let i = 0; i < 700 && !this.closed; i++) {
        const result = await this.query<{ more: boolean }>(scope, { type: 'code.collect', generation });
        if (!result.more) return;
        await new Promise<void>(resolve => setTimeout(resolve, 20));
      }
    }).catch(() => {}).finally(() => this.cleanup.delete(job));
    this.cleanup.add(job);
  }

  async cancel(rt: SessionRuntime): Promise<CodeProductionStatus> {
    const scoped = await this.resolve(rt);
    const job = this.builds.get(keyOf(scoped.scope));
    job?.controller.abort();
    if (job) await job.promise.catch(() => {});
    return this.status(rt);
  }

  async clear(rt: SessionRuntime, requested?: CodeMode): Promise<CodeProductionStatus> {
    const mode = selectedMode(requested);
    const scoped = await this.resolve(rt);
    const key = keyOf(scoped.scope);
    if (this.clearing.has(key)) throw new Error('This codebase index is already being cleared.');
    this.clearing.add(key);
    try {
      const job = this.builds.get(key);
      job?.controller.abort();
      if (job) await job.promise.catch(() => {});
      await this.verify(scoped);
      const result = await this.query<{ retired?: string }>(scoped.scope, { type: 'code.semanticClear', mode }, scoped.check);
      if (result?.retired) this.collect(scoped.scope, result.retired);
      if (mode === 'committed') await this.query(scoped.scope, { type: 'code.clear' }, scoped.check);
      this.setMeta(scoped.scope, mode);
      this.notify(rt);
      return this.status(rt, mode);
    } finally {
      this.clearing.delete(key);
    }
  }

  private async ready(rt: SessionRuntime, agent: boolean, requested?: CodeMode) {
    const mode = selectedMode(requested);
    const scoped = await this.resolve(rt, agent);
    const index = await this.index(scoped, mode);
    if (!index) throw new Error('Build the codebase index from the Context panel first.');
    if (this.stale(scoped, mode, index)) {
      throw new Error('The codebase index is out of date. Refresh it from the Context panel.');
    }
    return { scoped, index, mode, check: () => this.allowed(scoped) };
  }

  private async read<T extends GraphResult>(ready: Awaited<ReturnType<CodeIntelligence['ready']>>, request: GraphRequest) {
    const { scoped, mode, index, check } = ready;
    const result = await this.query<T>(scoped.scope, request, check);
    await this.verify(scoped);
    check();
    const latest = await this.index(scoped, mode);
    if (!latest || (isSemantic(index) ? !isSemantic(latest) || index.generation !== latest.generation : latest.indexedAt !== index.indexedAt)) {
      throw new Error('The codebase index changed during this request. Try again.');
    }
    await this.verify(scoped);
    check();
    if (this.stale(scoped, mode, index)) throw new Error('The codebase index is out of date. Refresh it from the Context panel.');
    return result;
  }

  async search(rt: SessionRuntime, input: unknown, agent = false): Promise<CodeSearchResult> {
    const args = codeSearchInput.parse(input);
    const ready = await this.ready(rt, agent, args.mode);
    const query = safeText(args.query, 80);
    const limit = args.limit ?? 20;
    const matches = isSemantic(ready.index)
      ? await this.read<CodeSymbolResult[]>(ready, { type: 'code.semanticSearch', mode: ready.mode, query, limit })
      : await this.read<CodeSymbolMatch[]>(ready, { type: 'code.symbols', query, limit });
    return { index: ready.index, matches };
  }

  async fileView(rt: SessionRuntime, input: unknown, agent = false): Promise<CodeFileResult> {
    const args = codeFileInput.parse(input);
    const file = safePath(args.path);
    const ready = await this.ready(rt, agent, args.mode);
    if (!isSemantic(ready.index)) {
      return { index: ready.index, file: await this.read<CodeFileView | null>(ready, { type: 'code.file', path: file }) };
    }
    const result = await this.read<CodeFileInspection | null>(ready, { type: 'code.inspect', mode: ready.mode, path: file });
    return { index: ready.index, file: result && {
      path: result.file.path, symbols: result.symbols, dependencies: [...new Set(result.imports.flatMap(row => row.target ? [row.target] : []))],
      importers: result.importers, memoryIds: result.memoryIds,
    } };
  }

  private async semantic(rt: SessionRuntime, mode: CodeMode | undefined, agent: boolean) {
    const ready = await this.ready(rt, agent, mode);
    if (!isSemantic(ready.index)) throw new Error('Refresh the codebase index to enable semantic inspection.');
    return { ...ready, index: ready.index };
  }

  async inspect(rt: SessionRuntime, requested: unknown, mode?: CodeMode): Promise<CodeFileInspectionResult> {
    const file = safePath(codeFileInput.parse({ path: requested }).path);
    const ready = await this.semantic(rt, mode, false);
    return { index: ready.index, file: await this.read<CodeFileInspection | null>(ready, { type: 'code.inspect', mode: ready.mode, path: file }) };
  }

  async symbol(rt: SessionRuntime, id: unknown, mode?: CodeMode, agent = false): Promise<CodeSymbolInspection> {
    const symbol = codeSymbolId.parse(id);
    const ready = await this.semantic(rt, mode, agent);
    return this.read<CodeSymbolInspection>(ready, { type: 'code.symbol', mode: ready.mode, id: symbol });
  }

  async resolveMemorySymbols(rt: SessionRuntime, ids: string[], mode: CodeMode | undefined, agent: boolean) {
    const ready = await this.semantic(rt, mode, agent);
    const files = new Set<string>();
    for (const id of new Set(ids)) {
      const inspection = await this.read<CodeSymbolInspection>(ready, { type: 'code.symbol', mode: ready.mode, id });
      if (!inspection.symbol) throw new Error('Choose a symbol from the current codebase generation.');
      files.add(inspection.symbol.path);
    }
    return [...files];
  }

  async impact(rt: SessionRuntime, requested: unknown, mode?: CodeMode, agent = false): Promise<CodeImpactResult> {
    const options: CodeExplore = codeExploreInput.parse(requested);
    if (options.path) options.path = safePath(options.path);
    const ready = await this.semantic(rt, mode, agent);
    const result = await this.read<CodeImpactResult | null>(ready, { type: 'code.impact', mode: ready.mode, options });
    if (!result) throw new Error('That file or symbol is unavailable in this codebase generation.');
    return result;
  }

  async history(rt: SessionRuntime, input: unknown, agent = false): Promise<CodeHistoryWindow> {
    const args = codeHistoryInput.parse(input);
    const file = safePath(args.path);
    const ready = await this.ready(rt, agent, 'committed');
    const { scoped, check } = ready;
    const view = isSemantic(ready.index)
      ? await this.read<CodeFileInspection | null>(ready, { type: 'code.inspect', mode: 'committed', path: file })
      : await this.read<CodeFileView | null>(ready, { type: 'code.file', path: file });
    if (!view) throw new Error('Choose a file in the committed codebase index.');
    const limit = args.limit ?? 100;
    const cached = await this.read<CodeHistoryWindow | null>(ready, { type: 'code.historyRead', path: file, limit });
    if (cached) return cached;
    const window = await scanCodeHistory(scoped.scope.root, scoped.scope.commitSha, file, limit);
    await this.verify(scoped);
    check();
    return this.read<CodeHistoryWindow>(ready, { type: 'code.historySave', path: file, window });
  }

  async beforePrompt(rt: SessionRuntime, text: string): Promise<ContextResult | undefined> {
    if (!this.allowContext || this.closed || this.promptLookups >= MAX_PROMPT_LOOKUPS || rt.turnActive ||
        rt.meta.options?.readOnly || isSlashCommand(text)) return;
    const candidates = codeContextCandidates(text);
    if (!candidates.paths.length && !candidates.terms.length) return;

    const started = performance.now();
    let expired = false;
    let timer: NodeJS.Timeout | undefined;
    const cutoff = new Promise<undefined>(resolve => {
      timer = setTimeout(() => { expired = true; resolve(undefined); }, CODE_CONTEXT_WAIT_MS);
    });
    const checkDeadline = () => {
      if (expired || performance.now() - started >= CODE_CONTEXT_WAIT_MS) throw new Error('Code context lookup expired.');
    };
    this.promptLookups++;
    const search = this.promptContext(rt, candidates, checkDeadline).catch(() => undefined).finally(() => { this.promptLookups--; });
    try {
      return await Promise.race([search, cutoff]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async promptContext(rt: SessionRuntime, candidates: ReturnType<typeof codeContextCandidates>, checkDeadline: () => void): Promise<ContextResult | undefined> {
    const scoped = await this.resolve(rt, true, checkDeadline);
    const { scope } = scoped;
    const checkAccess = () => {
      this.allowed(scoped);
      if (!this.policy(scope).context || rt.meta.options?.readOnly) throw new Error('Automatic code context is disabled.');
    };
    const check = () => { checkDeadline(); checkAccess(); };
    check();
    const current = () => {
      check();
      return this.query<CodeGenerationSummary | null>(scope, { type: 'code.semanticStatus', mode: 'committed' }, check);
    };
    const index = await current();
    check();
    if (!index?.complete || this.stale(scoped, 'committed', index)) return;
    const key = digest(scope.id, scope.worktree, scope.branch, index.generation, rt.meta.provider, rt.meta.accountId ?? '', String(rt.processGeneration));
    const previous = this.delivered.get(rt);
    const seen = previous?.key === key ? previous.ids : new Set<string>();
    const files = candidates.paths.filter(file => !seen.has('file:' + file)).map(path =>
      this.query<CodeFileInspection | null>(scope, { type: 'code.inspect', mode: 'committed', path }, check)
        .then(result => result ? [codeFileContext(result)] : []));
    const symbols = candidates.terms.map(query =>
      this.query<CodeSymbolResult[]>(scope, { type: 'code.semanticSearch', mode: 'committed', query, limit: 4 }, check)
        .then(matches => matches.map(result => codeSymbolContext(result, query))));
    const observed = (await Promise.all([...files, ...symbols])).flat();
    const packet = packCodeContext(index, observed.filter(row => row !== undefined), seen);
    if (!packet) return;
    check();
    await this.verify(scoped);
    const latest = await current();
    check();
    if (latest?.generation !== index.generation || !latest.complete || this.stale(scoped, 'committed', latest)) return;

    return {
      text: packet.text,
      delivery: { generation: index.generation, commit: index.commit, at: Date.now(), paths: packet.paths, text: packet.text },
      accept: () => {
        try { checkAccess(); } catch { return; }
        const current = this.delivered.get(rt);
        const ids = [...(current?.key === key ? current.ids : seen), ...packet.ids].slice(-64);
        this.delivered.set(rt, { key, ids: new Set(ids) });
      },
    };
  }

  activate(rt: SessionRuntime, changed = false) {
    if (this.closed || !rt.meta.cwd || rt.meta.archived || rt.meta.chat || rt.meta.custom) return;
    const checkout = this.checkout.get(rt);
    if (changed) this.noteChange(checkout?.cwd === rt.meta.cwd ? checkout.root : rt.meta.cwd);
    if (!this.allowAutomatic) return;
    const now = Date.now();
    const active = this.active.get(rt.id) ?? { rt: new WeakRef(rt), at: now, due: now + DEBOUNCE_MS };
    active.rt = new WeakRef(rt);
    active.at = now;
    if (changed) active.due = now + DEBOUNCE_MS;
    this.active.delete(rt.id);
    this.active.set(rt.id, active);
    if (this.active.size > MAX_ACTIVE) this.active.delete(this.active.keys().next().value!);
    this.timer ??= setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  gitChanged(cwd: string) {
    this.noteChange(cwd);
    if (!this.allowAutomatic) return;
    // An arbitrary Git path never grants access. Reuse trusted, already active session scopes.
    for (const active of this.active.values()) {
      const rt = active.rt.deref();
      if (!rt) continue;
      const root = active.root ?? rt.meta.cwd;
      if (!contains(root, cwd)) continue;
      active.due = Date.now() + DEBOUNCE_MS;
    }
  }

  private async tick() {
    if (this.ticking || this.closed) return;
    this.ticking = true;
    try {
      const now = Date.now();
      let attempts = 0;
      for (const [id, active] of [...this.active]) {
        const rt = active.rt.deref();
        if (!this.allowAutomatic || !rt || !this.isCurrent(rt) || rt.meta.archived || now - active.at > ACTIVE_MS && !this.onScreen(rt)) {
          this.active.delete(id);
          continue;
        }
        if (active.due > now || this.builds.size >= MAX_BUILDS || attempts++ >= MAX_BUILDS) continue;
        active.due = now + RECONCILE_MS;
        try {
          const scoped = await this.resolve(rt);
          const { scope } = scoped;
          active.root = scope.root;
          const policy = this.policy(scope);
          if (!policy.enabled || !policy.automatic || policy.paused) { this.active.delete(id); continue; }
          if (this.builds.has(keyOf(scope)) || this.clearing.has(keyOf(scope))) {
            active.due = Date.now() + DEBOUNCE_MS;
            continue;
          }
          const current = await this.query<CodeGenerationSummary | null>(scope, { type: 'code.semanticStatus', mode: 'committed' }, scoped.check);
          const mode = !current || this.stale(scoped, 'committed', current)
            ? 'committed' : 'effective';
          if (mode === 'committed') active.due = Date.now() + DEBOUNCE_MS;
          void this.start(scoped, mode, true).catch(() => {});
        } catch { /* The next active reconciliation may succeed. */ }
      }
      if (!this.active.size) { clearInterval(this.timer); this.timer = undefined; }
    } finally {
      this.ticking = false;
    }
  }

  async dispose() {
    this.closed = true;
    clearInterval(this.timer);
    const jobs = [...this.builds.values()];
    for (const job of jobs) job.controller.abort();
    await Promise.allSettled([this.settingsTail, ...this.cleanup, ...jobs.map(job => job.promise)]);
  }
}
