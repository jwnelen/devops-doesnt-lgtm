export type TreeNode<T> = { name: string; path: string; children: TreeNode<T>[]; file?: T };

/** Folder tree from file paths: folders first, alphabetical, and single-child folder chains merged ("src/app"), like GitHub. */
export function buildTree<T>(items: T[], pathOf: (t: T) => string): TreeNode<T>[] {
  const root: TreeNode<T> = { name: '', path: '', children: [] };
  for (const item of items) {
    const parts = pathOf(item).split('/').filter(Boolean);
    let node = root;
    parts.forEach((name, i) => {
      const path = node.path + '/' + name;
      if (i === parts.length - 1) return void node.children.push({ name, path, children: [], file: item });
      let dir = node.children.find((c) => !c.file && c.name === name);
      if (!dir) node.children.push((dir = { name, path, children: [] }));
      node = dir;
    });
  }
  return root.children.map(compress).sort(byKindThenName);
}

function compress<T>(n: TreeNode<T>): TreeNode<T> {
  if (n.file) return n;
  while (n.children.length === 1 && !n.children[0].file) {
    const only = n.children[0];
    n = { name: `${n.name}/${only.name}`, path: only.path, children: only.children };
  }
  return { ...n, children: n.children.map(compress).sort(byKindThenName) };
}

const byKindThenName = <T>(a: TreeNode<T>, b: TreeNode<T>) =>
  Number(!!a.file) - Number(!!b.file) || a.name.localeCompare(b.name);

/** Files in the order the tree shows them, for next/previous navigation. */
export const flatten = <T>(nodes: TreeNode<T>[]): T[] =>
  nodes.flatMap((n) => (n.file ? [n.file] : flatten(n.children)));

/** Folders that contain `path`, innermost first. */
export const foldersContaining = <T>(nodes: TreeNode<T>[], path: string): TreeNode<T>[] => {
  const dir = nodes.find((n) => !n.file && path.startsWith(n.path + '/'));
  return dir ? [...foldersContaining(dir.children, path), dir] : [];
};

/** A folder and every folder below it. */
export const folderPaths = <T>(n: TreeNode<T>): string[] => (n.file ? [] : [n.path, ...n.children.flatMap(folderPaths)]);
