import path from 'node:path';
import { lstat, realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { FAILURE_FINGERPRINT_VERSION, FAILURE_INTERRUPTION, TEST_FAILURE_CATEGORIES, type FailureCategory, type FailureSignature } from '../../shared/failures';
import type { ToolItem } from '../../shared/protocol';
import { digest, relativeFile, safeText, visibleText } from './scope';
import { handoverFile, handoverWorkspacePath } from './handover-workspace';
import { openContained } from '../core/contain';

const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]/g;
const credentialLike = /(?:https?:\/\/|\b(?:token|password|cookie|authorization|secret|api[-_ ]?key)\s*[=:]|\b[A-Za-z0-9_-]{42,}\b|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b)/i;
const identifier = /https?:\/\/\S+|(?:[a-z]:)?[\\/](?:[^\s:()\[\]"'`]+[\\/])+[^\s:()\[\]"'`]+/gi;
const sourcePath = /\.[a-z\d]{1,8}$/i;

export function experienceText(input: string, max = 360) {
  const clean = input.replace(ANSI, '').normalize('NFKC').trim();
  if (credentialLike.test(clean) || visibleText(clean) !== clean || /\p{Cf}/u.test(clean)) throw new Error('Use a short engineering note without secrets, URLs, or raw logs.');
  return safeText(clean, max);
}

function concise(input: string) {
  if (visibleText(input) !== input || credentialLike.test(input)) return;
  const normalized = input.replace(identifier, '<path>')
    .replace(/\b\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d+)?Z?\b/g, '<time>')
    .replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, '<id>')
    .replace(/\b(?:pid|request(?:[ -]id)?|worker)\s*[=: #]\s*[a-z\d-]+/gi, '<run>')
    .replace(/\s+/g, ' ').trim();
  try { return experienceText(normalized, 260); } catch { return; }
}

export function failureSignature(category: FailureCategory, diagnostic: string): FailureSignature {
  const value = concise(diagnostic);
  if (!value) throw new Error('Provide a short diagnostic without secrets or raw logs.');
  return { category, diagnostic: value, version: FAILURE_FINGERPRINT_VERSION,
    fingerprint: digest('failure signature', String(FAILURE_FINGERPRINT_VERSION), category, value.toLowerCase()) };
}

export function isInterruption(category: FailureCategory) {
  return (FAILURE_INTERRUPTION as readonly string[]).includes(category);
}

function categoryForCommand(command: string): FailureCategory | undefined {
  if (/^(?:(?:pnpm|npm|yarn|bun)\s+(?:run\s+)?test(?::[\w-]+)?\b|node\s+(?:(?:--experimental-strip-types|--no-warnings)\s+)*--test\b|go\s+test\b|cargo\s+test\b|(?:(?:pnpm|npm)\s+exec\s+)?(?:vitest|pytest|jest|playwright test)\b)/.test(command)) {
    return /(?:\be2e\b|playwright)/i.test(command) ? 'end_to_end_test' : /\bintegration\b/i.test(command) ? 'integration_test' : 'unit_test';
  }
  if (/^(?:(?:pnpm|npm|yarn|bun)\s+(?:run\s+)?(?:typecheck|type-check)\b|(?:pnpm\s+exec\s+)?tsc\b)/.test(command)) return 'typecheck';
  if (/^(?:(?:pnpm|npm|yarn|bun)\s+(?:run\s+)?build\b|(?:cargo|go)\s+build\b)/.test(command)) return 'build';
  if (/^(?:(?:pnpm|npm|yarn|bun)\s+(?:install|ci)\b)/.test(command)) return 'dependency_install';
  if (/^(?:(?:pnpm|npm)\s+exec\s+)?electron-builder\b/.test(command)) return 'electron_packaging';
  if (/^git\s+(?:merge|rebase|cherry-pick|worktree)\b/.test(command)) return 'worktree';
}

function readDiagnostic(output: string, fallback: FailureCategory) {
  for (const row of output.split(/\r?\n/).slice(0, 180)) {
    const line = row.replace(ANSI, '').trim();
    if (!line || line.length > 500 || visibleText(line) !== line || credentialLike.test(line)) continue;
    const ts = /^(?:(\S+?)(?:\(\d+,\d+\)|:\d+:\d+)\s*:?\s*)?error (TS\d{4,5}):\s*(.+)$/i.exec(line);
    if (ts) {
      const category = /TS(?:2304|2339|2552)/.test(ts[2]) ? 'missing_symbol' : /TS(?:2307|2792|2835)/.test(ts[2]) ? 'module_resolution' :
        /TS1\d{3}/.test(ts[2]) ? 'syntax' : 'typecheck';
      const diagnostic = concise(`${ts[2].toUpperCase()}: ${ts[3]}`);
      if (diagnostic) return { category, diagnostic, file: ts[1] } as const;
    }
    const test = /^(?:not ok\s+\d+\s+-\s+|FAIL\s+|[×✖]\s+)(.{1,130}?)(?:\s+\(\d+(?:\.\d+)?ms\))?$/.exec(line);
    if (test && TEST_FAILURE_CATEGORIES.has(fallback)) {
      const diagnostic = concise(`Failed check: ${test[1]}`);
      const candidate = line.startsWith('FAIL ') ? test[1].split(/\s/, 1)[0] : undefined;
      if (diagnostic) return { category: fallback, diagnostic, file: candidate && sourcePath.test(candidate) ? candidate : undefined };
    }
    const code = /\b(ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND|ERR_DLOPEN_FAILED|SQLITE_BUSY|SQLITE_LOCKED|ETIMEDOUT|ECONNREFUSED|ERESOLVE|EBADENGINE)\b/.exec(line)?.[1];
    if (code) {
      const category: FailureCategory = /MODULE_NOT_FOUND/.test(code) ? 'module_resolution' : code === 'ERR_DLOPEN_FAILED' ? 'native_library' :
        code.startsWith('SQLITE_') ? 'database_lock' : code === 'ETIMEDOUT' ? 'timeout' : code === 'ECONNREFUSED' ? 'network' : 'package_version';
      const reference = /(?:Cannot find (?:module|package)|(?:Found|requires)) ['"]?((?:@[\w.-]+\/)?[\w.-]+(?:@[\w.+-]+)?)/.exec(line)?.[1];
      return { category, diagnostic: reference ? `${code}: ${reference}` : code };
    }
    if (/^CONFLICT \([\w/ -]+\):/.test(line) && fallback === 'worktree') return { category: 'merge_conflict' as const, diagnostic: 'Git reported a merge conflict' };
  }
  return { category: fallback, diagnostic: `Nonzero exit from a ${fallback.replace(/_/g, ' ')} command` };
}

/** Recognize a passing test count or an individual Go test result, never a passing suite count. */
function observedPassingTests(output: string) {
  const lines = output.replace(ANSI, '').split(/\r?\n/).map(line => line.trim());
  return lines.some(line => /^(?:#|ℹ)\s+pass\s+[1-9]\d*$/.test(line) ||
    /^Tests:?\s+(?:\d+ (?:skipped|todo|pending)\s*[,|]\s*)*[1-9]\d* passed(?:[,|\s]|$)/.test(line) ||
    /^test result: ok\. [1-9]\d* passed;/.test(line) ||
    /^--- PASS: Test\S* \([\d.]+s\)$/.test(line) ||
    /^(?:=+\s*)?[1-9]\d* passed(?:, \d+ (?:skipped|deselected|warnings?|xfailed|xpassed))* in [\d.]+s(?:\s*=+)?$/.test(line) ||
    /^[1-9]\d* passed \([\d.]+(?:ms|s|m)\)$/.test(line));
}

export function sampleCommand(item: ToolItem) {
  const command = item.detail.command?.trim();
  const exitCode = item.result?.exitCode;
  if (item.kind !== 'bash' || item.parentId || item.detail.background || !command || command.length > 360 ||
      /[\x00-\x1f;|&<>`$*?]/.test(command) || credentialLike.test(command) || visibleText(command) !== command ||
      !Number.isSafeInteger(exitCode) || exitCode! < 0 || exitCode! > 125 || item.result?.interrupted ||
      item.status !== (exitCode === 0 ? 'done' : 'error') && !(item.status === 'done' && exitCode! > 0) ||
      exitCode === 0 && item.result?.isError) return;
  const category = categoryForCommand(command);
  if (!category) return;
  const streams = [item.result?.stderr, item.result?.text ?? item.output].filter((text): text is string => !!text);
  const output = streams.map(text => text.slice(0, 16_384)).join('\n');
  if (/\b(?:not authenticated|authentication failed|usage limit|permission denied by (?:the )?user|interrupted by user|context (?:window|limit) exceeded)\b/i.test(output)) return;
  const diagnostic = exitCode === 0 ? undefined : readDiagnostic(output, category);
  const testsExecuted = exitCode === 0 && TEST_FAILURE_CATEGORIES.has(category)
    ? streams.some(stream => observedPassingTests(stream.slice(-16_384))) : undefined;
  const files = command.split(/\s+/).map(word => word.replace(/^['"]|['"]$/g, '')).filter(word => sourcePath.test(word));
  if (diagnostic && 'file' in diagnostic && diagnostic.file) files.unshift(diagnostic.file);
  return { id: item.id, exitCode: exitCode!, command, cwd: item.detail.cwd, at: item.endedAt ?? item.ts, files: files.slice(0, 8),
    testsExecuted, signature: diagnostic ? failureSignature(diagnostic.category, diagnostic.diagnostic) : undefined };
}

export async function scopedCheck(root: string, fallbackCwd: string, sample: NonNullable<ReturnType<typeof sampleCommand>>) {
  const cwd = await realpath(path.resolve(fallbackCwd, sample.cwd ?? '.')).catch(() => undefined);
  if (!cwd) return;
  const dir = path.relative(root, cwd).split(path.sep).join('/');
  if (dir && await handoverWorkspacePath(root, dir, true) !== dir) return;
  const files = await Promise.all(sample.files.map(name => {
    const file = relativeFile(path.relative(root, path.resolve(cwd, name)).split(path.sep).join('/'));
    return file && handoverFile(file) ? handoverWorkspacePath(root, file) : undefined;
  }));
  return { check: digest('failure invocation', dir, sample.command), files: [...new Set(files.filter((f): f is string => !!f))],
    configuration: await configurationFingerprint(root, cwd) };
}

/** A bounded comparison of common declarative tool inputs. Only digests leave this function. */
export async function configurationFingerprint(root: string, cwd: string) {
  const targets = [...new Set([path.join(root, 'package.json'), path.join(root, 'pnpm-lock.yaml'), path.join(root, 'package-lock.json'),
    path.join(root, 'yarn.lock'), path.join(root, 'bun.lock'), path.join(cwd, 'package.json'), path.join(cwd, 'tsconfig.json')])];
  const values = await Promise.all(targets.map(async file => {
    try {
      const info = await lstat(file);
      if (!info.isFile() || info.nlink !== 1 || info.size > 256 * 1024 || path.relative(path.dirname(file), await realpath(path.dirname(file)))) return;
      const { fh, st } = await openContained(file, root, true);
      try {
        if (st.size > 262144n || st.nlink !== 1n) return;
        const bytes = Buffer.alloc(Number(st.size) + 1);
        let size = 0;
        while (size < bytes.length) {
          const read = await fh.read(bytes, size, bytes.length - size, size);
          if (!read.bytesRead) break;
          size += read.bytesRead;
        }
        const after = await fh.stat({ bigint: true });
        if (BigInt(size) !== st.size || after.size !== st.size || after.ctimeNs !== st.ctimeNs || after.mtimeNs !== st.mtimeNs) return;
        return createHash('sha256').update(bytes.subarray(0, size)).digest('hex');
      } finally { await fh.close(); }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return 'missing';
    }
  }));
  return values.every(value => value !== undefined) ? digest('failure check configuration', ...values as string[]) : undefined;
}
