import { unzipSync, strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { buildProjectFiles, customDomainFiles, exportFileName, isValidDomain, zipProject } from '../src/lib/export';
import { decodeProject, encodeProject, shareUrl } from '../src/lib/share';

const files = { 'src/main.tsx': "import App from './App';\n", 'src/App.tsx': 'export default function App() { return <h1>héllo ✨</h1>; }\n' };

describe('share links', () => {
  it('round-trips a project through a compressed URL fragment', () => {
    const url = shareUrl({ name: 'Demo', files }, 'https://s9.dev/studio#old');
    expect(url.startsWith('https://s9.dev/studio#s9=')).toBe(true);
    expect(url).not.toMatch(/[+/=]$/);
    expect(decodeProject(url.slice(url.indexOf('#')))).toEqual({ name: 'Demo', files });
  });

  it('ignores foreign or corrupt fragments', () => {
    expect(decodeProject('#section')).toBeUndefined();
    expect(decodeProject('#s9=not-valid!!')).toBeUndefined();
    expect(decodeProject(encodeProject({ name: 'x', files: {} }))).toEqual({ name: 'x', files: {} });
  });
});

describe('exports', () => {
  it('builds a runnable Vite project with the S9 badge by default', () => {
    const project = buildProjectFiles(files, { name: 'My App', badge: true });
    expect(Object.keys(project)).toEqual(expect.arrayContaining(['package.json', 'index.html', 'vite.config.ts', 'src/App.tsx', 'README.md']));
    expect(project['index.html']).toContain('Built with S9');
    expect(buildProjectFiles(files, { name: 'My App', badge: false })['index.html']).not.toContain('Built with S9');
  });

  it('adds deploy configuration for custom domains', () => {
    const project = buildProjectFiles(files, { name: 'x', badge: false, domain: 'App.Example.com ' });
    expect(project['public/CNAME']).toBe('app.example.com\n');
    expect(JSON.parse(project['vercel.json']!).outputDirectory).toBe('dist');
    expect(project['.github/workflows/deploy.yml']).toContain('actions/deploy-pages');
    expect(customDomainFiles('a.io')['DEPLOY.md']).toContain('a.io');
  });

  it('validates domains', () => {
    expect(isValidDomain('app.example.com')).toBe(true);
    expect(isValidDomain('example.co.uk')).toBe(true);
    for (const bad of ['localhost', 'http://x.com', '-a.com', 'a..com', 'a_b.com']) expect(isValidDomain(bad)).toBe(false);
  });

  it('zips files under a folder', () => {
    const zipped = unzipSync(zipProject({ 'a.txt': 'A', 'src/b.ts': 'B' }, 'proj'));
    expect(Object.keys(zipped).sort()).toEqual(['proj/a.txt', 'proj/src/b.ts']);
    expect(strFromU8(zipped['proj/src/b.ts']!)).toBe('B');
    expect(exportFileName('My Cool App!', 'zip')).toBe('my-cool-app.zip');
  });
});
