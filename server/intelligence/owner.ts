import { realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Database as DB } from '@relate/relate';
import { DatabaseTransactionError, ProjectGraph, type GraphRequest, type GraphScope } from './graph';
import { privateDirectory } from './filesystem';
import { visibleText } from './scope';
import { migrate } from './schema';

export type OwnerRequest = { seq: number; scope: GraphScope; request: GraphRequest };

const [, , requestedStore, profile] = process.argv;
let db: DB | undefined;
let project = '';
let connection: ReturnType<DB['connect']> | undefined;
let active = false;
let disconnected = false;
let usable = true;

async function usePackagedNativeResources() {
  const entry = process.argv[1];
  if (path.basename(entry) !== 'owner.cjs') return;

  // Production loads the native runtime inside the app's real resources,
  // even when its unpacked executable is launched from a project checkout.
  const modules = path.join(path.dirname(await realpath(entry)), 'node_modules');
  const relate = createRequire(entry).resolve('@relate/relate');
  const koffi = createRequire(relate).resolve('koffi');
  const target = `${process.platform}-${process.arch}`;
  const libraryName = process.platform === 'win32' ? 'relate_ffi.dll'
    : process.platform === 'darwin' ? 'librelate_ffi.dylib' : 'librelate_ffi.so';
  const library = path.join(modules, '@relate', `relate-${target}`, 'lib', libraryName);
  const binding = path.join(modules, '@koromix', `koffi-${target}`, 'index.js');
  for (const file of await Promise.all([relate, koffi, binding, library].map(file => realpath(file)))) {
    const relative = path.relative(modules, file);
    if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
      throw new Error('The native runtime is outside the application resources.');
    }
  }
  process.env.RELATE_LIB = library;
}

function exit() {
  try { if (usable) db?.checkpoint(); } catch { /* Committed data remains in the WAL. */ }
  process.exit();
}

process.on('disconnect', () => {
  disconnected = true;
  if (!active) exit();
});

process.on('message', async ({ seq, scope, request }: OwnerRequest) => {
  if (active || disconnected || !usable) return;
  active = true;
  let stage = 'open';
  try {
    if (!connection) {
      if (!requestedStore || !path.isAbsolute(requestedStore)) throw new Error('Invalid store path');
      const store = await privateDirectory(profile ?? path.dirname(requestedStore), requestedStore);
      stage = 'native';
      await usePackagedNativeResources();
      const { Database } = await import('@relate/relate');
      stage = 'open';
      db = Database.open(store);
      connection = db.connect();
      stage = 'schema';
      await migrate(connection);
      project = scope.projectId;
    }
    if (project !== scope.projectId) throw new Error('Invalid project scope');
    stage = 'query';
    const value = await new ProjectGraph(connection, scope).execute(request);
    process.send?.({ seq, value });
  } catch (err) {
    if (stage !== 'query' || err instanceof DatabaseTransactionError) usable = false;
    const message = (err as Error).message ?? '';
    if (process.env.DEVPILOT_INTELLIGENCE_DEBUG === '1') console.error(stage, visibleText(message).slice(0, 500));
    const error = stage === 'native' ? 'The RelateDB native library could not load.'
      : /lock|writer.*open/i.test(message) && stage === 'open' ? 'Another Devpilot process is using this project memory store.'
      : stage === 'open' ? 'The project memory store could not be opened.'
      : stage === 'schema' ? 'The project memory schema could not be initialized.'
      : /^(?:A related memory|That memory|Choose an active memory|Memory is outside)/.test(message) ? message
      : message === 'The code generation exceeds the project metadata budget. Index fewer directories.' ? message
      : 'RelateDB could not complete the memory operation.';
    process.send?.({ seq, error }, () => { if (stage !== 'query' || !usable) process.exit(1); });
  } finally {
    active = false;
    if (disconnected) exit();
  }
});
