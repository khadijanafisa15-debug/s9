import { useState } from 'react';
import type { LicenseState } from '../hooks/useLicense';
import { PRO_FEATURES } from '../lib/license';
import { Modal } from './Modal';

export function LicenseDialog({ license, checkoutUrl, onClose }: { license: LicenseState; checkoutUrl?: string; onClose: () => void }) {
  const [key, setKey] = useState('');
  const active = license.isPro && license.license;
  return (
    <Modal title="S9 Pro" onClose={onClose}>
      <ul className="feature-list">
        {Object.values(PRO_FEATURES).map((f) => (
          <li key={f}>✓ {f}</li>
        ))}
      </ul>
      {active ? (
        <div className="license-active">
          <p>
            License <code>{active.displayKey}</code> is active{active.expiresAt ? ` until ${new Date(active.expiresAt).toLocaleDateString()}` : ''}.
          </p>
          <button className="btn btn-ghost" onClick={() => void license.deactivate()}>
            Deactivate on this device
          </button>
        </div>
      ) : (
        <form
          className="form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await license.activate(key)) setKey('');
          }}
        >
          <label className="field">
            <span>Polar license key</span>
            <input value={key} onChange={(e) => setKey(e.target.value)} placeholder="S9-XXXX-XXXX-XXXX" autoComplete="off" disabled={!license.configured} />
          </label>
          {!license.configured && <p className="err">Polar is not configured for this build (set VITE_POLAR_ORGANIZATION_ID).</p>}
          {license.error && (
            <p className="err" role="alert">
              {license.error}
            </p>
          )}
          <div className="form-actions">
            {checkoutUrl && (
              <a className="btn btn-ghost" href={checkoutUrl} target="_blank" rel="noreferrer">
                Buy Pro ↗
              </a>
            )}
            <button type="submit" className="btn btn-primary" disabled={!key.trim() || license.pending || !license.configured}>
              {license.pending ? 'Activating…' : 'Activate'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
