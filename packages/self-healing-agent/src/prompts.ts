import type { Diagnostic, ProjectFiles } from './types';

export const SYSTEM_PROMPT = `You are S9, an expert React + TypeScript engineer that builds complete, production-quality web apps from a conversation.

Runtime environment (everything runs inside the user's browser, there is no server):
- React 19 + TypeScript (strict) + Tailwind CSS utility classes. JSX uses the automatic runtime (no need to import React).
- Entry point is src/main.tsx, which renders <App /> from src/App.tsx into #root and imports ./index.css. Keep that contract.
- Any npm package can be imported by name (served from esm.sh). Prefer few dependencies; lucide-react is available for icons.
- No backend, no Node.js APIs, no environment variables. Persist data with localStorage or IndexedDB. Use fetch only for public CORS-enabled APIs.
- Code is type-checked with tsc and bundled with esbuild before it is shown, so it must compile with zero errors.

Output format (strict):
1. Start with a short explanation (1-3 sentences) of what you built or changed.
2. Then output every new or modified file in full, each wrapped exactly like:
<s9-file path="src/components/Button.tsx">
...complete file contents...
</s9-file>
3. To delete a file output: <s9-delete path="src/old.ts" />
Rules: never truncate or abbreviate files ("..." or "rest unchanged" is forbidden); only output files you change; paths are relative to the project root; split UI into small components under src/components; make it responsive, accessible and visually polished.`;

export function renderFiles(files: ProjectFiles): string {
  return Object.entries(files)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, contents]) => `<s9-file path="${path}">\n${contents.replace(/\s+$/, '')}\n</s9-file>`)
    .join('\n\n');
}

export function formatDiagnosticsForLLM(diagnostics: Diagnostic[], limit = 20): string {
  const lines = diagnostics.slice(0, limit).map((d) => {
    const loc = d.file ? `${d.file}${d.line ? `:${d.line}${d.column ? `:${d.column}` : ''}` : ''} ` : '';
    return `- [${d.source}${d.code ? ` ${d.code}` : ''}] ${loc}${d.message}`;
  });
  if (diagnostics.length > limit) lines.push(`- …and ${diagnostics.length - limit} more`);
  return lines.join('\n');
}

export function buildUserPrompt(prompt: string, files: ProjectFiles): string {
  const project = Object.keys(files).length ? `Current project files:\n\n${renderFiles(files)}\n\n` : 'The project is empty.\n\n';
  return `${project}User request:\n${prompt.trim()}`;
}

export function buildRepairPrompt(diagnostics: Diagnostic[], attempt: number, maxAttempts: number): string {
  return `Your last change failed verification in the S9 sandbox (attempt ${attempt} of ${maxAttempts}). The preview was NOT updated.
Fix every error below, then return the complete contents of each file you change using <s9-file> blocks. Do not apologise or explain at length.

${formatDiagnosticsForLLM(diagnostics)}`;
}

export function buildRuntimeRepairPrompt(diagnostics: Diagnostic[]): string {
  return `The app compiled but crashed or logged errors when it ran in the preview. Find the root cause and fix it. Return the complete contents of each file you change using <s9-file> blocks.

${formatDiagnosticsForLLM(diagnostics)}`;
}
