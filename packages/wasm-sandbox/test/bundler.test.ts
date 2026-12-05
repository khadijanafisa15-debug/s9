import { describe, expect, it } from 'vitest';
import { bundleProject, cssModule, resolveProjectFile } from '../src/bundler';
import { STARTER_FILES } from '../src/template';

describe('bundleProject (esbuild-wasm)', () => {
  it('bundles the starter app and keeps npm imports external', async () => {
    const result = await bundleProject(STARTER_FILES);
    expect(result.ok).toBe(true);
    expect(result.externals).toEqual(['react', 'react-dom/client', 'react/jsx-runtime']);
    expect(result.code).toContain('Describe an app');
    expect(result.code).toContain('text/tailwindcss');
  });

  it('resolves nested relative imports, index files and JSON', async () => {
    const result = await bundleProject({
      'src/main.tsx': `import { greet } from './lib';\nimport data from './data.json';\nconsole.log(greet(data.name));`,
      'src/lib/index.ts': `export const greet = (n: string) => 'hello ' + n;`,
      'src/data.json': '{"name":"s9"}',
    });
    expect(result.ok).toBe(true);
    expect(result.code).toContain('hello ');
    expect(result.code).toContain('"s9"');
  });

  it('returns located build diagnostics for syntax errors', async () => {
    const result = await bundleProject({ 'src/main.tsx': `const x = ;\n` });
    expect(result.ok).toBe(false);
    expect(result.diagnostics[0]).toMatchObject({ source: 'build', file: 'src/main.tsx', line: 1 });
  });

  it('reports unresolved local imports', async () => {
    const result = await bundleProject({ 'src/main.tsx': `import './missing';` });
    expect(result.ok).toBe(false);
    expect(result.diagnostics[0]!.message).toMatch(/Could not resolve "\.\/missing"/);
  });

  it('fails clearly when there is no entry point', async () => {
    const result = await bundleProject({ 'src/App.tsx': 'export {}' });
    expect(result.ok).toBe(false);
    expect(result.diagnostics[0]!.message).toMatch(/No entry point/);
  });

  it('resolves extensions and index files', () => {
    const files = { 'src/a.tsx': '', 'src/b/index.ts': '' };
    expect(resolveProjectFile(files, 'src/a')).toBe('src/a.tsx');
    expect(resolveProjectFile(files, 'src/b')).toBe('src/b/index.ts');
    expect(resolveProjectFile(files, 'src/c')).toBeUndefined();
  });

  it('uses plain CSS style tags when Tailwind directives are absent', () => {
    expect(cssModule('body{color:red}', 'a.css')).toContain('"text/css"');
    expect(cssModule('@tailwind base;', 'a.css')).toContain('"text/tailwindcss"');
  });
});
