import type { AiProposal, Files, VerificationReport } from './lib/types';

const mathBefore = `export function add(a: number, b: number): number {
  return a + b;
}
`;

const mathAfter = `export function add(a: number, b: number): number {
  return a + b;
}

export function clamp(value: number, min: number, max: number): number {
  if (min > max) throw new RangeError('min must be <= max');
  return Math.min(Math.max(value, min), max);
}
`;

export const sampleFiles: Files = {
  'README.md': '# demo-app\n\nA tiny project used to preview the S9 editor shell.\n',
  'package.json': '{\n  "name": "demo-app",\n  "type": "module",\n  "scripts": { "test": "vitest run" }\n}\n',
  'src/math.ts': mathBefore,
  'src/index.ts': "import { add } from './math';\n\nconsole.log(add(2, 3));\n",
  'server/app.py': 'def health() -> dict:\n    return {"ok": True}\n',
  'server/tests/test_app.py': 'from app import health\n\n\ndef test_health():\n    assert health() == {"ok": True}\n',
};

export const sampleProposals: AiProposal[] = [
  {
    id: 'clamp',
    title: 'Add clamp() helper with tests',
    summary: 'Adds a bounded clamp utility and covers the edge cases with vitest.',
    status: 'pending',
    edits: [
      { path: 'src/math.ts', before: mathBefore, after: mathAfter },
      {
        path: 'src/math.test.ts',
        before: null,
        after: `import { expect, it } from 'vitest';
import { clamp } from './math';

it('clamps into range', () => {
  expect(clamp(5, 0, 3)).toBe(3);
  expect(clamp(-1, 0, 3)).toBe(0);
});
`,
      },
    ],
  },
];

export const sampleReport: VerificationReport = {
  ok: false,
  status: 'failed',
  root: '/workspace/demo-app',
  duration_s: 3.42,
  results: [
    {
      check: 'ruff', status: 'passed', ok: true, returncode: 0, duration_s: 0.08,
      command: ['ruff', 'check', '--output-format=json', '--no-fix', 'server/app.py'],
      summary: 'no lint errors', failures: [],
    },
    {
      check: 'eslint', status: 'failed', ok: false, returncode: 1, duration_s: 1.21,
      command: ['node_modules/.bin/eslint', '--format', 'json', 'src/index.ts'],
      summary: '1 lint error(s)',
      failures: [{ message: "'unused' is assigned a value but never used.", file: 'src/index.ts', line: 3, column: 7, rule: '@typescript-eslint/no-unused-vars' }],
    },
    {
      check: 'pytest', status: 'failed', ok: false, returncode: 1, duration_s: 0.61,
      command: ['python', '-m', 'pytest', '-q', '--tb=long'],
      summary: '0 passed, 1 failed, 0 errors',
      failures: [{
        message: "assert {'ok': False} == {'ok': True}",
        file: 'server/tests/test_app.py', line: 5, test: 'server.tests.test_app::test_health', rule: 'failure',
        stacktrace: `def test_health():
>       assert health() == {"ok": True}
E       AssertionError: assert {'ok': False} == {'ok': True}
E         Differing items:
E         {'ok': False} != {'ok': True}

server/tests/test_app.py:5: AssertionError`,
      }],
    },
    {
      check: 'vitest', status: 'passed', ok: true, returncode: 0, duration_s: 1.52,
      command: ['node_modules/.bin/vitest', 'run', '--reporter=json'],
      summary: '4 passed, 0 failed', failures: [],
    },
  ],
};
