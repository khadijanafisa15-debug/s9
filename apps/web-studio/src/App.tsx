import type { ProjectFiles } from '@s9/wasm-sandbox/browser';
import { useCallback, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { ChatPanel } from './components/ChatPanel';
import { CodeInspector } from './components/CodeInspector';
import { ExportDialog } from './components/ExportDialog';
import { Header } from './components/Header';
import { LicenseDialog } from './components/LicenseDialog';
import { PreviewPane } from './components/PreviewPane';
import { SettingsDialog } from './components/SettingsDialog';
import { useLicense } from './hooks/useLicense';
import { useStudio } from './hooks/useStudio';
import { defaultDeps, type StudioDeps } from './lib/deps';
import { getWorkerSandbox, webContainersSupported } from './lib/sandbox';
import { loadSettings, providerReady, saveSettings, type StudioSettings } from './lib/settings';

export interface AppProps {
  deps?: StudioDeps;
  initialProject?: { name: string; files: ProjectFiles };
  buildStandalone?: (files: ProjectFiles, name: string, badge: boolean) => Promise<string>;
}

async function defaultStandalone(files: ProjectFiles, name: string, badge: boolean): Promise<string> {
  const result = await getWorkerSandbox().verify(files, { minify: true, preview: { title: name, badge, bridge: false } });
  if (!result.ok || !result.html) throw new Error(`Build failed: ${result.diagnostics[0]?.message ?? 'unknown error'}`);
  return result.html;
}

type Dialog = 'settings' | 'license' | 'export' | undefined;

export function App({ deps: injected, initialProject, buildStandalone = defaultStandalone }: AppProps) {
  const deps = useMemo(() => injected ?? defaultDeps(), [injected]);
  const [settings, setSettings] = useState<StudioSettings>(() => loadSettings());
  const [dialog, setDialog] = useState<Dialog>();
  const [selected, setSelected] = useState<string>();
  const [widths, setWidths] = useState({ chat: 30, inspector: 34 });
  const studio = useStudio(deps, settings, initialProject);
  const license = useLicense(deps.license);
  const layoutRef = useRef<HTMLDivElement>(null);

  const saveAndApply = useCallback((next: StudioSettings) => {
    saveSettings(next);
    setSettings(next);
  }, []);

  const startDrag = (which: 'chat' | 'inspector') => (e: ReactPointerEvent) => {
    e.preventDefault();
    const layout = layoutRef.current;
    if (!layout) return;
    const rect = layout.getBoundingClientRect();
    document.body.classList.add('dragging');
    const onMove = (ev: PointerEvent) => {
      const pct = ((ev.clientX - rect.left) / rect.width) * 100;
      setWidths((w) => (which === 'chat' ? { ...w, chat: Math.min(50, Math.max(18, pct)) } : { ...w, inspector: Math.min(60, Math.max(0, pct - w.chat)) }));
    };
    const onUp = () => {
      document.body.classList.remove('dragging');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div className="app">
      <Header
        name={studio.name}
        onRename={studio.setName}
        settings={settings}
        license={license}
        onSettings={() => setDialog('settings')}
        onLicense={() => setDialog('license')}
        onExport={() => setDialog('export')}
        onReset={studio.reset}
      />
      <div className="layout" ref={layoutRef} style={{ gridTemplateColumns: `${widths.chat}% 6px ${widths.inspector}% 6px 1fr` }}>
        <ChatPanel
          messages={studio.messages}
          activity={studio.activity}
          busy={studio.busy}
          ready={providerReady(settings)}
          runtimeErrors={studio.runtimeErrors}
          onSend={studio.send}
          onStop={studio.stop}
          onFixRuntime={studio.fixRuntimeErrors}
          onOpenSettings={() => setDialog('settings')}
          onOpenFile={setSelected}
        />
        <div className="divider" role="separator" aria-orientation="vertical" aria-label="Resize chat" onPointerDown={startDrag('chat')} />
        {widths.inspector > 2 ? <CodeInspector files={studio.files} baseline={studio.baseline} selected={selected} onSelect={setSelected} onEdit={studio.editFile} onRebuild={() => void studio.rebuild()} busy={studio.busy} /> : <div />}
        <div className="divider" role="separator" aria-orientation="vertical" aria-label="Resize code inspector" onPointerDown={startDrag('inspector')} onDoubleClick={() => setWidths((w) => ({ ...w, inspector: w.inspector > 2 ? 0 : 34 }))} />
        <PreviewPane preview={studio.preview} phase={studio.activity.phase} buildErrors={studio.buildErrors} onRuntimeError={studio.reportRuntimeError} />
      </div>
      {dialog === 'settings' && <SettingsDialog settings={settings} webContainersSupported={webContainersSupported()} onSave={saveAndApply} onClose={() => setDialog(undefined)} />}
      {dialog === 'license' && <LicenseDialog license={license} checkoutUrl={import.meta.env.VITE_POLAR_CHECKOUT_URL} onClose={() => setDialog(undefined)} />}
      {dialog === 'export' && (
        <ExportDialog
          name={studio.name}
          files={studio.files}
          license={license}
          buildStandalone={(badge) => buildStandalone(studio.files, studio.name, badge)}
          onUpgrade={() => setDialog('license')}
          onClose={() => setDialog(undefined)}
        />
      )}
    </div>
  );
}
