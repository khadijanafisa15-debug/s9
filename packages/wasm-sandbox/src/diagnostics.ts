import type { Diagnostic } from './types';

export function formatDiagnostic(d: Diagnostic): string {
  const location = d.file ? `${d.file}${d.line ? `:${d.line}${d.column ? `:${d.column}` : ''}` : ''} ` : '';
  const code = d.code ? ` ${d.code}` : '';
  return `[${d.source}${code}] ${location}${d.message}`.trim();
}

export function formatDiagnostics(diagnostics: Diagnostic[], limit = 25): string {
  const lines = diagnostics.slice(0, limit).map(formatDiagnostic);
  if (diagnostics.length > limit) lines.push(`…and ${diagnostics.length - limit} more`);
  return lines.join('\n');
}

const TSC_LINE = /^(.+?)\((\d+),(\d+)\):\s+error\s+(TS\d+):\s+(.*)$/;

/** Parse `tsc --pretty false` output into diagnostics. */
export function parseTscOutput(output: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  for (const raw of stripAnsi(output).split(/\r?\n/)) {
    const m = TSC_LINE.exec(raw.trim());
    if (m) {
      diagnostics.push({ source: 'typescript', file: m[1], line: Number(m[2]), column: Number(m[3]), code: m[4], message: m[5]! });
    } else if (diagnostics.length && /^\s{2,}\S/.test(raw)) {
      diagnostics[diagnostics.length - 1]!.message += `\n${raw.trim()}`;
    }
  }
  return diagnostics;
}

export function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '');
}
