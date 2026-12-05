import type { Diagnostic } from '@s9/wasm-sandbox/browser';

export interface ProbeOptions {
  /** Max time to wait for the app to boot (CDN modules may be slow on first load). */
  timeoutMs?: number;
  /** Extra time after `ready` to catch errors thrown from effects. */
  settleMs?: number;
  container?: HTMLElement;
}

export interface ProbeResult {
  ok: boolean;
  diagnostics: Diagnostic[];
  timedOut: boolean;
}

interface BridgeMessage {
  source: 's9-preview';
  type: 'error' | 'console' | 'ready';
  message?: string;
  stack?: string;
}

export function isBridgeMessage(data: unknown): data is BridgeMessage {
  return typeof data === 'object' && data !== null && (data as { source?: string }).source === 's9-preview';
}

export function toRuntimeDiagnostic(message: BridgeMessage): Diagnostic {
  const stack = message.stack?.split('\n').slice(0, 4).join('\n');
  return { source: 'runtime', message: stack && !stack.includes(message.message ?? '') ? `${message.message}\n${stack}` : (stack ?? message.message ?? 'Unknown runtime error') };
}

/**
 * Boots a verified build in a hidden sandboxed iframe and listens to the preview bridge.
 * Uncaught errors become `runtime` diagnostics that the agent fixes before the visible preview updates.
 */
export function probeRuntime(target: { html: string } | { url: string }, options: ProbeOptions = {}): Promise<ProbeResult> {
  const { timeoutMs = 6000, settleMs = 400, container = document.body } = options;
  return new Promise((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals allow-popups');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.cssText = 'position:fixed;left:-10000px;top:0;width:1024px;height:768px;visibility:hidden;pointer-events:none';
    const errors: Diagnostic[] = [];
    let settleTimer: ReturnType<typeof setTimeout> | undefined;

    const finish = (timedOut: boolean) => {
      clearTimeout(timeout);
      clearTimeout(settleTimer);
      window.removeEventListener('message', onMessage);
      iframe.remove();
      resolve({ ok: errors.length === 0, diagnostics: errors, timedOut });
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframe.contentWindow || !isBridgeMessage(event.data)) return;
      if (event.data.type === 'error') {
        errors.push(toRuntimeDiagnostic(event.data));
        clearTimeout(settleTimer);
        settleTimer = setTimeout(() => finish(false), 150);
      } else if (event.data.type === 'ready') {
        settleTimer ??= setTimeout(() => finish(false), settleMs);
      }
    };
    const timeout = setTimeout(() => finish(true), timeoutMs);
    window.addEventListener('message', onMessage);
    if ('html' in target) iframe.srcdoc = target.html;
    else iframe.src = target.url;
    container.appendChild(iframe);
  });
}
