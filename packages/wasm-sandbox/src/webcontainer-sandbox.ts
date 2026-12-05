import { parseTscOutput, stripAnsi } from './diagnostics';
import { createViteProject, type ScaffoldOptions } from './scaffold';
import { normalizeFiles } from './project';
import type { Diagnostic, ProjectFiles, SandboxRuntime, VerifyResult } from './types';

export interface ProcessLike {
  output: ReadableStream<string>;
  exit: Promise<number>;
  kill(): void;
}

export type FileSystemTree = { [name: string]: { file: { contents: string } } | { directory: FileSystemTree } };

/** Structural subset of `@webcontainer/api`'s WebContainer used by S9 (eases testing). */
export interface WebContainerLike {
  mount(tree: FileSystemTree): Promise<void>;
  spawn(command: string, args: string[]): Promise<ProcessLike>;
  on(event: 'server-ready', listener: (port: number, url: string) => void): () => void;
  fs: { rm(path: string, options?: { force?: boolean; recursive?: boolean }): Promise<void> };
  teardown(): void;
}

export interface WebContainerSandboxOptions {
  boot?: () => Promise<WebContainerLike>;
  scaffold?: ScaffoldOptions;
  serverTimeoutMs?: number;
  onLog?: (line: string) => void;
}

export function toFileSystemTree(files: ProjectFiles): FileSystemTree {
  const root: FileSystemTree = {};
  for (const [path, contents] of Object.entries(files)) {
    const parts = path.split('/');
    let node = root;
    for (const dir of parts.slice(0, -1)) {
      const existing = node[dir];
      if (!existing || !('directory' in existing)) node[dir] = { directory: {} };
      node = (node[dir] as { directory: FileSystemTree }).directory;
    }
    node[parts[parts.length - 1]!] = { file: { contents } };
  }
  return root;
}

async function defaultBoot(): Promise<WebContainerLike> {
  const { WebContainer } = await import('@webcontainer/api');
  return (await WebContainer.boot()) as unknown as WebContainerLike;
}

function tail(text: string, lines = 30): string {
  return stripAnsi(text).trim().split(/\r?\n/).slice(-lines).join('\n');
}

/**
 * Full Node.js runtime inside the browser via WebContainers (requires a cross-origin isolated page).
 * Runs real `npm install`, `tsc --noEmit` and `vite build`, then serves the app with the Vite dev server.
 */
export class WebContainerSandbox implements SandboxRuntime {
  readonly kind = 'webcontainer' as const;
  private container: Promise<WebContainerLike> | undefined;
  private written: ProjectFiles = {};
  private installedManifest: string | undefined;
  private serverUrl: Promise<string> | undefined;

  constructor(private readonly options: WebContainerSandboxOptions = {}) {}

  static isSupported(): boolean {
    return typeof globalThis !== 'undefined' && (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated === true;
  }

  private getContainer(): Promise<WebContainerLike> {
    this.container ??= (this.options.boot ?? defaultBoot)();
    return this.container;
  }

  private async run(command: string, args: string[]): Promise<{ code: number; output: string }> {
    const container = await this.getContainer();
    const proc = await container.spawn(command, args);
    let output = '';
    const reader = proc.output.getReader();
    const pump = (async () => {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        output += value;
        this.options.onLog?.(value);
      }
    })();
    const code = await proc.exit;
    await pump.catch(() => {});
    return { code, output };
  }

  async sync(input: ProjectFiles): Promise<ProjectFiles> {
    const project = createViteProject(normalizeFiles(input), { bridge: true, ...this.options.scaffold });
    const container = await this.getContainer();
    const changed: ProjectFiles = {};
    for (const [path, contents] of Object.entries(project)) if (this.written[path] !== contents) changed[path] = contents;
    if (Object.keys(changed).length) await container.mount(toFileSystemTree(changed));
    for (const path of Object.keys(this.written)) {
      if (!(path in project)) await container.fs.rm(path, { force: true });
    }
    this.written = project;
    return project;
  }

  private async install(manifest: string): Promise<Diagnostic[]> {
    if (this.installedManifest === manifest) return [];
    const { code, output } = await this.run('npm', ['install', '--no-audit', '--no-fund']);
    if (code !== 0) return [{ source: 'build', message: `npm install failed:\n${tail(output)}` }];
    this.installedManifest = manifest;
    return [];
  }

  async typecheck(files: ProjectFiles): Promise<Diagnostic[]> {
    const project = await this.sync(files);
    const installErrors = await this.install(project['package.json']!);
    if (installErrors.length) return installErrors;
    const { code, output } = await this.run('npx', ['tsc', '--noEmit', '-p', '.', '--pretty', 'false']);
    if (code === 0) return [];
    const diagnostics = parseTscOutput(output);
    return diagnostics.length ? diagnostics : [{ source: 'typescript', message: tail(output) }];
  }

  private startServer(): Promise<string> {
    this.serverUrl ??= (async () => {
      const container = await this.getContainer();
      const ready = new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Timed out waiting for the Vite dev server')), this.options.serverTimeoutMs ?? 60_000);
        container.on('server-ready', (_port, url) => {
          clearTimeout(timer);
          resolve(url);
        });
      });
      await container.spawn('npm', ['run', 'dev']);
      return ready;
    })();
    this.serverUrl.catch(() => (this.serverUrl = undefined));
    return this.serverUrl;
  }

  async verify(files: ProjectFiles): Promise<VerifyResult> {
    const start = Date.now();
    const done = (diagnostics: Diagnostic[], url?: string): VerifyResult => ({ ok: diagnostics.length === 0, diagnostics, url, durationMs: Date.now() - start });

    const typeDiagnostics = await this.typecheck(files);
    if (typeDiagnostics.length) return done(typeDiagnostics);
    const build = await this.run('npx', ['vite', 'build', '--logLevel', 'error']);
    if (build.code !== 0) return done([{ source: 'build', message: tail(build.output) || `vite build exited with code ${build.code}` }]);
    try {
      return done([], await this.startServer());
    } catch (error) {
      return done([{ source: 'runtime', message: String(error) }]);
    }
  }

  async dispose(): Promise<void> {
    if (this.container) (await this.container).teardown();
    this.container = undefined;
    this.serverUrl = undefined;
    this.written = {};
    this.installedManifest = undefined;
  }
}
