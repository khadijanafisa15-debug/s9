import { OllamaProvider, PROVIDERS, type ProviderId } from '@s9/self-healing-agent';
import { useState } from 'react';
import type { StudioSettings } from '../lib/settings';
import { Modal } from './Modal';

interface Props {
  settings: StudioSettings;
  webContainersSupported: boolean;
  onSave: (settings: StudioSettings) => void;
  onClose: () => void;
}

export function SettingsDialog({ settings, webContainersSupported, onSave, onClose }: Props) {
  const [draft, setDraft] = useState(settings);
  const [ollama, setOllama] = useState<{ models?: string[]; error?: string; loading?: boolean }>({});
  const meta = PROVIDERS[draft.provider];
  const set = <K extends keyof StudioSettings>(key: K, value: StudioSettings[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const detectOllama = async () => {
    setOllama({ loading: true });
    try {
      const models = await new OllamaProvider(draft.models.ollama, draft.ollamaUrl).listModels();
      setOllama({ models });
    } catch (e) {
      setOllama({ error: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <Modal title="Model & runtime" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(draft);
          onClose();
        }}
      >
        <label className="field">
          <span>Provider</span>
          <select value={draft.provider} onChange={(e) => set('provider', e.target.value as ProviderId)}>
            {(Object.keys(PROVIDERS) as ProviderId[]).map((id) => (
              <option key={id} value={id}>
                {PROVIDERS[id].label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Model</span>
          <input value={draft.models[draft.provider]} onChange={(e) => set('models', { ...draft.models, [draft.provider]: e.target.value })} list="ollama-models" />
          {ollama.models && (
            <datalist id="ollama-models">
              {ollama.models.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          )}
        </label>
        {draft.provider === 'ollama' ? (
          <>
            <label className="field">
              <span>Ollama URL</span>
              <input value={draft.ollamaUrl} onChange={(e) => set('ollamaUrl', e.target.value)} />
            </label>
            <div className="field-row">
              <button type="button" className="btn btn-sm btn-ghost" onClick={detectOllama} disabled={ollama.loading}>
                {ollama.loading ? 'Checking…' : 'Test connection'}
              </button>
              {ollama.models && <span className="ok">Connected · {ollama.models.length} model(s): {ollama.models.slice(0, 4).join(', ')}</span>}
              {ollama.error && <span className="err">{ollama.error}</span>}
            </div>
            <p className="help">
              Browsers need CORS access: start Ollama with <code>OLLAMA_ORIGINS="{typeof location !== 'undefined' ? location.origin : '*'}" ollama serve</code>.
            </p>
          </>
        ) : (
          <div className="field">
            <label htmlFor="api-key">{meta.label} API key</label>
            <input
              id="api-key"
              type="password"
              autoComplete="off"
              value={draft.apiKeys[draft.provider] ?? ''}
              onChange={(e) => set('apiKeys', { ...draft.apiKeys, [draft.provider]: e.target.value })}
              placeholder="Stored only in this browser"
            />
            {meta.keyUrl && (
              <a className="help" href={meta.keyUrl} target="_blank" rel="noreferrer">
                Get a key ↗
              </a>
            )}
          </div>
        )}
        <label className="field">
          <span>Self-healing attempts</span>
          <input type="number" min={1} max={6} value={draft.maxAttempts} onChange={(e) => set('maxAttempts', Math.min(6, Math.max(1, Number(e.target.value) || 1)))} />
        </label>
        <fieldset className="field">
          <legend>Sandbox runtime</legend>
          <label className="radio">
            <input type="radio" checked={draft.runtime === 'in-browser'} onChange={() => set('runtime', 'in-browser')} />
            In-browser (TypeScript + esbuild-wasm, instant)
          </label>
          <label className="radio">
            <input type="radio" checked={draft.runtime === 'webcontainer'} disabled={!webContainersSupported} onChange={() => set('runtime', 'webcontainer')} />
            WebContainer (full Node + Vite in the browser){!webContainersSupported && ' — needs cross-origin isolation'}
          </label>
        </fieldset>
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}
