import { extname, isBareSpecifier, normalizePath, packageName } from './paths';
import type { ProjectFiles } from './types';

export const SOURCE_EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js', '.mjs'];
export const ENTRY_CANDIDATES = ['src/main.tsx', 'src/main.ts', 'src/index.tsx', 'src/main.jsx', 'src/index.jsx', 'src/index.ts'];

export function normalizeFiles(files: ProjectFiles): ProjectFiles {
  const out: ProjectFiles = {};
  for (const [path, contents] of Object.entries(files)) out[normalizePath(path)] = contents;
  return out;
}

export function findEntry(files: ProjectFiles): string | undefined {
  return ENTRY_CANDIDATES.find((candidate) => candidate in files);
}

export function isSourceFile(path: string): boolean {
  return SOURCE_EXTENSIONS.includes(extname(path));
}

const IMPORT_RE = /(?:import|export)\s+(?:type\s+)?(?:[\w*{}\s,$]+\s+from\s+)?['"]([^'"\n]+)['"]|import\(\s*['"]([^'"\n]+)['"]\s*\)/g;

export function collectImports(source: string): string[] {
  const out = new Set<string>();
  for (const match of source.matchAll(IMPORT_RE)) {
    const spec = match[1] ?? match[2];
    if (spec) out.add(spec);
  }
  return [...out];
}

/** Distinct npm package names imported anywhere in the project. */
export function collectBarePackages(files: ProjectFiles): string[] {
  const out = new Set<string>();
  for (const [path, source] of Object.entries(files)) {
    if (!isSourceFile(path)) continue;
    for (const spec of collectImports(source)) if (isBareSpecifier(spec)) out.add(packageName(spec));
  }
  return [...out].sort();
}
