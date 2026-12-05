import { describe, expect, it } from 'vitest';
import { formatDiagnostics, parseTscOutput } from '../src/diagnostics';
import { InBrowserSandbox } from '../src/in-browser-sandbox';
import { loadNodeLibFiles } from '../src/node';
import { collectBarePackages, collectImports } from '../src/project';
import { createViteProject, slugify } from '../src/scaffold';
import { STARTER_FILES } from '../src/template';
import { createSandboxClient, exposeSandbox } from '../src/worker-rpc';

describe('InBrowserSandbox', () => {
  const sandbox = new InBrowserSandbox({ libFiles: async () => loadNodeLibFiles() });

  it('verifies a valid project and produces a runnable preview document', async () => {
    const result = await sandbox.verify(STARTER_FILES, { preview: { title: 'Starter', badge: true } });
    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual([]);
    expect(result.html).toContain('<script type="importmap">');
    expect(result.html).toContain('Built with S9');
  });

  it('collects type and build diagnostics and withholds the preview', async () => {
    const result = await sandbox.verify({ ...STARTER_FILES, 'src/App.tsx': `export default function App() { return <div>{undefinedThing}</div> }` });
    expect(result.ok).toBe(false);
    expect(result.html).toBeUndefined();
    expect(result.diagnostics.some((d) => d.code === 'TS2304')).toBe(true);
  });

  it('works over a MessagePort (Web Worker RPC)', async () => {
    const { port1, port2 } = new MessageChannel();
    exposeSandbox(sandbox, port1 as unknown as Parameters<typeof exposeSandbox>[1]);
    const client = createSandboxClient(port2 as unknown as Parameters<typeof createSandboxClient>[0]);
    await client.warmup();
    const diagnostics = await client.typecheck({ 'src/main.ts': 'const a: string = 1;' });
    expect(diagnostics).toHaveLength(1);
    const verified = await client.verify(STARTER_FILES);
    expect(verified.ok).toBe(true);
    port1.close();
    port2.close();
  });
});

describe('project helpers', () => {
  it('collects imports and bare packages', () => {
    const src = `import React from 'react';\nimport { x } from "./x";\nexport * from '@scope/pkg/sub';\nconst m = import('lodash-es');\nimport type { T } from 'zod';`;
    expect(collectImports(src)).toEqual(['react', './x', '@scope/pkg/sub', 'lodash-es', 'zod']);
    expect(collectBarePackages({ 'src/a.ts': src, 'README.md': "import 'nope'" })).toEqual(['@scope/pkg', 'lodash-es', 'react', 'zod']);
  });

  it('scaffolds a standalone Vite project with detected dependencies', () => {
    const project = createViteProject({ ...STARTER_FILES, 'src/x.tsx': `import { motion } from 'framer-motion';` }, { name: 'My App!', badge: true });
    const pkg = JSON.parse(project['package.json']!);
    expect(pkg.name).toBe('my-app');
    expect(pkg.dependencies['framer-motion']).toBe('latest');
    expect(project['index.html']).toContain('src="/src/main.tsx"');
    expect(project['index.html']).toContain('Built with S9');
    expect(project['tailwind.config.js']).toBeDefined();
    expect(project['src/App.tsx']).toBe(STARTER_FILES['src/App.tsx']);
    expect(createViteProject(STARTER_FILES)['index.html']).not.toContain('Built with S9');
    expect(slugify('***')).toBe('s9-app');
  });

  it('parses tsc output and formats diagnostics for the LLM', () => {
    const output = `src/App.tsx(3,7): error TS2322: Type 'string' is not assignable to type 'number'.\n  Extra context line\nsrc/b.ts(1,1): error TS1005: ';' expected.\n`;
    const diagnostics = parseTscOutput(output);
    expect(diagnostics).toHaveLength(2);
    expect(diagnostics[0]).toMatchObject({ file: 'src/App.tsx', line: 3, column: 7, code: 'TS2322' });
    expect(diagnostics[0]!.message).toContain('Extra context line');
    expect(formatDiagnostics(diagnostics, 1)).toBe(
      `[typescript TS2322] src/App.tsx:3:7 Type 'string' is not assignable to type 'number'.\nExtra context line\n…and 1 more`,
    );
  });
});
