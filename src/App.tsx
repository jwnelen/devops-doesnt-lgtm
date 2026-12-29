import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { getMe, listFavoriteRepoIds, listPrThreads, listProjectPullRequests, listRepos, type Repo } from './ado.ts';
import { inboxEvents, useInbox, type InboxEvent } from './inbox.ts';
import { Inbox } from './Inbox.tsx';
import { PrList } from './PrList.tsx';
import { PrView } from './PrView.tsx';
import { saved } from './state.ts';
import { ErrorBox, Icon, Spinner, useAsync, type Async } from './ui.tsx';

export type Theme = 'light' | 'dark';
type AppCtx = { me?: { id: string; name: string }; meError?: string; repos: Repo[]; favorites: Repo[]; theme: Theme; inbox?: Async<InboxEvent[] | undefined> };
const Ctx = createContext<AppCtx>({ repos: [], favorites: [], theme: 'light' });
export const useApp = () => useContext(Ctx);

/** Routes: #/ (PR list), #/inbox and #/pr/<repoId>/<prId>[/files]. Hash routing keeps the preview server config-free. */
export const navigate = (hash: string) => { location.hash = hash; };
function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return hash;
}

export function App() {
  const hash = useHash();
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('theme') as Theme) ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  const repos = useAsync(listRepos, []);
  const me = useAsync(getMe, []);
  const favoriteIds = useAsync(listFavoriteRepoIds, []);
  // Fetched once here so the nav can count unread events.
  const inbox = useAsync(async () => {
    if (!me.data) return undefined;
    const prs = await listProjectPullRequests(me.data.id);
    const threads = await Promise.all(prs.map((p) => listPrThreads(p.repository.id, p.pullRequestId)));
    return prs.flatMap((p, i) => inboxEvents(p, threads[i], me.data!.id)).sort((a, b) => b.when.localeCompare(a.when));
  }, [me.data?.id]);
  // Coming back to the browser tab fetches the inbox again, at most once a minute unless the last try failed.
  useEffect(() => {
    let last = Date.now();
    const on = () => {
      if (!inbox.error && Date.now() - last < 60_000) return;
      last = Date.now();
      inbox.reload();
    };
    addEventListener('focus', on);
    return () => removeEventListener('focus', on);
  }, [inbox.reload, inbox.error]);
  const marks = useInbox();
  const unread = inbox.data?.filter((e) => !marks[e.id]).length ?? 0;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    localStorage.setItem('theme', theme);
  }, [theme]);

  const [, route, repoId, prId, tab] = hash.split('?')[0].split('/');
  return (
    <Ctx.Provider value={{ repos: repos.data ?? [], favorites: (repos.data ?? []).filter((r) => favoriteIds.data?.includes(r.id)), theme, inbox, me: me.data && { id: me.data.id, name: me.data.providerDisplayName }, meError: me.error }}>
      <div className="app">
        <header className="topbar">
          <a className="brand" href="#/"><span className="brand-mark"><Icon name="gitPr" size={15} /></span>DevOps PR Reviewer</a>
          <nav className="topbar-nav" aria-label="Main">
            <a className="topbar-link" href="#/" aria-current={route !== 'inbox' ? 'page' : undefined}>Pull requests</a>
            <a className="topbar-link" href="#/inbox" aria-current={route === 'inbox' ? 'page' : undefined}>Inbox{unread > 0 && <span className="topbar-badge" aria-label={`${unread} unread`}>{unread}</span>}</a>
          </nav>
          <span className="topbar-spacer" />
          {me.data && <span className="topbar-user">{me.data.providerDisplayName}</span>}
          <button className="icon-button" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}>
            <Icon name={theme === 'light' ? 'dark' : 'light'} />
          </button>
        </header>
        <SaveError />
        {repos.error ? <main className="page"><ErrorBox error={repos.error} /></main>
          : repos.loading && !repos.data ? <main className="page"><Spinner /></main>
          : route === 'pr' && repoId && prId ? <PrView key={`${repoId}/${prId}`} repoId={repoId} prId={Number(prId)} tab={tab === 'files' || tab === 'commits' ? tab : 'overview'} />
          : route === 'inbox' ? <Inbox />
          : <PrList />}
      </div>
    </Ctx.Provider>
  );
}

/** Shown when drafts could not be written to .state.json (server stopped); they are still in this tab. */
function SaveError() {
  const error = useSyncExternalStore(saved.subscribe, saved.error);
  return error ? <div className="save-error" role="alert">{error}</div> : null;
}
