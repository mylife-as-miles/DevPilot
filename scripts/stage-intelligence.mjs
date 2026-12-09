import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const nativeTargets = new Set(['linux-x64', 'linux-arm64', 'darwin-x64', 'darwin-arm64', 'win32-x64']);

function findPackage(requireFrom, name) {
  try {
    return path.dirname(realpathSync(requireFrom.resolve(name + '/package.json')));
  } catch (err) {
    if (err.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') throw err;
    let directory = path.dirname(realpathSync(requireFrom.resolve(name)));
    while (directory !== path.dirname(directory)) {
      const file = path.join(directory, 'package.json');
      if (existsSync(file) && JSON.parse(readFileSync(file, 'utf8')).name === name) return directory;
      directory = path.dirname(directory);
    }
    throw new Error(`Could not locate the package directory for ${name}`);
  }
}

export function stageIntelligence(root, destination) {
  const platform = `${process.platform}-${process.arch}`;
  rmSync(destination, { recursive: true, force: true });
  // electron-builder filters the node_modules child of a copy root. Its
  // extraResources configuration copies this directory as a separate root.
  mkdirSync(path.join(destination, 'node_modules'), { recursive: true });
  if (!nativeTargets.has(platform)) {
    console.warn(`RelateDB does not ship a native package for ${platform}.`);
    return;
  }

  const local = createRequire(path.join(root, 'package.json'));
  const relate = findPackage(local, '@relate/relate');
  const fromRelate = createRequire(path.join(relate, 'package.json'));
  const koffi = findPackage(fromRelate, 'koffi');
  const fromKoffi = createRequire(path.join(koffi, 'package.json'));
  const client = `@relate/relate-${platform}`;
  const binding = `@koromix/koffi-${platform}`;
  for (const [name, source] of [
    ['@relate/relate', relate], [client, findPackage(fromRelate, client)],
    ['koffi', koffi], [binding, findPackage(fromKoffi, binding)],
  ]) {
    const target = path.join(destination, 'node_modules', name);
    mkdirSync(path.dirname(target), { recursive: true });
    cpSync(source, target, { recursive: true, dereference: true });
  }
  cpSync(path.join(root, 'docs/intelligence/licenses'), path.join(destination, 'licenses'), { recursive: true });
}
