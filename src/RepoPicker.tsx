import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useApp } from './App.tsx';
import { Icon } from './ui.tsx';

export const ALL = '*'; // picker value for every repository in the project

/** Page title with the repository select, and the favorites as chips below. Clicking the active chip goes back to all. */
export function RepoPicker({ title, repoId, pick, unread }: { title: string; repoId: string; pick: (id: string) => void; unread?: (repoId: string) => number }) {
  const { favorites } = useApp();
  return (
    <>
      <div className="page-head">
        <h1>{title}</h1>
        <RepoSelect repoId={repoId} pick={pick} />
      </div>
      {favorites.length > 0 && (
        <div className="favorites" role="group" aria-label="Favorite repositories">
          {favorites.map((r) => {
            const count = unread?.(r.id) ?? 0;
            return (
              <button key={r.id} className="chip" aria-pressed={r.id === repoId} onClick={() => pick(r.id === repoId ? ALL : r.id)}>
                <Icon name="star" size={13} />{r.name}{count > 0 && <span className="topbar-badge" aria-label={`${count} unread`}>{count}</span>}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

/** Searchable dropdown. Focus stays in the search box; arrow keys move the active option and Enter picks it. */
function RepoSelect({ repoId, pick }: { repoId: string; pick: (id: string) => void }) {
  const { repos, favorites } = useApp();
  const pop = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState<string>();

  const groups = [
    { label: '', items: [{ id: ALL, name: 'All repositories' }] },
    { label: 'Favorites', items: favorites },
    { label: 'Repositories', items: repos.filter((r) => !favorites.includes(r)) },
  ].map((g) => ({ ...g, items: g.items.filter((r) => r.name.toLowerCase().includes(query.trim().toLowerCase())) })).filter((g) => g.items.length);
  const options = groups.flatMap((g) => g.items);
  const active = options.find((o) => o.id === activeId) ?? options[0];
  const current = repoId === ALL ? 'All repositories' : repos.find((r) => r.id === repoId)?.name;

  // The list sits in the top layer; place it under the button and start from the current choice.
  const place = (e: { newState: string }) => {
    if (e.newState !== 'open') return;
    setQuery('');
    setActiveId(repoId);
    const r = trigger.current!.getBoundingClientRect();
    Object.assign(pop.current!.style, { top: `${r.bottom + 4}px`, left: `${r.left}px`, width: `${r.width}px` });
  };
  // Braces matter: newer Chrome returns a promise here, which React would take for an effect cleanup.
  const scrollToActive = () => { pop.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' }); };
  const choose = (id: string) => { pop.current?.hidePopover(); pick(id); };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && active) {
      e.preventDefault();
      setActiveId(options[(options.indexOf(active) + step + options.length) % options.length].id);
    } else if (e.key === 'Enter' && active) {
      e.preventDefault();
      choose(active.id);
    }
  };
  useEffect(scrollToActive, [active?.id]);

  return (
    <div className="repo-select">
      <button ref={trigger} className="range-trigger" popoverTarget="repo-select" aria-haspopup="dialog" aria-label={`Repository: ${current ?? 'none chosen'}`}>
        <span className="range-trigger-text">{current ?? 'Choose a repository'}</span>
        <Icon name="chevronDown" />
      </button>
      <div ref={pop} id="repo-select" className="range-pop" popover="auto" role="dialog" aria-label="Choose a repository" onBeforeToggle={place}
        onToggle={(e) => { if (e.newState === 'open') { input.current?.focus(); scrollToActive(); } }}>
        <label className="search repo-search">
          <Icon name="search" />
          <input ref={input} placeholder="Find a repository…" autoComplete="off" spellCheck={false} value={query} onKeyDown={onKeyDown}
            onChange={(e) => { setQuery(e.target.value); setActiveId(undefined); }}
            role="combobox" aria-expanded aria-controls="repo-options" aria-activedescendant={active && `repo-${active.id}`} aria-label="Find a repository" />
        </label>
        <div id="repo-options" className="repo-options" role="listbox" aria-label="Repositories">
          {groups.map((g) => (
            <div key={g.label} role="group" aria-label={g.label || undefined}>
              {g.label && <div className="repo-group" aria-hidden>{g.label}</div>}
              {g.items.map((r) => (
                <div key={r.id} id={`repo-${r.id}`} className="repo-option" role="option" aria-selected={r.id === repoId} data-active={r.id === active?.id || undefined}
                  title={r.name} onMouseMove={() => setActiveId(r.id)} onClick={() => choose(r.id)}>
                  <span className="range-trigger-text">{r.name}</span>{r.id === repoId && <Icon name="checkmark" size={14} />}
                </div>
              ))}
            </div>
          ))}
          {!options.length && <p className="repo-none muted">No repository matches.</p>}
        </div>
      </div>
    </div>
  );
}
