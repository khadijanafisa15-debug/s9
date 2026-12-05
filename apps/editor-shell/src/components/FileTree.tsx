import { useMemo, useState } from 'react';
import { ancestors, buildTree, type TreeNode } from '../lib/tree';

interface Props {
  paths: string[];
  openPath: string | null;
  dirty: Set<string>;
  changed: Set<string>;
  onOpen(path: string): void;
}

export function FileTree({ paths, openPath, dirty, changed, onOpen }: Props) {
  const tree = useMemo(() => buildTree(paths), [paths]);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const toggle = (path: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  // keep the open file visible even if one of its folders was collapsed
  const hidden = new Set([...collapsed].filter((p) => !openPath || !ancestors(openPath).includes(p)));

  const render = (nodes: TreeNode[], depth: number) =>
    nodes.map((node) =>
      node.type === 'dir' ? (
        <li key={node.path}>
          <button
            className="tree-row dir"
            style={{ paddingLeft: 8 + depth * 12 }}
            aria-expanded={!hidden.has(node.path)}
            onClick={() => toggle(node.path)}
          >
            <span className="caret">{hidden.has(node.path) ? '▸' : '▾'}</span>
            {node.name}
          </button>
          {!hidden.has(node.path) && <ul role="group">{render(node.children, depth + 1)}</ul>}
        </li>
      ) : (
        <li key={node.path}>
          <button
            className={`tree-row file${node.path === openPath ? ' active' : ''}`}
            style={{ paddingLeft: 20 + depth * 12 }}
            aria-current={node.path === openPath ? 'true' : undefined}
            title={node.path}
            onClick={() => onOpen(node.path)}
          >
            {node.name}
            {changed.has(node.path) && <span className="badge-ai" title="Pending AI edit">AI</span>}
            {dirty.has(node.path) && <span className="dot" aria-label="unsaved changes" />}
          </button>
        </li>
      ),
    );

  return (
    <nav className="panel tree" aria-label="File explorer">
      <h2 className="panel-title">Explorer</h2>
      {paths.length ? <ul role="tree">{render(tree, 0)}</ul> : <p className="muted">No files</p>}
    </nav>
  );
}
