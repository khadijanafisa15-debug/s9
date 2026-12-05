import { describe, expect, it } from 'vitest';
import { diffEdit } from '../src/lib/diff';
import { formatLocation, parseReport, ReportError, summarize } from '../src/lib/report';
import { ancestors, buildTree, languageOf } from '../src/lib/tree';
import type { AiProposal } from '../src/lib/types';
import { conflicts, initWorkspace, isDirty, workspaceReducer } from '../src/lib/workspace';
import { sampleReport } from '../src/sample';

describe('buildTree', () => {
  it('nests folders, sorts folders first then names', () => {
    const tree = buildTree(['src/b.ts', 'README.md', 'src/lib/a.ts', 'src/a.ts', 'docs/x.md']);
    expect(tree.map((n) => `${n.type}:${n.name}`)).toEqual(['dir:docs', 'dir:src', 'file:README.md']);
    const src = tree[1];
    expect(src.children.map((n) => n.path)).toEqual(['src/lib', 'src/a.ts', 'src/b.ts']);
    expect(src.children[0].children[0].path).toBe('src/lib/a.ts');
  });

  it('handles empty input and ancestors', () => {
    expect(buildTree([])).toEqual([]);
    expect(ancestors('a/b/c.ts')).toEqual(['a', 'a/b']);
    expect(ancestors('top.ts')).toEqual([]);
  });

  it('detects languages', () => {
    expect(languageOf('x/app.tsx')).toBe('TypeScript JSX');
    expect(languageOf('main.py')).toBe('Python');
    expect(languageOf('LICENSE')).toBe('Plain text');
  });
});

describe('diffEdit', () => {
  it('computes hunks with old/new line numbers', () => {
    const d = diffEdit({ path: 'a.ts', before: 'one\ntwo\nthree\n', after: 'one\n2\nthree\nfour\n' });
    expect(d.change).toBe('modified');
    expect([d.additions, d.deletions]).toEqual([2, 1]);
    expect(d.hunks).toHaveLength(1);
    expect(d.hunks[0].header).toBe('@@ -1,3 +1,4 @@');
    expect(d.hunks[0].lines).toEqual([
      { kind: 'ctx', text: 'one', oldLine: 1, newLine: 1 },
      { kind: 'del', text: 'two', oldLine: 2 },
      { kind: 'add', text: '2', newLine: 2 },
      { kind: 'ctx', text: 'three', oldLine: 3, newLine: 3 },
      { kind: 'add', text: 'four', newLine: 4 },
    ]);
  });

  it('classifies added and deleted files', () => {
    expect(diffEdit({ path: 'n.ts', before: null, after: 'x\n' })).toMatchObject({ change: 'added', additions: 1 });
    expect(diffEdit({ path: 'o.ts', before: 'x\ny\n', after: null })).toMatchObject({ change: 'deleted', deletions: 2 });
  });

  it('ignores "no newline" markers', () => {
    const d = diffEdit({ path: 'a', before: 'a', after: 'b' });
    expect(d.hunks[0].lines.map((l) => l.kind)).toEqual(['del', 'add']);
  });
});

describe('workspaceReducer', () => {
  const proposal: AiProposal = {
    id: 'p1',
    title: 'Refactor',
    status: 'pending',
    edits: [
      { path: 'a.ts', before: 'a\n', after: 'A\n' },
      { path: 'new.ts', before: null, after: 'new\n' },
      { path: 'old.ts', before: 'old\n', after: null },
    ],
  };
  const base = () =>
    initWorkspace({ 'old.ts': 'old\n', 'a.ts': 'a\n' }, { proposals: [proposal] });

  it('opens the first file and tracks dirty state', () => {
    let s = base();
    expect(s.openPath).toBe('a.ts');
    s = workspaceReducer(s, { type: 'edit', path: 'a.ts', content: 'changed' });
    expect(isDirty(s, 'a.ts')).toBe(true);
    s = workspaceReducer(s, { type: 'save', path: 'a.ts' });
    expect(isDirty(s, 'a.ts')).toBe(false);
    expect(workspaceReducer(s, { type: 'open', path: 'missing' })).toBe(s);
  });

  it('applies proposals (modify, add, delete)', () => {
    let s = workspaceReducer(base(), { type: 'open', path: 'old.ts' });
    s = workspaceReducer(s, { type: 'apply', id: 'p1' });
    expect(s.files).toEqual({ 'a.ts': 'A\n', 'new.ts': 'new\n' });
    expect(s.proposals[0].status).toBe('applied');
    expect(s.openPath).toBe('a.ts'); // open file was deleted
    expect(isDirty(s, 'a.ts')).toBe(false);
    expect(workspaceReducer(s, { type: 'apply', id: 'p1' })).toBe(s); // idempotent
  });

  it('refuses to apply over conflicting edits', () => {
    let s = workspaceReducer(base(), { type: 'edit', path: 'a.ts', content: 'local\n' });
    expect(conflicts(s.files, proposal)).toEqual(['a.ts']);
    s = workspaceReducer(s, { type: 'apply', id: 'p1' });
    expect(s.proposals[0].status).toBe('conflict');
    expect(s.files['a.ts']).toBe('local\n');
  });

  it('rejects, replaces proposals and stores reports', () => {
    let s = workspaceReducer(base(), { type: 'reject', id: 'p1' });
    expect(s.proposals[0].status).toBe('rejected');
    s = workspaceReducer(s, { type: 'propose', proposal: { ...proposal, title: 'v2' } });
    expect(s.proposals).toHaveLength(1);
    expect(s.proposals[0]).toMatchObject({ title: 'v2', status: 'pending' });
    s = workspaceReducer(s, { type: 'report', report: sampleReport });
    expect(s.report).toBe(sampleReport);
    expect(workspaceReducer(s, { type: 'save' }).saved).toEqual(s.files);
  });
});

describe('parseReport', () => {
  it('accepts s9-verify output', () => {
    const r = parseReport(JSON.stringify(sampleReport));
    expect(r).toEqual(sampleReport);
    expect(summarize(r)).toBe('2 passed · 2 failed');
  });

  it('fills defaults for minimal reports', () => {
    const r = parseReport({ results: [{ check: 'ruff', status: 'passed' }, { check: 'pytest', status: 'timeout' }] });
    expect(r.ok).toBe(false);
    expect(r.status).toBe('failed');
    expect(r.results[0]).toMatchObject({ ok: true, failures: [], command: [], duration_s: 0 });
    expect(summarize(parseReport({ results: [] }))).toBe('no checks ran');
  });

  it('rejects malformed input', () => {
    expect(() => parseReport('{')).toThrow(ReportError);
    expect(() => parseReport({})).toThrow(/results/);
    expect(() => parseReport({ results: [{ check: 'x', status: 'weird' }] })).toThrow(/Result #1/);
  });

  it('formats locations', () => {
    expect(formatLocation({ file: 'a.py', line: 3, column: 2 })).toBe('a.py:3:2');
    expect(formatLocation({ file: 'a.py', line: 3 })).toBe('a.py:3');
    expect(formatLocation({ file: null })).toBe('');
  });
});
