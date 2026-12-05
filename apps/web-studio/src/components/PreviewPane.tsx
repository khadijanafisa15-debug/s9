import type { Diagnostic } from '@s9/wasm-sandbox/browser';
import { useEffect, useRef, useState } from 'react';
import type { Phase, Preview } from '../hooks/useStudio';
import { isBridgeMessage, toRuntimeDiagnostic } from '../lib/runtime-probe';
import { formatDiagnostic } from './ChatPanel';

interface Props {
  preview: Preview;
  phase: Phase;
  buildErrors: Diagnostic[];
  onRuntimeError: (d: Diagnostic) => void;
}

const VIEWPORTS = { desktop: '100%', tablet: '768px', mobile: '390px' } as const;

export function PreviewPane({ preview, phase, buildErrors, onRuntimeError }: Props) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [viewport, setViewport] = useState<keyof typeof VIEWPORTS>('desktop');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source === ref.current?.contentWindow && isBridgeMessage(event.data) && event.data.type === 'error') onRuntimeError(toRuntimeDiagnostic(event.data));
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [onRuntimeError]);

  const openInTab = () => {
    if (preview.url) return window.open(preview.url, '_blank', 'noopener');
    if (!preview.html) return;
    const url = URL.createObjectURL(new Blob([preview.html], { type: 'text/html' }));
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const hasPreview = Boolean(preview.html || preview.url);
  return (
    <section className="preview" aria-label="Live preview">
      <div className="pane-toolbar">
        <div className="tabs">
          {(Object.keys(VIEWPORTS) as (keyof typeof VIEWPORTS)[]).map((v) => (
            <button key={v} className={viewport === v ? 'tab active' : 'tab'} onClick={() => setViewport(v)} aria-pressed={viewport === v}>
              {v[0]!.toUpperCase() + v.slice(1)}
            </button>
          ))}
        </div>
        <div className="toolbar-actions">
          {preview.durationMs !== undefined && <span className="muted">verified in {preview.durationMs} ms</span>}
          <button className="btn btn-sm btn-ghost" onClick={() => setReloadKey((k) => k + 1)} disabled={!hasPreview} aria-label="Reload preview">
            ↻
          </button>
          <button className="btn btn-sm btn-ghost" onClick={openInTab} disabled={!hasPreview}>
            Open ↗
          </button>
        </div>
      </div>
      <div className="preview-stage">
        {hasPreview ? (
          <iframe
            key={`${preview.version}-${reloadKey}`}
            ref={ref}
            title="App preview"
            className="preview-frame"
            style={{ width: VIEWPORTS[viewport] }}
            sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads"
            allow="clipboard-write"
            {...(preview.html ? { srcDoc: preview.html } : { src: preview.url })}
          />
        ) : buildErrors.length ? (
          <div className="preview-empty error">
            <strong>Build failed</strong>
            <pre>{buildErrors.slice(0, 6).map(formatDiagnostic).join('\n')}</pre>
          </div>
        ) : (
          <div className="preview-empty">
            <span className="spinner" aria-hidden /> {phase === 'booting' ? 'Booting in-browser sandbox (TypeScript + esbuild-wasm)…' : 'Waiting for first build…'}
          </div>
        )}
        {hasPreview && phase !== 'idle' && phase !== 'booting' && <div className="preview-overlay">Preview updates after the build passes verification</div>}
      </div>
    </section>
  );
}
