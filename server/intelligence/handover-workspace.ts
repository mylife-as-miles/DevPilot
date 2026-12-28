import { createHash } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import path from 'node:path';
import type { HandoverWorkspace, WorkspaceChange } from '../../shared/handover';
import { changes, eligibleWorktreePath, hashBlob, inspectCodeWorktree, mergeChanges, type BlobEntry } from './code-source';
import { projectScope, visibleText, type ProjectScope } from './scope';

const MAX_FILES = 320;
const MAX_FILE_BYTES = 384 * 1024;
const MAX_BYTES = 6 * 1024 * 1024;
const MAX_CHANGES = 32;
const BATCH = 8;
const SENSITIVE = /(?:^|\/)(?:\.env[^/]*|\.agent[^/]*|\.opencode|\.docker|\.azure|\.gcloud|\.config|\.kube|\.gnupg|\.netrc|\.npmrc|\.pypirc|\.git-credentials|\.gitconfig|secrets?[^/]*|credentials?[^/]*|private[-_]keys?[^/]*)(?:\/|$)|\.(?:der|jks|key|kdbx|keystore|pem|pkcs12|p12|pfx)$/i;

export function handoverFile(file: string) {
  return eligibleWorktreePath(file) && !SENSITIVE.test(file);
}

/** Validate claimed or observed paths before they can become graph anchors. A deleted path can
 * still identify a file when every remaining ancestor is inside the same worktree. */
export async function handoverWorkspacePath(root: string, file: string, directory = false) {
  if (!handoverFile(file)) return;
  const segments = file.split('/');
  if (segments.length > 24) return;
  let current = root;
  for (const [index, segment] of segments.entries()) {
    current = path.join(current, segment);
    const final = index === segments.length - 1;
    try {
      const currentInfo = await lstat(current);
      if (final && !directory) return currentInfo.isFile() && currentInfo.nlink === 1 ? file : undefined;
      if (!currentInfo.isDirectory()) return;
    } catch (error) {
      return !directory && (error as NodeJS.ErrnoException).code === 'ENOENT' ? file : undefined;
    }
    try { await lstat(path.join(current, '.git')); return; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return; }
  }
  return file;
}

export function unavailableWorkspace(scope: ProjectScope): HandoverWorkspace {
  return {
    branch: visibleText(scope.branch).slice(0, 160), worktree: scope.worktree, commit: scope.commitSha,
    state: 'unknown', completeness: 'unavailable', changes: [],
  };
}

const regular = (entry: BlobEntry) => entry.mode === '100644' || entry.mode === '100755';

async function currentOperation(admin: string): Promise<HandoverWorkspace['operation']> {
  for (const [entry, operation] of [['MERGE_HEAD', 'merge'], ['rebase-merge', 'rebase'], ['rebase-apply', 'rebase'],
    ['CHERRY_PICK_HEAD', 'cherry-pick']] as const) {
    try { await lstat(path.join(admin, entry)); return operation; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  }
}

function selectRegular(entries: Map<string, BlobEntry>) {
  return new Map([...entries].filter(([file, entry]) => handoverFile(file) && regular(entry)));
}

function observedMode(before: BlobEntry | undefined, executable: boolean) {
  return process.platform === 'win32' ? before?.mode ?? '100644' : executable ? '100755' : '100644';
}

/** Read local tracked and untracked metadata without using repository hooks or filters. */
export async function captureWorkspace(scope: ProjectScope, observed: readonly string[] = [], previouslyDirty: readonly string[] = []): Promise<HandoverWorkspace> {
  const fallback = unavailableWorkspace(scope);
  if (!scope.git || !scope.commitSha) return fallback;
  const deadline = performance.now() + 320;
  try {
    const result = await inspectCodeWorktree(scope.root, scope.commitSha, async ({ git, committed, staged, conflicts, untracked, read }) => {
      const [modified, operation] = await Promise.all([
        git.revision(['ls-files', '--modified', '--deleted', '-z'], 512 * 1024).then(output => output.toString('utf8').split('\0')).catch(() => []),
        currentOperation(git.worktree),
      ]);
      const before = selectRegular(committed);
      const index = selectRegular(staged);
      const conflictPaths = [...conflicts].filter(handoverFile);
      const stagedChanges = changes(before, index, conflicts).filter(change => !conflicts.has(change.path));
      const eligibleUntracked = new Set(untracked.filter(handoverFile));
      const priority = [...new Set([...observed, ...previouslyDirty, ...conflictPaths,
        ...stagedChanges.map(change => change.path), ...modified, ...eligibleUntracked, ...index.keys()])]
        .filter(file => handoverFile(file) && (index.has(file) || eligibleUntracked.has(file) || conflicts.has(file)));

      const working = new Map(index);
      const checked = new Set<string>();
      const rawContent = new Map<string, string>();
      let bytes = 0;
      let complete = true;
      // Git setup can consume the time budget on a busy machine. Always verify one
      // bounded batch of priority paths before falling back to Git's unverified report.
      for (let offset = 0; offset < Math.min(priority.length, MAX_FILES);) {
        if (offset > 0 && performance.now() >= deadline) break;
        const remaining = MAX_BYTES - bytes;
        if (remaining < MAX_FILE_BYTES) break;
        const batch = priority.slice(offset, Math.min(offset + Math.min(BATCH, Math.floor(remaining / MAX_FILE_BYTES)), MAX_FILES));
        const results = await Promise.all(batch.map(file => read(file, MAX_FILE_BYTES)));
        offset += batch.length;
        for (const [position, file] of batch.entries()) {
          const value = results[position];
          const original = index.get(file);
          checked.add(file);
          if (!('data' in value)) {
            if (value.skip === 'missing' && !original?.sparse) working.delete(file);
            if (value.skip !== 'nested' && value.skip !== 'missing') complete = false;
            continue;
          }
          bytes += value.data.length;
          // A raw fingerprint detects same-size edits even when checkout line endings are normalized.
          const oid = hashBlob(value.data, scope.commitSha.length);
          rawContent.set(file, oid);
          let comparable = oid;
          if (original && oid !== original.oid && value.data.includes('\r\n') && !value.data.includes(0)) {
            const normalized = hashBlob(Buffer.from(value.data.toString('utf8').replace(/\r\n/g, '\n')), scope.commitSha.length);
            if (normalized === original.oid) comparable = normalized;
          }
          working.set(file, { oid: comparable, mode: observedMode(original, value.executable) });
        }
      }
      complete &&= checked.size === priority.length;
      const existing = new Set(previouslyDirty);
      const edits = new Set(observed);
      const current = mergeChanges(stagedChanges, changes(index, working, conflicts).filter(change => !conflicts.has(change.path)));
      const map = new Map<string, WorkspaceChange>(current.map(entry => [entry.path, {
        ...entry, attribution: existing.has(entry.path) || !!entry.previousPath && existing.has(entry.previousPath) ? 'previously_dirty'
          : edits.has(entry.path) || !!entry.previousPath && edits.has(entry.previousPath) ? 'observed' : 'unknown',
      }]));
      for (const file of conflictPaths) map.set(file, { path: file, staged: 'conflict', working: 'conflict', attribution: 'unknown' });
      for (const file of modified) {
        if (checked.has(file) || !index.has(file)) continue;
        const previous = map.get(file);
        map.set(file, { path: file, ...previous, working: 'reported_modified', attribution: previous?.attribution ?? 'unknown' });
      }
      const records = [...map.values()].sort((a, b) => Number(!edits.has(a.path)) - Number(!edits.has(b.path)) || (a.path < b.path ? -1 : 1));
      const fingerprint = createHash('sha256').update(JSON.stringify([scope.worktree, scope.branch, scope.commitSha, operation]));
      for (const [file, entry] of [...index].sort(([a], [b]) => a < b ? -1 : 1)) {
        fingerprint.update(JSON.stringify([file, entry.oid, entry.mode, working.get(file)?.mode, rawContent.get(file)]));
      }
      for (const [file, oid] of [...rawContent].sort(([a], [b]) => a < b ? -1 : 1)) {
        if (!index.has(file)) fingerprint.update(JSON.stringify([file, oid, working.get(file)?.mode]));
      }
      return {
        ...fallback, operation, fingerprint: complete ? fingerprint.digest('hex') : undefined,
        state: records.length || operation ? 'dirty' : complete ? 'clean' : 'unknown',
        completeness: complete && records.length <= MAX_CHANGES ? 'complete' : 'partial', changes: records.slice(0, MAX_CHANGES),
      } satisfies HandoverWorkspace;
    });
    const current = await projectScope({ cwd: scope.root });
    if (!current || current.id !== scope.id || current.branch !== scope.branch || current.worktree !== scope.worktree || current.commitSha !== scope.commitSha) return fallback;
    return result;
  } catch { return fallback; }
}
