import { structuredPatch } from 'diff';
import type { FileEdit } from './types';

export type DiffLineKind = 'add' | 'del' | 'ctx';

export interface DiffLine {
  kind: DiffLineKind;
  text: string;
  oldLine?: number;
  newLine?: number;
}

export interface DiffHunk {
  header: string;
  lines: DiffLine[];
}

export interface FileDiff {
  path: string;
  change: 'added' | 'deleted' | 'modified';
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
}

export function diffEdit(edit: FileEdit, context = 3): FileDiff {
  const before = edit.before ?? '';
  const after = edit.after ?? '';
  const patch = structuredPatch(edit.path, edit.path, before, after, '', '', { context });
  let additions = 0;
  let deletions = 0;
  const hunks = patch.hunks.map((h) => {
    let oldLine = h.oldStart;
    let newLine = h.newStart;
    const lines: DiffLine[] = [];
    for (const raw of h.lines) {
      const sign = raw[0];
      const text = raw.slice(1);
      if (sign === '\\') continue; // "\ No newline at end of file"
      if (sign === '+') {
        additions++;
        lines.push({ kind: 'add', text, newLine: newLine++ });
      } else if (sign === '-') {
        deletions++;
        lines.push({ kind: 'del', text, oldLine: oldLine++ });
      } else {
        lines.push({ kind: 'ctx', text, oldLine: oldLine++, newLine: newLine++ });
      }
    }
    return { header: `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`, lines };
  });
  const change = edit.before === null ? 'added' : edit.after === null ? 'deleted' : 'modified';
  return { path: edit.path, change, additions, deletions, hunks };
}
