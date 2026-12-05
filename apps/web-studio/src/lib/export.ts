import { strToU8, zipSync } from 'fflate';
import { createViteProject, slugify, type ProjectFiles } from '@s9/wasm-sandbox/browser';

export interface ExportOptions {
  name: string;
  /** false only for Pro (white-label). */
  badge: boolean;
}

export interface DomainExportOptions extends ExportOptions {
  domain: string;
}

const DOMAIN_RE = /^(?=.{1,253}$)(?!-)([a-z0-9-]{1,63}(?<!-)\.)+[a-z]{2,63}$/i;

export function isValidDomain(domain: string): boolean {
  return DOMAIN_RE.test(domain.trim());
}

/** Deploy configs so the exported project serves on a custom domain (GitHub Pages, Netlify, Vercel). */
export function customDomainFiles(domain: string): ProjectFiles {
  const host = domain.trim().toLowerCase();
  return {
    'public/CNAME': `${host}\n`,
    'netlify.toml': `[build]\n  command = "npm run build"\n  publish = "dist"\n\n[[redirects]]\n  from = "/*"\n  to = "/index.html"\n  status = 200\n`,
    'vercel.json': `${JSON.stringify({ buildCommand: 'npm run build', outputDirectory: 'dist', rewrites: [{ source: '/(.*)', destination: '/index.html' }] }, null, 2)}\n`,
    '.github/workflows/deploy.yml': `name: Deploy to GitHub Pages
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: read
  pages: write
  id-token: write
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: \${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm install
      - run: npm run build
      - uses: actions/upload-pages-artifact@v3
        with:
          path: dist
      - id: deployment
        uses: actions/deploy-pages@v4
`,
    'DEPLOY.md': `# Deploying to ${host}

1. Push this folder to a GitHub repository (or use S9's "Push to GitHub").
2. Pick a host:
   - **GitHub Pages**: enable Pages → "GitHub Actions"; the included workflow builds and deploys. \`public/CNAME\` sets the domain.
   - **Netlify / Vercel**: import the repo; \`netlify.toml\` / \`vercel.json\` are preconfigured. Add \`${host}\` under Domains.
3. DNS: point a \`CNAME\` record for \`${host}\` to your host (e.g. \`<user>.github.io\`, \`<site>.netlify.app\`, \`cname.vercel-dns.com\`).
`,
  };
}

export function buildProjectFiles(files: ProjectFiles, options: ExportOptions & { domain?: string }): ProjectFiles {
  const project = createViteProject(files, { name: options.name, title: options.name, badge: options.badge });
  if (!project['README.md']) {
    project['README.md'] = `# ${options.name}\n\nGenerated with [S9](https://github.com/khadijanafisa15-debug/s9).\n\n\`\`\`sh\nnpm install\nnpm run dev\n\`\`\`\n`;
  }
  return options.domain ? { ...project, ...customDomainFiles(options.domain) } : project;
}

export function zipProject(files: ProjectFiles, folder: string): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  for (const [path, contents] of Object.entries(files)) entries[`${folder}/${path}`] = strToU8(contents);
  return zipSync(entries, { level: 6 });
}

export function exportFileName(name: string, ext: string): string {
  return `${slugify(name)}.${ext}`;
}

export function downloadBlob(data: BlobPart | Uint8Array, fileName: string, type: string): void {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
