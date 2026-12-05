import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TS_LIB_PATTERN, TS_LIB_ROOT, TYPE_PACKAGES } from './lib-files.ts';
import type { LibFiles } from './types.ts';

function findPackageDir(name: string, fromDir: string): string {
  let dir = fromDir;
  for (;;) {
    const candidate = join(dir, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) return realpathSync(candidate);
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`@s9/wasm-sandbox: cannot locate package "${name}" from ${fromDir}`);
    dir = parent;
  }
}

/** Reads the TypeScript lib + React declaration files from disk (Node / Vite build time only). */
export function loadNodeLibFiles(): LibFiles {
  const here = dirname(fileURLToPath(import.meta.url));
  const require = createRequire(import.meta.url);
  const out: LibFiles = {};

  const tsLibDir = dirname(require.resolve('typescript/lib/lib.d.ts'));
  for (const file of readdirSync(tsLibDir)) {
    if (TS_LIB_PATTERN.test(file)) out[`${TS_LIB_ROOT}/${file}`] = readFileSync(join(tsLibDir, file), 'utf8');
  }

  const resolved = new Map<string, string>();
  for (const pkg of TYPE_PACKAGES) {
    const from = pkg.resolveFrom ? resolved.get(pkg.resolveFrom)! : here;
    const dir = findPackageDir(pkg.name, from);
    resolved.set(pkg.name, dir);
    for (const file of pkg.files) out[`/node_modules/${pkg.name}/${file}`] = readFileSync(join(dir, file), 'utf8');
  }
  return out;
}
