import * as esbuild from 'esbuild-wasm';
import { dirname, extname, isBareSpecifier, joinPath } from './paths';
import { findEntry } from './project';
import type { Diagnostic, ProjectFiles } from './types';

let initPromise: Promise<void> | undefined;

/** Initialises esbuild-wasm once per realm. Pass `{ wasmURL }` in browsers. */
export function initEsbuild(options: esbuild.InitializeOptions = {}): Promise<void> {
  initPromise ??= esbuild.initialize(options).catch((error: unknown) => {
    if (String(error).includes('more than once')) return;
    initPromise = undefined;
    throw error;
  });
  return initPromise;
}

export interface BundleResult {
  ok: boolean;
  code: string;
  /** Bare module specifiers left external (resolved via import map at preview time). */
  externals: string[];
  diagnostics: Diagnostic[];
}

const RESOLVE_EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js', '.mjs', '.json', '.css'];

export function resolveProjectFile(files: ProjectFiles, path: string): string | undefined {
  if (path in files) return path;
  for (const ext of RESOLVE_EXTENSIONS) if (`${path}${ext}` in files) return `${path}${ext}`;
  for (const ext of RESOLVE_EXTENSIONS) if (`${path}/index${ext}` in files) return `${path}/index${ext}`;
  return undefined;
}

const LOADERS: Record<string, esbuild.Loader> = {
  '.tsx': 'tsx',
  '.ts': 'ts',
  '.jsx': 'jsx',
  '.js': 'jsx',
  '.mjs': 'js',
  '.json': 'json',
  '.svg': 'dataurl',
  '.txt': 'text',
  '.md': 'text',
};

/** CSS is injected at runtime; files using Tailwind directives are handed to the Tailwind CDN compiler. */
export function cssModule(css: string, path: string): string {
  const type = /@tailwind|@apply|@layer|@config/.test(css) ? 'text/tailwindcss' : 'text/css';
  return [
    `const css = ${JSON.stringify(css)};`,
    `const id = ${JSON.stringify(path)};`,
    `let el = document.head.querySelector('style[data-s9-path="' + id + '"]');`,
    `if (!el) { el = document.createElement('style'); el.setAttribute('type', ${JSON.stringify(type)}); el.setAttribute('data-s9-path', id); document.head.appendChild(el); }`,
    `el.textContent = css;`,
    `export default css;`,
  ].join('\n');
}

export async function bundleProject(files: ProjectFiles, options: { entry?: string; minify?: boolean } = {}): Promise<BundleResult> {
  const entry = options.entry ?? findEntry(files);
  if (!entry) {
    return { ok: false, code: '', externals: [], diagnostics: [{ source: 'build', message: 'No entry point found. Create src/main.tsx that renders <App /> into #root.' }] };
  }
  await initEsbuild();
  const externals = new Set<string>();

  const vfsPlugin: esbuild.Plugin = {
    name: 's9-vfs',
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind === 'entry-point') return { path: args.path, namespace: 's9' };
        if (/^(https?:|data:)/.test(args.path)) return { path: args.path, external: true };
        if (isBareSpecifier(args.path)) {
          externals.add(args.path);
          return { path: args.path, external: true };
        }
        const base = args.path.startsWith('/') ? '' : dirname(args.importer);
        const resolved = resolveProjectFile(files, joinPath(base, args.path));
        if (!resolved) return { errors: [{ text: `Could not resolve "${args.path}" from "${args.importer}"` }] };
        return { path: resolved, namespace: 's9' };
      });
      build.onLoad({ filter: /.*/, namespace: 's9' }, (args) => {
        const contents = files[args.path];
        if (contents === undefined) return { errors: [{ text: `File not found: ${args.path}` }] };
        const ext = extname(args.path);
        if (ext === '.css') return { contents: cssModule(contents, args.path), loader: 'js' };
        return { contents, loader: LOADERS[ext] ?? 'text' };
      });
    },
  };

  try {
    const result = await esbuild.build({
      entryPoints: [entry],
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'browser',
      target: 'es2020',
      jsx: 'automatic',
      minify: options.minify ?? false,
      outfile: 'app.js',
      logLevel: 'silent',
      plugins: [vfsPlugin],
    });
    const code = result.outputFiles.find((f) => f.path.endsWith('.js'))?.text ?? '';
    return { ok: true, code, externals: [...externals].sort(), diagnostics: [] };
  } catch (error) {
    return { ok: false, code: '', externals: [...externals].sort(), diagnostics: toBuildDiagnostics(error) };
  }
}

function toBuildDiagnostics(error: unknown): Diagnostic[] {
  const messages = (error as { errors?: esbuild.Message[] })?.errors;
  if (!Array.isArray(messages) || messages.length === 0) return [{ source: 'build', message: String(error) }];
  return messages.map((m) => {
    const d: Diagnostic = { source: 'build', message: m.text };
    if (m.location) {
      d.file = m.location.file.replace(/^s9:/, '');
      d.line = m.location.line;
      d.column = m.location.column + 1;
    }
    return d;
  });
}
