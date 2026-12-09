import path from 'node:path';
import { CODE_BATCH_BYTES, CODE_BATCH_FILES, type SemanticFile } from '../../shared/code-intelligence';
import { analyzeCodeSources } from './code-analysis';
import { compareCodeEvidence, readCodeHistory } from './code-history';
import { CodeIntakeError, indexCodebase } from './code-intake';
import { CodeSourceError, collectCodeSources } from './code-source';
import {
  legacyRequestSchema, MAX_CODE_WORKER_BYTES, metadataRequestSchema, semanticRequestSchema, withinMessageLimit,
  type CodeMetadataReply, type CodeWorkerReply, type SemanticWorkerReply, type SemanticWorkerRequest,
} from './code-worker-protocol';

function reply(message: CodeWorkerReply | string) {
  process.send?.(message, error => process.exit(error ? 1 : 0));
}

function encode(frame: SemanticWorkerReply | CodeMetadataReply) {
  const json = JSON.stringify(frame);
  if (!withinMessageLimit(json, CODE_BATCH_BYTES)) throw new Error('A code analysis batch exceeds the worker limit.');
  return json;
}

function acknowledged(frame: Extract<SemanticWorkerReply, { type: 'manifest' | 'batch' }>) {
  const json = encode(frame);
  return new Promise<boolean>((resolve, reject) => {
    process.once('message', (ack: unknown) => {
      if (ack === 'continue' || ack === 'skip') resolve(ack === 'continue');
      else reject(new Error('Invalid code index worker acknowledgement.'));
    });
    if (!process.send) return reject(new Error('The code index worker is disconnected.'));
    process.send(json, error => { if (error) reject(error); });
  });
}

async function semantic(payload: SemanticWorkerRequest) {
  if (!path.isAbsolute(payload.root)) throw new Error('Invalid repository path.');
  process.send?.(encode({ type: 'progress', progress: { stage: 'discovering', completed: 0 } }));
  const collection = await collectCodeSources(payload.root, payload.commit, payload.options);
  if (!await acknowledged({ type: 'manifest', manifest: collection.manifest })) return;
  process.send?.(encode({ type: 'progress', progress: { stage: 'analyzing', completed: 0, total: collection.manifest.fileCount } }));
  let files: SemanticFile[] = [];
  let bytes = 40;
  const flush = async () => {
    if (files.length && !await acknowledged({ type: 'batch', files })) throw new Error('The codebase scan was cancelled.');
    files = [];
    bytes = 40;
  };
  for (const file of analyzeCodeSources(collection)) {
    const rowBytes = Buffer.byteLength(JSON.stringify(file)) + 1;
    if (rowBytes + 40 > CODE_BATCH_BYTES) throw new Error('A source file produced more analysis metadata than the code index can accept.');
    if (files.length >= CODE_BATCH_FILES || bytes + rowBytes > CODE_BATCH_BYTES) await flush();
    files.push(file);
    bytes += rowBytes;
  }
  await flush();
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
  if (typeof message === 'string') {
    try {
      if (!withinMessageLimit(message, CODE_BATCH_BYTES)) throw new Error();
      const payload = JSON.parse(message);
      if (payload?.type === 'analyze') {
        await semantic(semanticRequestSchema.parse(payload));
        reply(encode({ type: 'done' }));
      } else {
        const data = metadataRequestSchema.parse(payload);
        if (data.type === 'history') reply(encode({
          type: 'history', result: await readCodeHistory(data.root, data.commit, data.path, data.limit),
        }));
        else reply(encode({
          type: 'freshness', result: await compareCodeEvidence(data.root, data.commit, data.basis, data.files),
        }));
      }
    } catch (error) {
      const message = error instanceof CodeSourceError ? error.message
        : 'Devpilot could not finish analyzing the selected code snapshot.';
      reply(encode({ type: 'error', error: message.slice(0, 240) }));
    }
    return;
  }
  try {
    if (!message || typeof message !== 'object' || Buffer.byteLength(JSON.stringify(message)) > MAX_CODE_WORKER_BYTES) throw new Error();
    const { root, commit, cached } = legacyRequestSchema.parse(message);
    if (!path.isAbsolute(root)) throw new Error();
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
