import { describe, expect, it, vi } from 'vitest';
import { isBridgeMessage, probeRuntime, toRuntimeDiagnostic } from '../src/lib/runtime-probe';

function post(iframe: HTMLIFrameElement, data: unknown) {
  window.dispatchEvent(new MessageEvent('message', { data, source: iframe.contentWindow }));
}

describe('runtime probe', () => {
  it('recognises bridge messages', () => {
    expect(isBridgeMessage({ source: 's9-preview', type: 'ready' })).toBe(true);
    expect(isBridgeMessage({ type: 'ready' })).toBe(false);
    expect(toRuntimeDiagnostic({ source: 's9-preview', type: 'error', message: 'boom', stack: 'Error: x\n at App' })).toEqual({ source: 'runtime', message: 'boom\nError: x\n at App' });
  });

  it('passes when the app boots cleanly', async () => {
    const promise = probeRuntime({ html: '<p>hi</p>' }, { settleMs: 5 });
    const iframe = document.querySelector('iframe')!;
    expect(iframe.getAttribute('sandbox')).toContain('allow-scripts');
    post(iframe, { source: 's9-preview', type: 'ready' });
    await expect(promise).resolves.toEqual({ ok: true, diagnostics: [], timedOut: false });
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('collects runtime errors and ignores other frames', async () => {
    const promise = probeRuntime({ html: '' }, { settleMs: 5 });
    const iframe = document.querySelector('iframe')!;
    window.dispatchEvent(new MessageEvent('message', { data: { source: 's9-preview', type: 'error', message: 'other' } }));
    post(iframe, { source: 's9-preview', type: 'error', message: 'Cannot read properties of undefined' });
    const result = await promise;
    expect(result.ok).toBe(false);
    expect(result.diagnostics).toEqual([{ source: 'runtime', message: 'Cannot read properties of undefined' }]);
  });

  it('times out without failing verification', async () => {
    vi.useFakeTimers();
    const promise = probeRuntime({ url: 'about:blank' }, { timeoutMs: 100 });
    vi.advanceTimersByTime(100);
    await expect(promise).resolves.toEqual({ ok: true, diagnostics: [], timedOut: true });
    vi.useRealTimers();
  });
});
