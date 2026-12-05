import { describe, expect, it } from 'vitest';
import { parseResponse, sanitizePath, streamExplanation, streamProgress } from '../src/parser';
import { buildRepairPrompt, buildUserPrompt, formatDiagnosticsForLLM } from '../src/prompts';

describe('parseResponse', () => {
  it('extracts s9-file blocks, deletions and the explanation', () => {
    const text = `Built a todo app.

<s9-file path="src/App.tsx">
export default function App() {
  return <div>{'</div>'}</div>;
}
</s9-file>

<s9-file path='./src/components/Item.tsx'>
\`\`\`tsx
export const Item = () => null;
\`\`\`
</s9-file>
<s9-delete path="src/old.ts" />`;
    const parsed = parseResponse(text);
    expect(parsed.explanation).toBe('Built a todo app.');
    expect(parsed.files['src/App.tsx']).toBe("export default function App() {\n  return <div>{'</div>'}</div>;\n}\n");
    expect(parsed.files['src/components/Item.tsx']).toBe('export const Item = () => null;\n');
    expect(parsed.deleted).toEqual(['src/old.ts']);
  });

  it('falls back to fenced blocks annotated with a path', () => {
    const parsed = parseResponse('Here you go:\n```tsx src/App.tsx\nexport default 1;\n```\n```ts title="src/x.ts"\nexport const x = 1;\n```\n```bash\nnpm i\n```');
    expect(Object.keys(parsed.files)).toEqual(['src/App.tsx', 'src/x.ts']);
    expect(parsed.files['src/x.ts']).toBe('export const x = 1;\n');
  });

  it('ignores unsafe paths', () => {
    expect(sanitizePath('../etc/passwd')).toBeUndefined();
    expect(sanitizePath('node_modules/react/index.js')).toBeUndefined();
    expect(sanitizePath('/src//a.ts')).toBe('src/a.ts');
    expect(parseResponse('<s9-file path="../x.ts">x</s9-file>').files).toEqual({});
  });

  it('returns no files for conversational answers', () => {
    expect(parseResponse('Sure — what colour scheme do you want?')).toEqual({ files: {}, deleted: [], explanation: 'Sure — what colour scheme do you want?' });
  });

  it('reports streaming progress', () => {
    const partial = 'Working on it.\n<s9-file path="src/a.ts">\nx\n</s9-file>\n<s9-file path="src/b.ts">\nconst';
    expect(streamProgress(partial)).toEqual({ writing: 'src/b.ts', completed: ['src/a.ts'] });
    expect(streamExplanation(partial)).toBe('Working on it.');
  });
});

describe('prompts', () => {
  it('embeds the project and the request', () => {
    const prompt = buildUserPrompt(' add dark mode ', { 'src/App.tsx': 'x\n' });
    expect(prompt).toContain('<s9-file path="src/App.tsx">\nx\n</s9-file>');
    expect(prompt.endsWith('User request:\nadd dark mode')).toBe(true);
  });

  it('formats diagnostics into a repair prompt', () => {
    const diagnostics = Array.from({ length: 22 }, (_, i) => ({ source: 'typescript' as const, file: 'src/a.ts', line: i + 1, code: 'TS2322', message: 'bad' }));
    expect(formatDiagnosticsForLLM(diagnostics)).toContain('- …and 2 more');
    const repair = buildRepairPrompt(diagnostics.slice(0, 1), 1, 3);
    expect(repair).toContain('attempt 1 of 3');
    expect(repair).toContain('- [typescript TS2322] src/a.ts:1 bad');
  });
});
