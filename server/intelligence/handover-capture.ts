import path from 'node:path';
import { z } from 'zod';
import type {
  CheckpointEvidence, CheckpointReason, CheckpointReport, HandoverCheckpoint, HandoverTask, HandoverWorkspace, TaskProgress, TaskRequirement,
} from '../../shared/handover';
import type { SessionMeta, TimelineItem, Todo, ToolItem, TurnItem, UserItem } from '../../shared/protocol';
import { syntheticOf } from '../../shared/synthetic';
import { isSlashCommand } from '../core/move-context';
import type { SessionRuntime } from '../core/runtime';
import { captureWorkspace, handoverFile, handoverWorkspacePath, unavailableWorkspace } from './handover-workspace';
import { digest, relativeFile, visibleText, type ProjectScope } from './scope';

export { captureWorkspace } from './handover-workspace';

const MAX_STEPS = 180;
const MAX_FILES = 16;
const MAX_PROGRESS = 20;
const MAX_EVIDENCE = 10;

export function handoverTextField(input: string, max: number) {
  const plain = input.slice(0, max + 512).normalize('NFKC').replace(/\p{Cf}/gu, '');
  const value = visibleText(plain.replace(/[\u0000-\u001f\u007f]/g, ' ')).replace(/\s+/g, ' ').trim();
  if (!value) return;
  return value.length > max ? value.slice(0, max - 1).trimEnd() + '…' : value;
}

const progressInput = z.array(z.string().min(1).max(280)).max(8).optional();
export const checkpointReportSchema = z.object({
  completed: progressInput, ongoing: progressInput, blockers: progressInput, outstanding: progressInput,
  files: z.array(z.string().max(300).refine(handoverFile)).max(MAX_FILES).optional(),
  symbols: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(MAX_FILES).optional(),
}).strict();

export function checkpointReport(input: unknown): CheckpointReport {
  return checkpointReportSchema.parse(input);
}

function sortedProgress(todos: TaskProgress[], report?: CheckpointReport) {
  const collected: TaskProgress[] = [];
  const texts = new Set<string>();
  function add(value: string, state: TaskProgress['state'], source: TaskProgress['source']) {
    const text = handoverTextField(value, 280);
    if (!text || texts.has(text)) return;
    texts.add(text);
    collected.push({ text, state, source });
  }
  const authored = [
    ['blocked', report?.blockers], ['in_progress', report?.ongoing],
    ['planned', report?.outstanding], ['implemented', report?.completed],
  ] as const;
  for (const [state, list] of authored) for (const text of list ?? []) add(text, state, 'agent');
  for (const todo of todos) add(todo.text, todo.state, 'todo');
  return collected.slice(0, MAX_PROGRESS);
}

/** Recognize simple verification commands. Arbitrary shell strings remain generic command outcomes. */
function commandCategory(command: string): CheckpointEvidence['category'] {
  if (command.length > 200 || /[\r\n;|&<>`$]/.test(command)) return 'command';
  const argv = command.trim();
  if (/^(?:(?:pnpm|npm|yarn|bun)\s+(?:run\s+)?test\b|node\s+(?:(?:--experimental-strip-types|--no-warnings)\s+)*--test\b|go\s+test\b|cargo\s+test\b|(?:pytest|vitest)\b|pnpm\s+exec\s+vitest\b)/.test(argv)) return 'test';
  if (/^(?:(?:pnpm|npm|yarn|bun)\s+(?:run\s+)?(?:typecheck|type-check)\b|(?:pnpm\s+exec\s+)?tsc\b)/.test(argv)) return 'typecheck';
  if (/^(?:(?:pnpm|npm|yarn|bun)\s+(?:run\s+)?lint\b|(?:pnpm\s+exec\s+)?eslint\b)/.test(argv)) return 'lint';
  if (/^(?:(?:pnpm|npm|yarn|bun)\s+(?:run\s+)?build\b|cargo\s+build\b|go\s+build\b)/.test(argv)) return 'build';
  return 'command';
}

type CommandEvidence = CheckpointEvidence & { cwd?: string };

function evidenceFor(item: ToolItem, sessionId: string, scope: ProjectScope): CommandEvidence | undefined {
  if (item.kind !== 'bash' || ['pending', 'running', 'awaiting', 'denied'].includes(item.status)) return;
  const category = commandCategory(item.detail.command ?? '');
  const rawExit = item.result?.exitCode;
  const exitCode = typeof rawExit === 'number' && Number.isSafeInteger(rawExit) && rawExit >= 0 && rawExit <= 65_535 ? rawExit : undefined;
  const outcome = item.result?.interrupted || item.status === 'cancelled' ? 'interrupted'
    : item.result?.isError || item.status === 'error' || exitCode !== undefined && exitCode > 0 ? 'failed'
      : exitCode === 0 && item.status === 'done' ? 'succeeded' : 'unknown';
  return {
    id: digest('handover-evidence', scope.id, sessionId, item.id), itemId: handoverTextField(item.id, 220) ?? '', category, outcome,
    ...(exitCode !== undefined ? { exitCode } : {}),
    ...(item.detail.cwd ? { cwd: path.relative(scope.root, path.resolve(scope.root, item.detail.cwd)).split(path.sep).join('/') } : {}),
  };
}

function editedPaths(items: readonly TimelineItem[], root: string): string[] {
  const files = new Set<string>();
  for (const item of items) {
    if (item.type !== 'tool' || item.parentId || item.status !== 'done' || item.result?.isError || item.result?.interrupted) continue;
    const diff = item.result?.diff;
    const edits = diff?.length ? diff.slice(0, MAX_FILES).flatMap(change => change.withheld ? [] : [change.path, change.oldPath])
      : item.kind === 'edit' || item.kind === 'write' ? [item.detail.path] : [];
    for (const input of edits) {
      if (!input) continue;
      const value = relativeFile(path.isAbsolute(input) ? path.relative(root, input) : input);
      if (value && handoverFile(value)) files.add(value);
      if (files.size === MAX_FILES) return [...files];
    }
  }
  return [...files];
}

interface CaptureOptions {
  scope: ProjectScope;
  from?: number;
  until?: number;
  turnId?: string;
  eventId?: string;
  report?: CheckpointReport;
  candidate?: TaskRequirement;
  baseline?: Promise<HandoverWorkspace>;
  maxItems?: number;
  source?: Pick<SessionMeta, 'provider' | 'model'>;
  todos?: readonly Todo[];
}

function localUser(item: UserItem) {
  return !item.remote && !item.phoneSender && !item.parentId && !item.until && item.state !== 'queued' &&
    !syntheticOf(item) && !isSlashCommand(item.text);
}

/** Recover only a bounded region owned by a settled, local personal input. */
function captureRegion(items: readonly TimelineItem[], from: number | undefined, until: number, budget: number) {
  const first = Math.max(0, until - budget);
  const recent = items.slice(first, until);
  const head = recent.findLastIndex(item => item.type === 'user' && !item.parentId);
  const input = recent[head];
  if (input?.type !== 'user' || !localUser(input)) return [];
  const after = Math.max(head + 1, (from ?? first) - first);
  if (recent.slice(head + 1, after).some(item => item.type === 'turn' && !item.parentId)) return [];
  // An unrelated background turn can finish after the personal turn whose user card was last.
  if (from === undefined && recent.slice(after).filter(item => item.type === 'turn' && !item.parentId).length > 1) return [];
  return recent.slice(after);
}

/** Snapshot normalized inputs before the workspace read so a later turn cannot rewrite this checkpoint. */
export async function collectCheckpoint(rt: SessionRuntime, task: HandoverTask, reason: CheckpointReason, options: CaptureOptions): Promise<HandoverCheckpoint> {
  const { scope } = options;
  const createdAt = Date.now();
  const sessionId = rt.id;
  const turnStartedAt = rt.turnStartedAt;
  const { id: taskId, revision: taskRevision } = task;
  const { provider, model } = options.source ?? rt.meta;
  const report = options.report && checkpointReport(options.report);
  const boundary = Math.min(MAX_STEPS, Math.max(1, options.maxItems ?? MAX_STEPS));
  const until = Math.min(rt.items.length, Math.max(0, options.until ?? rt.items.length));
  const items = captureRegion(rt.items, options.from, until, boundary);
  const recentTurn = items.findLast((item): item is TurnItem => item.type === 'turn' && !item.parentId);
  const turn = options.turnId ?? (options.until !== undefined || !rt.turnActive ? recentTurn?.id : undefined);
  const sourceTurnId = turn && handoverTextField(turn, 220);
  const events = items.filter((item): item is ToolItem => item.type === 'tool' && !item.parentId)
    .map(item => evidenceFor(item, sessionId, scope)).filter((item): item is CommandEvidence => !!item);
  const important = events.filter(item => item.category !== 'command' || item.outcome === 'failed' || item.outcome === 'interrupted');
  const candidates = [...important.slice(-MAX_EVIDENCE), ...events.filter(item => !important.includes(item)).slice(-MAX_EVIDENCE)]
    .slice(0, MAX_EVIDENCE);
  // No tool-result event provides a content fingerprint at command completion. Keep a successful
  // exit as a historical observation and leave source compatibility unknown.
  const observed = editedPaths(items, scope.root);
  const todoState = { pending: 'planned', in_progress: 'in_progress', completed: 'implemented' } as const;
  const todos = items.length ? options.todos ?? (until === rt.items.length ? rt.todos : []) : [];
  const todoProgress: TaskProgress[] = todos.slice(0, MAX_PROGRESS).map(todo => ({ text: todo.content, state: todoState[todo.status], source: 'todo' }));
  const progress = sortedProgress(todoProgress, report);
  const candidateText = options.candidate && handoverTextField(options.candidate.text, 1_600);
  const candidateRequirement = candidateText && options.candidate ? { ...options.candidate, text: candidateText } : undefined;
  const possible = [...new Set([...observed, ...(report?.files ?? [])])];
  const [paths, baseline, evidence] = await Promise.all([
    Promise.all(possible.map(file => handoverWorkspacePath(scope.root, file))).then(found => found.filter((file): file is string => !!file)),
    options.baseline?.catch(() => undefined),
    Promise.all(candidates.map(async ({ cwd, ...record }) => !cwd || await handoverWorkspacePath(scope.root, cwd, true) ? record : undefined))
      .then(records => records.filter((record): record is CheckpointEvidence => !!record)),
  ]);
  const observedFiles = paths.filter(file => observed.includes(file));
  const previous = baseline && baseline.worktree === scope.worktree && baseline.commit === scope.commitSha
    ? baseline.changes.map(file => file.path) : [];
  const workspace = await captureWorkspace(scope, paths, previous).catch(() => unavailableWorkspace(scope));
  const files = [...new Set([...paths, ...workspace.changes.map(change => change.path)])].slice(0, MAX_FILES);
  const event = options.eventId ?? (reason === 'manual' || reason === 'agent'
    ? digest(sourceTurnId ?? '', workspace.fingerprint ?? '', JSON.stringify(progress), JSON.stringify(files), JSON.stringify(evidence))
    : sourceTurnId ?? digest(String(turnStartedAt), items.at(-1)?.id ?? ''));
  return {
    id: digest('handover-checkpoint', scope.id, scope.worktree, taskId, sessionId, reason, event),
    taskId, taskRevision, sessionId, sourceTurnId, provider,
    model: handoverTextField(model, 120) ?? '', createdAt, reason, workspace, observedFiles, files,
    symbols: [...new Set(report?.symbols ?? [])], progress, evidence, candidateRequirement,
  };
}
