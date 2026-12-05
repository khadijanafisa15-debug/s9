import type { InitializeOptions } from 'esbuild-wasm';
import { bundleProject, initEsbuild } from './bundler';
import { createPreviewHtml, type PreviewOptions } from './preview';
import { normalizeFiles } from './project';
import { TypeChecker } from './typecheck';
import type { Diagnostic, LibFiles, ProjectFiles, SandboxRuntime, VerifyResult } from './types';

export type PreviewRenderOptions = Omit<PreviewOptions, 'code' | 'externals'>;

export interface VerifyOptions {
  preview?: PreviewRenderOptions;
  minify?: boolean;
}

export interface InBrowserSandboxOptions {
  /** Declaration files, or a lazy loader (e.g. `() => import('virtual:s9-sandbox-libs')`). */
  libFiles: LibFiles | (() => Promise<LibFiles>);
  /** esbuild-wasm init options; browsers must pass `{ wasmURL }`. */
  esbuild?: InitializeOptions;
  now?: () => number;
}

/**
 * Zero-backend runtime: TypeScript compiler API for type-checking and esbuild-wasm for bundling,
 * producing a self-contained HTML preview (React/npm deps via esm.sh import maps, Tailwind via CDN).
 */
export class InBrowserSandbox implements SandboxRuntime {
  readonly kind = 'in-browser' as const;
  private checker: Promise<TypeChecker> | undefined;
  private readonly now: () => number;

  constructor(private readonly options: InBrowserSandboxOptions) {
    this.now = options.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  }

  private getChecker(): Promise<TypeChecker> {
    this.checker ??= (async () => {
      const lib = this.options.libFiles;
      return new TypeChecker(typeof lib === 'function' ? await lib() : lib);
    })();
    return this.checker;
  }

  /** Preloads the compiler, declaration files and esbuild-wasm so the first verify is fast. */
  async warmup(): Promise<void> {
    await Promise.all([this.getChecker(), initEsbuild(this.options.esbuild)]);
  }

  async typecheck(files: ProjectFiles): Promise<Diagnostic[]> {
    const checker = await this.getChecker();
    return checker.check(normalizeFiles(files));
  }

  async verify(input: ProjectFiles, options: VerifyOptions = {}): Promise<VerifyResult> {
    const start = this.now();
    const files = normalizeFiles(input);
    await initEsbuild(this.options.esbuild);
    const bundling = bundleProject(files, { minify: options.minify });
    const typeDiagnostics = await this.typecheck(files);
    const bundle = await bundling;
    const diagnostics = [...typeDiagnostics, ...bundle.diagnostics];
    const ok = diagnostics.length === 0;
    return {
      ok,
      diagnostics,
      html: ok ? createPreviewHtml({ bridge: true, ...options.preview, code: bundle.code, externals: bundle.externals }) : undefined,
      durationMs: Math.round(this.now() - start),
    };
  }
}
