import path from 'node:path';
import { MAX_CODE_FILES } from '../../shared/codebase';
import { CodeIntakeError, indexCodebase } from './code-intake';
import { MAX_CODE_WORKER_BYTES, type CodeWorkerReply, type CodeWorkerRequest } from './code-worker-protocol';

function reply(message: CodeWorkerReply) {
  process.send?.(message, error => process.exit(error ? 1 : 0));
}

process.on('disconnect', () => {
  // The desktop may quit during a scan. Release this process and its Git
  // children when the controlling process disappears.
  if (process.platform !== 'win32') {
    try { process.kill(-process.pid, 'SIGKILL'); } catch { /* No dedicated group. */ }
  }
  process.exit(1);
});

process.once('message', async (message) => {
  try {
    if (!message || typeof message !== 'object' || Buffer.byteLength(JSON.stringify(message)) > MAX_CODE_WORKER_BYTES) throw new Error();
    const { root, commit, cached } = message as CodeWorkerRequest;
    if (typeof root !== 'string' || !path.isAbsolute(root) || typeof commit !== 'string'
      || !/^(?:[\da-f]{40}|[\da-f]{64})$/.test(commit) || !Array.isArray(cached) || cached.length > MAX_CODE_FILES) throw new Error();
    const result = { draft: await indexCodebase(root, commit, cached) };
    if (Buffer.byteLength(JSON.stringify(result)) > MAX_CODE_WORKER_BYTES) {
      reply({ error: 'The code index exceeds the scan limit.' });
    } else {
      reply(result);
    }
  } catch (error) {
    reply({ error: error instanceof CodeIntakeError ? error.message : 'Devpilot could not scan the selected Git commit.' });
  }
});
