import { badgeHtml, PREVIEW_BRIDGE_SCRIPT } from './preview';
import { collectBarePackages, findEntry, normalizeFiles } from './project';
import type { ProjectFiles } from './types';

export interface ScaffoldOptions {
  name?: string;
  title?: string;
  badge?: boolean;
  badgeHref?: string;
  /** Inject the runtime error bridge into index.html (used inside WebContainers). */
  bridge?: boolean;
}

const BUILTIN_PACKAGES = new Set(['react', 'react-dom']);

export function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 's9-app'
  );
}

/**
 * Turns generated source files into a complete, standalone Vite + React + Tailwind project
 * (used by the WebContainer runtime and by project exports). User-provided files win.
 */
export function createViteProject(input: ProjectFiles, options: ScaffoldOptions = {}): ProjectFiles {
  const files = normalizeFiles(input);
  const name = slugify(options.name ?? 's9-app');
  const entry = findEntry(files) ?? 'src/main.tsx';
  const dependencies: Record<string, string> = { react: '^19.2.0', 'react-dom': '^19.2.0' };
  for (const pkg of collectBarePackages(files)) if (!BUILTIN_PACKAGES.has(pkg)) dependencies[pkg] = 'latest';

  const scaffold: ProjectFiles = {
    'package.json': `${JSON.stringify(
      {
        name,
        private: true,
        version: '0.1.0',
        type: 'module',
        scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview', typecheck: 'tsc --noEmit -p .' },
        dependencies,
        devDependencies: {
          '@types/react': '^19.2.0',
          '@types/react-dom': '^19.2.0',
          '@vitejs/plugin-react': '^5.0.0',
          autoprefixer: '^10.4.20',
          postcss: '^8.4.49',
          tailwindcss: '^3.4.17',
          typescript: '~5.9.3',
          vite: '^7.0.0',
        },
      },
      null,
      2,
    )}\n`,
    'index.html': [
      '<!doctype html>',
      '<html lang="en">',
      '  <head>',
      '    <meta charset="UTF-8" />',
      '    <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
      `    <title>${options.title ?? name}</title>`,
      options.bridge ? `    <script>${PREVIEW_BRIDGE_SCRIPT}</script>` : '',
      '  </head>',
      '  <body>',
      '    <div id="root"></div>',
      `    <script type="module" src="/${entry}"></script>`,
      options.badge ? `    ${badgeHtml(options.badgeHref)}` : '',
      '  </body>',
      '</html>',
      '',
    ]
      .filter((line) => line !== '')
      .join('\n'),
    'vite.config.ts': `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
});
`,
    'tsconfig.json': `${JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2020',
          lib: ['ES2020', 'DOM', 'DOM.Iterable'],
          module: 'ESNext',
          moduleResolution: 'Bundler',
          jsx: 'react-jsx',
          strict: true,
          skipLibCheck: true,
          noEmit: true,
          isolatedModules: true,
          resolveJsonModule: true,
          allowImportingTsExtensions: true,
          types: ['vite/client'],
        },
        include: ['src'],
      },
      null,
      2,
    )}\n`,
    'postcss.config.js': `export default {\n  plugins: {\n    tailwindcss: {},\n    autoprefixer: {},\n  },\n};\n`,
    'tailwind.config.js': `/** @type {import('tailwindcss').Config} */\nexport default {\n  content: ['./index.html', './src/**/*.{ts,tsx,js,jsx}'],\n  theme: { extend: {} },\n  plugins: [],\n};\n`,
    '.gitignore': 'node_modules\ndist\n',
  };
  return { ...scaffold, ...files };
}
