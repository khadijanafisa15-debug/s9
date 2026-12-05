import { beforeAll, describe, expect, it } from 'vitest';
import { loadNodeLibFiles } from '../src/node';
import { STARTER_FILES } from '../src/template';
import { TypeChecker } from '../src/typecheck';

let checker: TypeChecker;
beforeAll(() => {
  checker = new TypeChecker(loadNodeLibFiles());
});

describe('TypeChecker', () => {
  it('accepts the starter project (React types + DOM libs resolve)', () => {
    expect(checker.check(STARTER_FILES)).toEqual([]);
  });

  it('reports type errors with file, line and code', () => {
    const diagnostics = checker.check({
      ...STARTER_FILES,
      'src/App.tsx': `export default function App() {\n  const n: number = 'nope';\n  return <div>{n}</div>;\n}\n`,
    });
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({ source: 'typescript', file: 'src/App.tsx', line: 2, code: 'TS2322' });
  });

  it('catches invalid JSX props against React types', () => {
    const diagnostics = checker.check({
      ...STARTER_FILES,
      'src/App.tsx': `export default function App() {\n  return <button onClick={42}>x</button>;\n}\n`,
    });
    expect(diagnostics.some((d) => d.file === 'src/App.tsx' && d.line === 2)).toBe(true);
  });

  it('reports missing local modules', () => {
    const diagnostics = checker.check({ ...STARTER_FILES, 'src/App.tsx': `import Foo from './Foo';\nexport default function App() { return <Foo />; }\n` });
    expect(diagnostics.map((d) => d.code)).toContain('TS2307');
  });

  it('treats untyped npm packages as any instead of failing', () => {
    const diagnostics = checker.check({
      ...STARTER_FILES,
      'src/App.tsx': `import { Camera } from 'lucide-react';\nimport confetti from 'canvas-confetti/dist/x';\nexport default function App() { confetti(); return <Camera size={20} />; }\n`,
    });
    expect(diagnostics).toEqual([]);
  });

  it('reuses parsed files across incremental checks', () => {
    const files = { ...STARTER_FILES };
    expect(checker.check(files)).toEqual([]);
    expect(checker.check({ ...files, 'src/util.ts': 'export const x: string = 1;' })).toHaveLength(1);
    expect(checker.check(files)).toEqual([]);
  });

  it('builds shims only for packages without bundled types', () => {
    const shims = checker.buildShims({ 'src/a.tsx': `import React from 'react';\nimport { motion } from 'framer-motion';` });
    expect(shims).toContain(`declare module 'framer-motion';`);
    expect(shims).not.toContain(`declare module 'react';`);
  });
});
