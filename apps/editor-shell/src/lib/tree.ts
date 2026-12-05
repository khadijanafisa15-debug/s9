export interface TreeNode {
  name: string;
  path: string;
  type: 'file' | 'dir';
  children: TreeNode[];
}

/** Build a sorted folder tree (folders first) from flat `a/b/c.ts` paths. */
export function buildTree(paths: Iterable<string>): TreeNode[] {
  const root: TreeNode = { name: '', path: '', type: 'dir', children: [] };
  for (const full of paths) {
    const parts = full.split('/').filter(Boolean);
    let node = root;
    parts.forEach((name, i) => {
      const path = parts.slice(0, i + 1).join('/');
      const type = i === parts.length - 1 ? 'file' : 'dir';
      let child = node.children.find((c) => c.name === name && c.type === type);
      if (!child) {
        child = { name, path, type, children: [] };
        node.children.push(child);
      }
      node = child;
    });
  }
  sortTree(root);
  return root.children;
}

function sortTree(node: TreeNode) {
  node.children.sort((a, b) =>
    a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1,
  );
  node.children.forEach(sortTree);
}

/** All ancestor folder paths of `path` (`a/b/c.ts` → `['a', 'a/b']`). */
export function ancestors(path: string): string[] {
  const parts = path.split('/');
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'));
}

const LANGUAGES: Record<string, string> = {
  ts: 'TypeScript', tsx: 'TypeScript JSX', js: 'JavaScript', jsx: 'JavaScript JSX',
  py: 'Python', json: 'JSON', md: 'Markdown', css: 'CSS', html: 'HTML', toml: 'TOML',
};

export function languageOf(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return LANGUAGES[ext] ?? 'Plain text';
}
