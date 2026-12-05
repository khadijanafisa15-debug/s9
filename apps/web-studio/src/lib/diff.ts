import { diffLines } from 'diff';
import type { ProjectFiles } from '@s9/wasm-sandbox/browser';

export type ChangeKind = 'added' | 'modified' | 'deleted';

export interface FileChange {
  path: string;
  kind: ChangeKind;
  additions: number;
  deletions: number;
}

export interface DiffLine {
  type: 'add' | 'del' | 'ctx';
  text: string;
  oldNo?: number;
  newNo?: number;
}

function lineCount(text: string): number {
  if (!text) return 0;
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
}

export function diffProjects(before: ProjectFiles, after: ProjectFiles): FileChange[] {
  const paths = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  const changes: FileChange[] = [];
  for (const path of paths) {
    const a = before[path];
    const b = after[path];
    if (a === b) continue;
    if (a === undefined) changes.push({ path, kind: 'added', additions: lineCount(b!), deletions: 0 });
    else if (b === undefined) changes.push({ path, kind: 'deleted', additions: 0, deletions: lineCount(a) });
    else {
      let additions = 0;
      let deletions = 0;
      for (const part of diffLines(a, b)) {
        if (part.added) additions += part.count ?? lineCount(part.value);
        else if (part.removed) deletions += part.count ?? lineCount(part.value);
      }
      changes.push({ path, kind: 'modified', additions, deletions });
    }
  }
  return changes;
}

/** Line-level unified diff with line numbers, collapsing unchanged runs beyond `context` lines. */
export function diffFile(before = '', after = '', context = 3): (DiffLine | { type: 'gap'; hidden: number })[] {
  const lines: DiffLine[] = [];
  let oldNo = 1;
  let newNo = 1;
  for (const part of diffLines(before, after)) {
    const texts = part.value.replace(/\n$/, '').split('\n');
    for (const text of texts) {
      if (part.added) lines.push({ type: 'add', text, newNo: newNo++ });
      else if (part.removed) lines.push({ type: 'del', text, oldNo: oldNo++ });
      else lines.push({ type: 'ctx', text, oldNo: oldNo++, newNo: newNo++ });
    }
  }
  const keep = lines.map((l, i) => l.type !== 'ctx' || lines.slice(Math.max(0, i - context), i + context + 1).some((n) => n.type !== 'ctx'));
  const out: (DiffLine | { type: 'gap'; hidden: number })[] = [];
  let hidden = 0;
  lines.forEach((line, i) => {
    if (keep[i]) {
      if (hidden) out.push({ type: 'gap', hidden });
      hidden = 0;
      out.push(line);
    } else hidden++;
  });
  if (hidden) out.push({ type: 'gap', hidden });
  return out;
}
