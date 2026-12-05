import { createSandboxClient, WebContainerSandbox, type Diagnostic, type ProjectFiles, type SandboxClient, type VerifyResult } from '@s9/wasm-sandbox/browser';
import { probeRuntime, type ProbeResult } from './runtime-probe';
import type { RuntimeKind } from './settings';

let client: SandboxClient | undefined;
let webcontainer: WebContainerSandbox | undefined;

/** In-browser sandbox running in a dedicated Web Worker (TypeScript + esbuild-wasm off the main thread). */
export function getWorkerSandbox(): SandboxClient {
  if (!client) {
    const worker = new Worker(new URL('../sandbox.worker.ts', import.meta.url), { type: 'module', name: 's9-sandbox' });
    client = createSandboxClient(worker);
    void client.warmup().catch(() => undefined);
  }
  return client;
}

export function getWebContainerSandbox(onLog?: (line: string) => void): WebContainerSandbox {
  webcontainer ??= new WebContainerSandbox({ onLog });
  return webcontainer;
}

export function webContainersSupported(): boolean {
  return WebContainerSandbox.isSupported();
}

export interface StudioVerification extends VerifyResult {
  runtime?: ProbeResult;
}

export interface StudioVerifierOptions {
  runtime: RuntimeKind;
  title?: string;
  probe?: typeof probeRuntime;
  onStage?: (stage: 'typecheck' | 'build' | 'runtime') => void;
}

/** Type-check + build in the sandbox, then smoke-test the result in a hidden iframe. */
export function createStudioVerifier(options: StudioVerifierOptions): { verify(files: ProjectFiles): Promise<StudioVerification> } {
  const probe = options.probe ?? probeRuntime;
  return {
    async verify(files) {
      options.onStage?.('typecheck');
      const result: StudioVerification =
        options.runtime === 'webcontainer'
          ? await getWebContainerSandbox().verify(files)
          : await getWorkerSandbox().verify(files, { preview: { title: options.title, bridge: true, badge: false } });
      if (!result.ok) return result;
      options.onStage?.('runtime');
      const target = result.html ? { html: result.html } : result.url ? { url: result.url } : undefined;
      if (!target) return result;
      const runtime = await probe(target);
      const diagnostics: Diagnostic[] = runtime.diagnostics;
      return { ...result, runtime, ok: diagnostics.length === 0, diagnostics };
    },
  };
}
