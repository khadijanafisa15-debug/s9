import type { ProjectFiles } from '@s9/wasm-sandbox/browser';
import { useMemo, useState } from 'react';
import { diffFile, diffProjects, type ChangeKind } from '../lib/diff';

interface Props {
  files: ProjectFiles;
  baseline: ProjectFiles;
  selected: string | undefined;
  onSelect: (path: string) => void;
  onEdit: (path: string, contents: string) => void;
  onRebuild: () => void;
  busy: boolean;
}

const KIND_MARK: Record<ChangeKind, string> = { added: 'A', modified: 'M', deleted: 'D' };

export function CodeInspector({ files, baseline, selected, onSelect, onEdit, onRebuild, busy }: Props) {
  const [mode, setMode] = useState<'code' | 'diff'>('code');
  const [editing, setEditing] = useState(false);
  const changes = useMemo(() => diffProjects(baseline, files), [baseline, files]);
  const changeByPath = useMemo(() => new Map(changes.map((c) => [c.path, c])), [changes]);
  const paths = useMemo(() => [...new Set([...Object.keys(files), ...changes.filter((c) => c.kind === 'deleted').map((c) => c.path)])].sort(), [files, changes]);
  const current = selected && paths.includes(selected) ? selected : (paths.find((p) => p === 'src/App.tsx') ?? paths[0]);
  const contents = current ? (files[current] ?? '') : '';
  const lines = useMemo(() => (mode === 'diff' && current ? diffFile(baseline[current], files[current]) : []), [mode, current, baseline, files]);

  return (
    <section className="inspector" aria-label="Code inspector">
      <div className="pane-toolbar">
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={mode === 'code'} className={mode === 'code' ? 'tab active' : 'tab'} onClick={() => setMode('code')}>
            Code
          </button>
          <button role="tab" aria-selected={mode === 'diff'} className={mode === 'diff' ? 'tab active' : 'tab'} onClick={() => setMode('diff')}>
            Diff {changes.length > 0 && <span className="count">{changes.length}</span>}
          </button>
        </div>
        {mode === 'code' && current && (
          <div className="toolbar-actions">
            {editing && (
              <button className="btn btn-sm btn-ghost" onClick={onRebuild} disabled={busy}>
                Rebuild
              </button>
            )}
            <button className="btn btn-sm btn-ghost" onClick={() => setEditing((e) => !e)}>
              {editing ? 'Done' : 'Edit'}
            </button>
          </div>
        )}
      </div>
      <div className="inspector-body">
        <nav className="file-tree" aria-label="Files">
          {paths.map((p) => {
            const change = changeByPath.get(p);
            return (
              <button key={p} className={`file${p === current ? ' active' : ''}${change ? ` file-${change.kind}` : ''}`} onClick={() => onSelect(p)} title={p}>
                <span className="file-name">{p}</span>
                {change && (
                  <span className="file-stat">
                    {change.additions > 0 && <span className="add">+{change.additions}</span>}
                    {change.deletions > 0 && <span className="del">−{change.deletions}</span>}
                    <span className="mark">{KIND_MARK[change.kind]}</span>
                  </span>
                )}
              </button>
            );
          })}
        </nav>
        <div className="code-view">
          {!current ? null : mode === 'diff' ? (
            changeByPath.has(current) ? (
              <table className="diff" aria-label={`Diff of ${current}`}>
                <tbody>
                  {lines.map((l, i) =>
                    l.type === 'gap' ? (
                      <tr key={i} className="diff-gap">
                        <td colSpan={3}>⋯ {l.hidden} unchanged lines</td>
                      </tr>
                    ) : (
                      <tr key={i} className={`diff-${l.type}`}>
                        <td className="ln">{l.oldNo ?? ''}</td>
                        <td className="ln">{l.newNo ?? ''}</td>
                        <td className="code">
                          <span className="sign">{l.type === 'add' ? '+' : l.type === 'del' ? '-' : ' '}</span>
                          {l.text}
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            ) : (
              <p className="empty">No changes in {current} since the last generation.</p>
            )
          ) : editing ? (
            <textarea className="code-editor" value={contents} onChange={(e) => onEdit(current, e.target.value)} spellCheck={false} aria-label={`Edit ${current}`} />
          ) : (
            <pre className="code" aria-label={`Source of ${current}`}>
              {contents.split('\n').map((line, i) => (
                <div key={i} className="code-line">
                  <span className="ln">{i + 1}</span>
                  <span>{line || ' '}</span>
                </div>
              ))}
            </pre>
          )}
        </div>
      </div>
    </section>
  );
}
