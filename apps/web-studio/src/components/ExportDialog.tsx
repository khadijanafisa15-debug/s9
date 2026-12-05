import { slugify, type ProjectFiles } from '@s9/wasm-sandbox/browser';
import { useState, type ReactNode } from 'react';
import type { LicenseState } from '../hooks/useLicense';
import { buildProjectFiles, downloadBlob, exportFileName, isValidDomain, zipProject } from '../lib/export';
import { pushToGitHub } from '../lib/github';
import { shareUrl } from '../lib/share';
import { Modal, ProBadge } from './Modal';

interface Props {
  name: string;
  files: ProjectFiles;
  license: LicenseState;
  /** Builds a standalone single-file HTML of the app. */
  buildStandalone: (badge: boolean) => Promise<string>;
  onUpgrade: () => void;
  onClose: () => void;
}

type Status = { kind: 'ok' | 'err' | 'busy'; text: ReactNode } | undefined;

export function ExportDialog({ name, files, license, buildStandalone, onUpgrade, onClose }: Props) {
  const [whiteLabel, setWhiteLabel] = useState(false);
  const [domain, setDomain] = useState('');
  const [repo, setRepo] = useState(slugify(name));
  const [token, setToken] = useState('');
  const [isPrivate, setIsPrivate] = useState(true);
  const [status, setStatus] = useState<Status>();
  const badge = !(license.can('white-label') && whiteLabel);

  const run = async (label: string, task: () => Promise<ReactNode | void>) => {
    setStatus({ kind: 'busy', text: `${label}…` });
    try {
      const text = await task();
      setStatus({ kind: 'ok', text: text ?? `${label} — done.` });
    } catch (e) {
      setStatus({ kind: 'err', text: e instanceof Error ? e.message : String(e) });
    }
  };

  const copyShareLink = () =>
    run('Copying share link', async () => {
      const url = shareUrl({ name, files }, location.href);
      await navigator.clipboard.writeText(url);
      return url.length > 8000 ? 'Link copied (it is long — a ZIP may be easier to share).' : 'Share link copied — anyone can open and remix it in S9.';
    });

  const proGate = (feature: Parameters<LicenseState['can']>[0], action: () => void) => () => (license.can(feature) ? action() : onUpgrade());

  return (
    <Modal title="Share & export" onClose={onClose} wide>
      <div className="export-grid">
        <section className="export-card">
          <h3>Share</h3>
          <p>A link that contains the whole project (compressed into the URL — nothing is uploaded).</p>
          <button className="btn btn-primary" onClick={copyShareLink}>
            Copy “Built with S9” link
          </button>
        </section>

        <section className="export-card">
          <h3>Download</h3>
          <p>Standalone HTML runs anywhere; the ZIP is a full Vite + React + Tailwind project.</p>
          <div className="btn-row">
            <button className="btn btn-ghost" onClick={() => run('Building HTML', async () => downloadBlob(await buildStandalone(badge), exportFileName(name, 'html'), 'text/html'))}>
              Single-file HTML
            </button>
            <button className="btn btn-ghost" onClick={() => run('Zipping project', async () => downloadBlob(zipProject(buildProjectFiles(files, { name, badge }), slugify(name)), exportFileName(name, 'zip'), 'application/zip'))}>
              Project ZIP
            </button>
          </div>
          <label className="checkbox">
            <input type="checkbox" checked={!badge} onChange={(e) => (license.can('white-label') ? setWhiteLabel(e.target.checked) : onUpgrade())} />
            Remove “Built with S9” badge <ProBadge />
          </label>
        </section>

        <section className="export-card">
          <h3>
            Custom domain <ProBadge />
          </h3>
          <p>Adds CNAME, Netlify, Vercel and GitHub Pages deploy configs for your domain.</p>
          <input className="input" placeholder="app.example.com" value={domain} onChange={(e) => setDomain(e.target.value)} aria-label="Custom domain" />
          <button
            className="btn btn-ghost"
            onClick={proGate('custom-domain', () =>
              run('Preparing domain export', async () => {
                if (!isValidDomain(domain)) throw new Error('Enter a valid domain, e.g. app.example.com');
                downloadBlob(zipProject(buildProjectFiles(files, { name, badge, domain }), slugify(name)), exportFileName(name, 'zip'), 'application/zip');
                return `Exported for ${domain.trim()} — see DEPLOY.md for DNS steps.`;
              }),
            )}
          >
            Export for domain
          </button>
        </section>

        <section className="export-card">
          <h3>
            Push to GitHub <ProBadge />
          </h3>
          <p>Commits the project straight from your browser. Your token is used once and never stored.</p>
          <input className="input" placeholder="repository-name" value={repo} onChange={(e) => setRepo(e.target.value)} aria-label="Repository name" />
          <input className="input" type="password" placeholder="GitHub token (repo scope)" value={token} onChange={(e) => setToken(e.target.value)} aria-label="GitHub token" autoComplete="off" />
          <label className="checkbox">
            <input type="checkbox" checked={isPrivate} onChange={(e) => setIsPrivate(e.target.checked)} /> Private repository
          </label>
          <button
            className="btn btn-ghost"
            onClick={proGate('github-push', () =>
              run('Pushing to GitHub', async () => {
                if (!token.trim()) throw new Error('Paste a GitHub token with repo scope.');
                const result = await pushToGitHub({ token: token.trim(), repo, files: buildProjectFiles(files, { name, badge }), private: isPrivate, message: `Update ${name} from S9 Studio` });
                return (
                  <>
                    {result.created ? 'Created' : 'Updated'}{' '}
                    <a href={result.url} target="_blank" rel="noreferrer">
                      {result.url}
                    </a>
                  </>
                );
              }),
            )}
          >
            Push
          </button>
        </section>
      </div>
      {status && (
        <p className={`status status-${status.kind}`} role="status">
          {status.text}
        </p>
      )}
    </Modal>
  );
}
