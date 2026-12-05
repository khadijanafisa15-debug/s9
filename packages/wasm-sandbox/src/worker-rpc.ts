import type { InBrowserSandbox, VerifyOptions } from './in-browser-sandbox';
import type { Diagnostic, ProjectFiles, SandboxRuntime, VerifyResult } from './types';

export interface PortLike {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  start?(): void;
}

type Method = 'warmup' | 'typecheck' | 'verify';
interface RpcRequest {
  id: number;
  method: Method;
  args: unknown[];
}
interface RpcResponse {
  id: number;
  result?: unknown;
  error?: string;
}

/** Serves an InBrowserSandbox over a Worker / MessagePort. Call inside the worker. */
export function exposeSandbox(sandbox: Pick<InBrowserSandbox, Method>, port: PortLike): void {
  port.addEventListener('message', async (event: MessageEvent<RpcRequest>) => {
    const { id, method, args } = event.data ?? ({} as RpcRequest);
    if (typeof id !== 'number' || !(method in sandbox)) return;
    try {
      const result = await (sandbox[method] as (...a: unknown[]) => unknown)(...args);
      port.postMessage({ id, result } satisfies RpcResponse);
    } catch (error) {
      port.postMessage({ id, error: error instanceof Error ? error.message : String(error) } satisfies RpcResponse);
    }
  });
  port.start?.();
}

export interface SandboxClient extends SandboxRuntime {
  readonly kind: 'in-browser';
  warmup(): Promise<void>;
  verify(files: ProjectFiles, options?: VerifyOptions): Promise<VerifyResult>;
}

/** Main-thread proxy so type-checking and bundling never block the UI. */
export function createSandboxClient(port: PortLike): SandboxClient {
  let nextId = 1;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  port.addEventListener('message', (event: MessageEvent<RpcResponse>) => {
    const entry = pending.get(event.data?.id);
    if (!entry) return;
    pending.delete(event.data.id);
    if (event.data.error !== undefined) entry.reject(new Error(event.data.error));
    else entry.resolve(event.data.result);
  });
  port.start?.();
  const call = <T>(method: Method, ...args: unknown[]) =>
    new Promise<T>((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      port.postMessage({ id, method, args } satisfies RpcRequest);
    });
  return {
    kind: 'in-browser',
    warmup: () => call<void>('warmup'),
    typecheck: (files) => call<Diagnostic[]>('typecheck', files),
    verify: (files, options) => call<VerifyResult>('verify', files, options),
  };
}
