/** A generated project: POSIX-style relative paths (e.g. `src/App.tsx`) to file contents. */
export type ProjectFiles = Record<string, string>;

export type DiagnosticSource = 'typescript' | 'build' | 'runtime';

export interface Diagnostic {
  source: DiagnosticSource;
  message: string;
  file?: string;
  line?: number;
  column?: number;
  code?: string;
}

export interface VerifyResult {
  ok: boolean;
  diagnostics: Diagnostic[];
  /** Self-contained preview document (in-browser runtime). */
  html?: string;
  /** Dev-server URL (WebContainer runtime). */
  url?: string;
  durationMs: number;
}

/** Common contract implemented by every S9 execution runtime. */
export interface SandboxRuntime {
  readonly kind: 'in-browser' | 'webcontainer';
  typecheck(files: ProjectFiles): Promise<Diagnostic[]>;
  verify(files: ProjectFiles): Promise<VerifyResult>;
  dispose?(): void | Promise<void>;
}

/** Map of absolute virtual paths (e.g. `/lib/lib.dom.d.ts`) to declaration file contents. */
export type LibFiles = Record<string, string>;
