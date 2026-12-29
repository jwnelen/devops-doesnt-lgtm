import { useEffect, useRef, useState, type MouseEvent } from 'react';
import type { Change, LineStats } from './ado.ts';
import { flatten, folderPaths, type TreeNode } from './tree.ts';
import { fileIconUrl, folderIconUrl } from './file-icons.ts';
import { Icon } from './ui.tsx';

const CHANGE_BADGE: [RegExp, string, string][] = [
  [/add/, 'A', 'success'],
  [/delete/, 'D', 'danger'],
  [/rename/, 'R', 'brand'],
  [/./, 'M', 'warning'],
];
export const changeBadge = (type: string) => CHANGE_BADGE.find(([re]) => re.test(type))!;

/** An added or deleted file shows only the side that exists; without a type (the PR totals) both show. */
export const LineCounts = ({ s, type = '' }: { s?: LineStats; type?: string }) =>
  s ? <span className="line-counts">
    {!/delete/.test(type) && <span className="added">+{s.added}</span>}
    {!/add/.test(type) && <span className="deleted">−{s.deleted}</span>}
  </span> : null;

type Props = {
  nodes: TreeNode<Change>[];
  selected?: string;
  onSelect: (c: Change) => void;
  stats?: Map<string, LineStats>;
  viewed: (c: Change) => boolean;
  setViewed: (files: Change[], on: boolean) => void;
  comments: Map<string, number>;
  collapsed: Set<string>;
  setCollapsed: (paths: string[], collapse: boolean) => void;
};
type Menu = { node: TreeNode<Change>; x: number; y: number };

export function FileTree(props: Props) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  useEffect(() => { if (menu) menuRef.current?.showPopover(); }, [menu]);
  const openMenu = (node: TreeNode<Change>, e: MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({ node, x: r.right, y: r.bottom + 4 });
  };
  const act = (fn: () => void) => () => { fn(); menuRef.current?.hidePopover(); };

  const files = menu ? flatten(menu.node.children) : [];
  const seen = files.filter(props.viewed).length;
  return (
    <>
      <ul className="tree" role="tree"><Nodes {...props} depth={0} openMenu={openMenu} menuPath={menu?.node.path} /></ul>
      {/* One shared popover menu: the top layer escapes the tree's scroll clipping, and light dismiss handles Esc and outside clicks. */}
      <div ref={menuRef} popover="auto" role="menu" className="menu" style={{ top: menu?.y, left: menu?.x }}
        onToggle={(e) => (e.nativeEvent as ToggleEvent).newState === 'closed' && setMenu(null)}>
        {menu && <>
          <button role="menuitem" disabled={seen === files.length} onClick={act(() => { props.setViewed(files, true); props.setCollapsed([menu.node.path], true); })}>
            <Icon name="checkmark" size={14} />Mark {files.length === 1 ? 'file' : `all ${files.length} files`} as viewed
          </button>
          <button role="menuitem" disabled={seen === 0} onClick={act(() => props.setViewed(files, false))}>
            <Icon name="undo" size={14} />Mark as not viewed
          </button>
          <hr />
          <button role="menuitem" onClick={act(() => props.setCollapsed(folderPaths(menu.node), false))}><Icon name="chevronDown" size={14} />Expand all</button>
          <button role="menuitem" onClick={act(() => props.setCollapsed(folderPaths(menu.node), true))}><Icon name="chevronRight" size={14} />Collapse all</button>
          <hr />
          <button role="menuitem" onClick={act(() => navigator.clipboard.writeText(menu.node.path))}><Icon name="file" size={14} />Copy path</button>
        </>}
      </div>
    </>
  );
}

function Nodes({ nodes, depth, openMenu, menuPath, ...p }: Props & { depth: number; openMenu: (n: TreeNode<Change>, e: MouseEvent<HTMLButtonElement>) => void; menuPath?: string }) {
  return nodes.map((n) => {
    const pad = { paddingLeft: 8 + depth * 14 };
    if (!n.file) {
      const open = !p.collapsed.has(n.path);
      const files = flatten(n.children);
      const seen = files.filter(p.viewed).length;
      const done = seen === files.length;
      return (
        <li key={n.path} role="treeitem" aria-expanded={open}>
          <div className={`tree-folder-row ${menuPath === n.path ? 'menu-open' : ''}`}>
            <button className={`tree-row tree-folder ${done ? 'is-viewed' : ''}`} style={pad} onClick={() => p.setCollapsed([n.path], open)}>
              <Icon name={open ? 'chevronDown' : 'chevronRight'} size={14} />
              <img className="file-icon" src={folderIconUrl(n.name, open)} alt="" />
              <span className="tree-name">{n.name}</span>
              {done ? <span className="tree-done" title="All files viewed"><Icon name="checkmark" size={14} /></span>
                : seen > 0 && <span className="tree-progress" title={`${seen} of ${files.length} files viewed`}>{seen}/{files.length}</span>}
            </button>
            <button className="tree-menu-button" aria-label={`Actions for ${n.name}`} aria-haspopup="menu" onClick={(e) => openMenu(n, e)}>⋯</button>
          </div>
          {open && <ul role="group"><Nodes {...p} nodes={n.children} depth={depth + 1} openMenu={openMenu} menuPath={menuPath} /></ul>}
        </li>
      );
    }
    const c = n.file;
    const [, letter, tone] = changeBadge(c.changeType);
    const count = p.comments.get(c.item.path);
    return (
      <li key={n.path} role="treeitem" aria-selected={p.selected === c.item.path}>
        <button className={`tree-row tree-file ${p.viewed(c) ? 'is-viewed' : ''}`} style={pad} onClick={() => p.onSelect(c)}
          aria-current={p.selected === c.item.path || undefined} title={c.item.path}>
          <img className="file-icon" src={fileIconUrl(c.item.path)} alt="" />
          <span className="tree-name">{n.name}</span>
          {count ? <span className="count-badge"><Icon name="message" size={12} />{count}</span> : null}
          {p.viewed(c) ? <Icon name="checkmark" size={14} /> : <LineCounts s={p.stats?.get(c.item.path)} type={c.changeType} />}
          <span className={`change-badge tone-${tone}`} title={c.changeType}>{letter}</span>
        </button>
      </li>
    );
  });
}
