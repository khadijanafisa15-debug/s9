import { PROVIDERS } from '@s9/self-healing-agent';
import type { LicenseState } from '../hooks/useLicense';
import type { StudioSettings } from '../lib/settings';

interface Props {
  name: string;
  onRename: (name: string) => void;
  settings: StudioSettings;
  license: LicenseState;
  onSettings: () => void;
  onLicense: () => void;
  onExport: () => void;
  onReset: () => void;
}

export function Header({ name, onRename, settings, license, onSettings, onLicense, onExport, onReset }: Props) {
  return (
    <header className="topbar">
      <div className="brand">
        <span className="logo" aria-hidden>
          S9
        </span>
        <input className="project-name" value={name} onChange={(e) => onRename(e.target.value)} aria-label="Project name" maxLength={60} />
      </div>
      <div className="topbar-actions">
        <button className="chip" onClick={onSettings} title="Model & runtime settings">
          <span className={`dot ${settings.provider === 'ollama' ? 'dot-local' : 'dot-cloud'}`} />
          {PROVIDERS[settings.provider].label} · {settings.models[settings.provider]}
        </button>
        <button className="btn btn-ghost" onClick={onReset} title="Start a new project">
          New
        </button>
        {license.isPro ? (
          <button className="btn btn-ghost" onClick={onLicense}>
            <span className="pro-badge">PRO</span> Active
          </button>
        ) : (
          <button className="btn btn-ghost" onClick={onLicense}>
            Upgrade to Pro
          </button>
        )}
        <button className="btn btn-primary" onClick={onExport}>
          Built with S9 · Share
        </button>
      </div>
    </header>
  );
}
