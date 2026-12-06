import { lstat, mkdir, realpath } from 'node:fs/promises';
import path from 'node:path';

/** Creates a private directory under the configured profile without following internal redirects. */
export async function privateDirectory(profile: string, directory: string) {
  const relative = path.relative(profile, directory);
  const parts = relative.split(path.sep);
  if (!path.isAbsolute(profile) || !relative || path.isAbsolute(relative) || parts.some(part => part === '..' || !part)) {
    throw new Error('Invalid project memory path.');
  }
  await mkdir(profile, { recursive: true, mode: 0o700 });
  let current = await realpath(profile);
  for (const part of parts) {
    current = path.join(current, part);
    await mkdir(current, { mode: 0o700 }).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== 'EEXIST') throw err;
    });
    if (!(await lstat(current)).isDirectory() || path.relative(current, await realpath(current))) {
      throw new Error('Invalid project memory path.');
    }
  }
  return current;
}
