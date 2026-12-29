import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type PointerEvent as ReactPointerEvent, type ToggleEvent as ReactToggleEvent } from 'react';
import {
  branch, createThread, getCachedBlob, getCommitChanges, getLineStats, getPullRequest, isTextComment, lineSpan, listChanges, listIterations, listPrCommits, listPrWorkItems, listThreads, replyToThread,
  setThreadStatus, THREAD_STATUSES, vote, VOTES, type Change, type PrCommit, type PullRequest, type Thread, type ThreadStatus,
} from './ado.ts';
import { navigate, useApp } from './App.tsx';
import { anchorOf, useHighlighter } from './CodeDiff.tsx';
import { DiffPane, isBinary, isData, langOf } from './DiffPane.tsx';
import { drafts as store, isThreadDraft, publishOrder, threadBody, usePrDrafts, type Draft, type ReplyDraft, type StatusDraft, type ThreadDraft } from './drafts.ts';
import { fileIconUrl } from './file-icons.ts';
import { CommitRange, Commits } from './Commits.tsx';
import { changeBadge, FileTree, LineCounts } from './FileTree.tsx';
import { Composer, DraftComment, lineOf, NewThreadDraft, ThreadCard } from './Threads.tsx';
import { mark, resolvedId } from './inbox.ts';
import { saved } from './state.ts';
import { timeline } from './timeline.ts';
import { buildTree, flatten, foldersContaining } from './tree.ts';
import { Avatar, ErrorBox, Icon, Markdown, Spinner, timeAgo, useAsync, VOTE_STYLE } from './ui.tsx';

export function PrView({ repoId, prId, tab }: { repoId: string; prId: number; tab: 'overview' | 'commits' | 'files' }) {
  const { repos, me } = useApp();
  const repo = repos.find((r) => r.id === repoId);
  const drafts = usePrDrafts(repoId, prId);
  const [submitting, setSubmitting] = useState(false);
  const [summary, setSummary] = useState(''); // lives here so closing the dialog keeps what you typed

  const data = useAsync(async () => {
    const [pr, iterations] = await Promise.all([getPullRequest(repoId, prId), listIterations(repoId, prId)]);
    const it = iterations.at(-1)!;
    const [changes, threads] = await Promise.all([listChanges(repoId, prId, it.id), listThreads(repoId, prId, it.id)]);
    return { pr, it, changes, threads: threads.filter((t) => t.comments.some(isTextComment)) };
  }, [repoId, prId]);
  // Not part of the load above: the PR opens without waiting for its commits (only the Commits tab and the Files picker use them).
  const commits = useAsync(() => listPrCommits(repoId, prId), [repoId, prId]);
  // A failed reload keeps the PR on screen: replacing the page would throw away the submit dialog and the summary typed in it.
  const loaded = useRef(data.data);
  if (data.data) loaded.current = data.data;
  const d = loaded.current;
  const stats = useAsync(async () => (d ? getLineStats(repoId, d.it.commonRefCommit.commitId, d.it.sourceRefCommit.commitId, d.changes) : undefined), [d]);
  // Files can show one commit or a run of them instead of the whole PR (#/pr/…/files?commit=<newest sha>&from=<oldest sha>).
  const query = new URLSearchParams(location.hash.split('?')[1]);
  const commit = tab === 'files' ? query.get('commit') ?? undefined : undefined;
  const from = commit && (query.get('from') ?? commit);
  const range = commit && `${from}..${commit}`;
  const commitData = useAsync(async () => (commit ? { range, commit, ...(await getCommitChanges(repoId, commit, from)) } : undefined), [repoId, range]);
  const cd = commitData.data?.range === range ? commitData.data : undefined; // never a previous selection's files while the next loads
  const commitStats = useAsync(async () => (cd?.parent ? getLineStats(repoId, cd.parent, cd.commit, cd.changes) : undefined), [cd]);

  if (!d && data.error) return <main className="page"><ErrorBox error={data.error} /></main>;
  if (!d) return <main className="page"><Spinner label="Loading pull request…" /></main>;

  const { pr } = d;
  const totals = [...(stats.data?.values() ?? [])].reduce((a, s) => ({ added: a.added + s.added, deleted: a.deleted + s.deleted }), { added: 0, deleted: 0 });
  const base = `#/pr/${repoId}/${prId}`;

  return (
    <div className="pr-view">
      <header className="pr-header">
        <div className="pr-header-main">
          <a className="back-link" href="#/"><Icon name="arrowLeft" size={14} />{repo?.name ?? 'Pull requests'}</a>
          <h1>{pr.title} <span className="muted">!{pr.pullRequestId}</span></h1>
          <div className="pr-meta">
            {pr.isDraft ? <span className="pill">Draft</span> : <span className="pill pill-brand">Active</span>}
            <span><strong>{pr.createdBy.displayName}</strong> wants to merge <code>{branch(pr.sourceRefName)}</code> into <code>{branch(pr.targetRefName)}</code> · {timeAgo(pr.creationDate)}</span>
          </div>
        </div>
        <div className="pr-header-actions">
          {repo && <a className="button button-ghost" href={`${repo.webUrl}/pullrequest/${prId}`} target="_blank" rel="noreferrer"><Icon name="external" size={14} />Azure DevOps</a>}
          <button className="button button-primary" onClick={() => setSubmitting(true)}>
            Submit review{drafts.length > 0 && <span className="button-count">{drafts.length}</span>}
          </button>
        </div>
      </header>

      <nav className="tabs" aria-label="Pull request sections">
        <a href={base} aria-current={tab === 'overview' ? 'page' : undefined}>Overview <span className="tab-count">{d.threads.length}</span></a>
        <a href={`${base}/commits`} aria-current={tab === 'commits' ? 'page' : undefined}>
          Commits {commits.data && <span className="tab-count">{commits.data.length}</span>}
        </a>
        <a href={`${base}/files`} aria-current={tab === 'files' ? 'page' : undefined}>
          Files <span className="tab-count">{d.changes.length}</span>
          {stats.data && <LineCounts s={totals} />}
        </a>
      </nav>
      {data.error && <ErrorBox error={`Could not refresh this pull request: ${data.error}`} />}

      {tab === 'overview'
        ? <Overview pr={pr} changes={d.changes} base={base} threads={d.threads} drafts={drafts} repoId={repoId} me={me?.name ?? 'You'} iteration={d.it.id} />
        : tab === 'commits' ? <Commits commits={commits} base={base} />
        : commit && commitData.error ? <main className="page"><ErrorBox error={commitData.error} /></main>
        : commit && !cd ? <main className="page"><Spinner label={from === commit ? 'Loading commit…' : 'Loading commits…'} /></main>
        : <Files key={range || 'all'} commits={commits.data ?? []} commit={commit} from={from || undefined} changes={cd?.changes ?? d.changes} threads={cd ? [] : d.threads} drafts={cd ? [] : drafts}
            stats={cd ? commitStats.data : stats.data} repoId={repoId} prId={prId} iteration={d.it.id} me={me?.name ?? 'You'} />}

      {submitting && <SubmitDialog pr={pr} drafts={drafts} threads={d.threads} iteration={d.it.id} repoId={repoId} summary={summary} setSummary={setSummary}
        onClose={() => setSubmitting(false)} onDone={data.reload} />}
    </div>
  );
}

function Overview({ pr, changes, base, threads, drafts, repoId, me, iteration }: { pr: PullRequest; changes: Change[]; base: string; threads: Thread[]; drafts: Draft[]; repoId: string; me: string; iteration: number }) {
  const reviews = useMemo(() => timeline(threads), [threads]);
  const newThreads = drafts.filter(isThreadDraft);
  const [writing, setWriting] = useState(false);
  const card = (t: Thread) => {
    const path = t.threadContext?.filePath;
    const change = changes.find((c) => c.item.path === path); // missing for a general comment, or when a later push undid the file's changes
    return <ThreadCard key={t.id} thread={t} drafts={drafts} me={me} repo={repoId} pr={pr.pullRequestId} showPath
      href={change && `${base}/files?${new URLSearchParams({ file: change.item.path })}`} code={change && <CommentedCode thread={t} change={change} repoId={repoId} />} />;
  };
  const { repos } = useApp();
  const projectUrl = repos.find((r) => r.id === repoId)?.webUrl.split('/_git/')[0];
  const workItems = useAsync(() => listPrWorkItems(repoId, pr.pullRequestId), [repoId, pr.pullRequestId]);
  const [showWorkItems, setShowWorkItems] = useState(() => localStorage.getItem('showWorkItems') !== 'false');
  const toggleWorkItems = () => { localStorage.setItem('showWorkItems', String(!showWorkItems)); setShowWorkItems(!showWorkItems); };
  const hasWorkItems = !!workItems.error || !!workItems.data?.length;
  return (
    <div className="overview">
      <div className="overview-main">
        <section className="card">
          <h2 className="card-head">
            Description
            {hasWorkItems && (
              <button className="button button-ghost button-small" onClick={toggleWorkItems} aria-expanded={showWorkItems} aria-controls="work-items">
                {showWorkItems ? 'Hide' : 'Show'} work items{workItems.data && ` (${workItems.data.length})`}
              </button>
            )}
          </h2>
          {pr.description ? <Markdown text={pr.description} /> : <p className="muted">No description.</p>}
        </section>
        <section className="card">
          <h2>Timeline</h2>
          <div className="timeline">
            {writing
              ? <Composer placeholder="Add a general comment…" onCancel={() => setWriting(false)}
                  onSave={(text) => { store.add({ repo: repoId, pr: pr.pullRequestId, iteration, text }); setWriting(false); }} />
              : <button className="reply-input" onClick={() => setWriting(true)}>Add a general comment…</button>}
            {newThreads.length > 0 && (
              <ReviewGroup defaultOpen head={<><strong>Your next review</strong><span className="pill pill-warning">{newThreads.length} draft{newThreads.length === 1 ? '' : 's'}</span></>}>
                {newThreads.map((x) => <NewThreadDraft key={x.id} draft={x} me={me} lines={x.path && `${x.path}${x.start ? `:${lineSpan(x.start, x.end)}` : ''}${x.side === 'left' ? ' (old)' : ''}`} />)}
              </ReviewGroup>
            )}
            {reviews.map((r) => {
              const n = r.threads.length;
              const open = r.threads.filter((t) => ['active', 'pending'].includes(t.status ?? 'active')).length;
              const hasDraft = r.threads.some((t) => drafts.some((x) => !isThreadDraft(x) && x.threadId === t.id));
              const replies = r.threads.reduce((sum, t) => sum + t.comments.filter(isTextComment).length - 1, 0);
              return (
                <ReviewGroup key={r.id} defaultOpen={open > 0 || hasDraft} head={<>
                  <Avatar name={r.author.displayName} />
                  <span className="review-group-title"><strong>{r.author.displayName}</strong> {n > 1 ? `reviewed · ${n} comments` : 'commented'}
                    <span className="muted">{replies > 0 && ` · ${replies} ${replies === 1 ? 'reply' : 'replies'}`} · {timeAgo(r.when)}</span></span>
                  <span className="review-group-excerpt muted">{r.first.content}</span>
                  {open > 0 ? <span className="pill pill-brand">{n > 1 ? `${open} open` : 'Open'}</span> : <span className="pill pill-success">Resolved</span>}
                </>}>{r.threads.map(card)}</ReviewGroup>
              );
            })}
            {!reviews.length && !newThreads.length && <p className="muted">No comments yet.</p>}
          </div>
        </section>
      </div>
      <aside className="overview-side">
        <section className="card">
          <h2>Reviewers</h2>
          <ul className="reviewers">
            {pr.reviewers.map((r) => (
              <li key={r.id}>
                <Avatar name={r.displayName} />
                <span className="reviewer-name">{r.displayName.replace(/^\[.*?\]\\/, '')}{r.isRequired && <span className="muted"> · required</span>}</span>
                <span className={`pill pill-${VOTE_STYLE[r.vote]?.tone}`}>{VOTE_STYLE[r.vote]?.label}</span>
              </li>
            ))}
            {!pr.reviewers.length && <li className="muted">No reviewers</li>}
          </ul>
        </section>
        {hasWorkItems && showWorkItems && (
          <section className="card work-items" id="work-items">
            <h2>Work items</h2>
            {workItems.error && <><ErrorBox error={workItems.error} /><p className="muted">Reading work items needs the token's Work Items (Read) scope.</p></>}
            {workItems.data?.map((w) => (
              <article key={w.id} className="work-item">
                <div className="work-item-meta">
                  <a href={`${projectUrl}/_workitems/edit/${w.id}`} target="_blank" rel="noreferrer">{w.fields['System.WorkItemType']} {w.id}</a>
                  <span className="pill">{w.fields['System.State']}</span>
                </div>
                <h3>{w.fields['System.Title']}</h3>
                {WORK_ITEM_FIELDS.filter(([, f]) => w.fields[f]).map(([label, f]) => (
                  <Fragment key={f}>
                    <h4>{label}</h4>
                    {/* Multi-line fields are HTML unless the item was switched to Markdown. */}
                    <Markdown text={w.fields[f]} html={w.multilineFieldsFormat?.[f] !== 'markdown'} />
                  </Fragment>
                ))}
                {!WORK_ITEM_FIELDS.some(([, f]) => w.fields[f]) && <p className="muted">No description.</p>}
              </article>
            ))}
          </section>
        )}
      </aside>
    </div>
  );
}

/** Comments sent together, collapsible as one. Collapsing only hides them, so a reply being typed is kept. */
function ReviewGroup({ head, defaultOpen, children }: { head: ReactNode; defaultOpen: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details className="review-group" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary><Icon name={open ? 'chevronDown' : 'chevronRight'} size={14} />{head}</summary>
      <div className="review-group-body">{children}</div>
    </details>
  );
}

/** The lines a comment is about, from the side of the diff it was made on. */
function CommentedCode({ thread, change, repoId }: { thread: Thread; change: Change; repoId: string }) {
  const { theme } = useApp();
  const at = anchorOf(thread);
  const start = at?.start ?? 0, end = at?.line ?? 0;
  const id = at && !isData(change.item.path) ? (at.side === 'left' ? change.item.originalObjectId : change.item.objectId) : undefined;
  const blob = useAsync(() => getCachedBlob(repoId, id), [repoId, id]);
  const lang = langOf(change.item.path);
  const hl = useHighlighter(lang);
  const lines = useMemo(() => (!blob.data || isBinary(blob.data) ? [] : blob.data.split(/\r?\n/).slice(0, end)), [blob.data, end]);
  // Highlighted from the top of the file, so a comment inside a multi-line string or comment gets the right colors. Same size limit as the diff.
  const tokens = useMemo(() => {
    const engine = hl?.getHighlighterEngine();
    if (!engine?.getLoadedLanguages().includes(lang) || lines.length > hl!.maxLineToIgnoreSyntax) return undefined;
    return engine.codeToTokensBase(lines.join('\n'), { lang: lang as never, theme: `github-${theme}` });
  }, [hl, lang, lines, theme]);
  if (!at || !id) return null;
  if (blob.error) return <ErrorBox error={blob.error} />;
  if (blob.data === undefined) return <Spinner label="Loading code…" />;
  const shown = lines.slice(start - 1);
  if (!shown.length) return null;
  return (
    <div className="thread-code" role="region" aria-label={at.side === 'left' ? 'Commented code (old version)' : 'Commented code'} tabIndex={0}>
      {shown.map((l, i) => (
        <div key={i} className="thread-code-line">
          <span className="thread-code-num" aria-hidden>{start + i}</span>
          <span>{tokens?.[start - 1 + i]?.map((t) => <span key={t.offset} style={{ color: t.color }}>{t.content}</span>) ?? l}</span>
        </div>
      ))}
    </div>
  );
}

const WORK_ITEM_FIELDS = [
  ['Description', 'System.Description'],
  ['Repro steps', 'Microsoft.VSTS.TCM.ReproSteps'], // bugs have this instead of a description
  ['Acceptance criteria', 'Microsoft.VSTS.Common.AcceptanceCriteria'],
] as const;

function Files({ commits, commit, from, changes, threads, drafts, stats, repoId, prId, iteration, me }: {
  commits: PrCommit[]; commit?: string; from?: string; changes: Change[]; threads: Thread[]; drafts: Draft[]; stats?: Map<string, { added: number; deleted: number }>; repoId: string; prId: number; iteration: number; me: string;
}) {
  const { theme } = useApp();
  const [query, setQuery] = useState('');
  const [split, setSplit] = useState(() => localStorage.getItem('split') !== 'false');
  const [wrap, setWrap] = useState(() => localStorage.getItem('wrap') === 'true');
  const [sideWidth, setSideWidth] = useState(() => Number(localStorage.getItem('sidebarWidth')) || DEFAULT_SIDEBAR);
  const viewedKey = `viewed:${repoId}:${prId}${commit ? `:${from === commit ? '' : `${from}..`}${commit}` : ''}`; // viewing commits is not viewing the PR's change
  // Viewed remembers the file version, so a file changed by a new push shows up as unviewed again (like GitHub).
  // Read from the shared store, not a copy, so marks made in another tab are kept.
  const viewedMap = useSyncExternalStore(saved.subscribe, () => saved.get<Record<string, string>>(viewedKey) ?? NO_VIEWED);
  const isViewed = (c: Change) => viewedMap[c.item.path] === (c.item.objectId ?? 'deleted');
  const setViewed = (cs: Change[], on: boolean) => {
    const next = { ...viewedMap };
    for (const c of cs) if (on) next[c.item.path] = c.item.objectId ?? 'deleted'; else delete next[c.item.path];
    saved.set(viewedKey, next);
    return next;
  };
  const [collapsed, setCollapsedSet] = useState<Set<string>>(new Set());
  const setCollapsed = (paths: string[], collapse: boolean) =>
    setCollapsedSet((s) => { const n = new Set(s); for (const p of paths) if (collapse) n.add(p); else n.delete(p); return n; });
  // Marking a file viewed opens the next unviewed one. Ticking the last unviewed file of a folder also collapses
  // that folder, the same as marking the whole folder viewed.
  const toggleViewed = (c: Change) => {
    const next = setViewed([c], !isViewed(c));
    if (!next[c.item.path]) return;
    const done = foldersContaining(tree, c.item.path).find((f) => flatten(f.children).every((x) => next[x.item.path] === (x.item.objectId ?? 'deleted')));
    if (done) setCollapsed([done.path], true);
    const following = ordered.slice(ordered.indexOf(c) + 1).find((x) => !isViewed(x));
    if (following) select(following);
  };

  const tree = useMemo(() => buildTree(changes.filter((c) => c.item.path.toLowerCase().includes(query.toLowerCase())), (c) => c.item.path), [changes, query]);
  const ordered = useMemo(() => flatten(buildTree(changes, (c) => c.item.path)), [changes]);
  // The open file lives in the URL (#/pr/…/files?file=/path), so reloads and bookmarks keep it.
  const [selected, setSelected] = useState(() => new URLSearchParams(location.hash.split('?')[1]).get('file') ?? ordered[0]?.item.path);
  const url = (commit: string | undefined, from: string | undefined, file: string | undefined) =>
    `#/pr/${repoId}/${prId}/files?${new URLSearchParams([...(commit ? [['commit', commit]] : []), ...(from && from !== commit ? [['from', from]] : []), ...(file ? [['file', file]] : [])])}`;
  const select = (c: Change) => {
    setSelected(c.item.path);
    history.replaceState(null, '', url(commit, from, c.item.path));
  };
  const current = changes.find((c) => c.item.path === selected) ?? ordered[0];
  const idx = ordered.indexOf(current);
  const diffRef = useRef<HTMLDivElement>(null);
  const viewTrigger = useRef<HTMLButtonElement>(null);
  const placeViewSettings = (e: ReactToggleEvent<HTMLDivElement>) => {
    const r = viewTrigger.current!.getBoundingClientRect();
    Object.assign(e.currentTarget.style, { top: `${r.bottom + 4}px`, right: `${document.documentElement.clientWidth - r.right}px` });
  };
  useEffect(() => {
    diffRef.current?.scrollTo({ top: 0 });
    document.querySelector('.tree-file[aria-current]')?.scrollIntoView({ block: 'nearest' }); // keeps j/k in view
  }, [current]);
  // j/k: next/previous file, v: toggle viewed. A ref holds the latest handler, so one listener serves every render.
  const onKey = useRef<(e: KeyboardEvent) => void>(undefined);
  onKey.current = (e) => {
    const typing = e.target instanceof Element && e.target.closest('input:not([type=checkbox]), textarea, select, [contenteditable]');
    if (e.metaKey || e.ctrlKey || e.altKey || typing || document.querySelector('dialog[open], :popover-open')) return;
    if (e.key === 'j' && idx < ordered.length - 1) select(ordered[idx + 1]);
    else if (e.key === 'k' && idx > 0) select(ordered[idx - 1]);
    else if (e.key === 'v' && current) toggleViewed(current);
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => onKey.current?.(e);
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, []);

  const byPath = useMemo(() => {
    const m = new Map<string, Thread[]>();
    for (const t of threads) if (t.threadContext) m.set(t.threadContext.filePath, [...(m.get(t.threadContext.filePath) ?? []), t]);
    return m;
  }, [threads]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const [p, ts] of byPath) m.set(p, ts.filter((t) => t.status === 'active' || t.status === 'pending').length);
    for (const x of drafts) if (isThreadDraft(x) && x.path) m.set(x.path, (m.get(x.path) ?? 0) + 1);
    return m;
  }, [byPath, drafts]);
  const viewedCount = changes.filter(isViewed).length;

  const picker = <CommitRange commits={commits} commit={commit} from={from} onPick={(newest, oldest) => navigate(url(newest, oldest, current?.item.path))} />;
  if (!current) return <div className="empty">{commits.length > 0 && picker}{!commit ? 'This pull request has' : from === commit ? 'This commit has' : 'These commits have'} no file changes.</div>;
  const [, letter, tone] = changeBadge(current.changeType);
  const oneSided = /add|delete/.test(current.changeType); // a split view of an added or deleted file is half empty
  const pref = (key: string, set: (v: boolean) => void) => (v: boolean) => { set(v); localStorage.setItem(key, String(v)); };

  return (
    <div className="files" style={{ gridTemplateColumns: `${sideWidth}px 1fr` }}>
      <aside className="files-side">
        <div className="files-side-head">
          {commits.length > 0 && picker}
          {commit && <span className="commit-note muted">{from === commit ? 'One commit' : 'These commits only'}, read-only. Comment under All changes.</span>}
          <label className="search">
            <Icon name="search" />
            <input placeholder="Filter files…" autoComplete="off" spellCheck={false} value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Filter files" />
          </label>
          <div className="viewed-progress" title={`${viewedCount} of ${changes.length} files viewed`}>
            <span className="progress"><span style={{ width: `${(viewedCount / changes.length) * 100}%` }} /></span>
            <span className="muted">{viewedCount}/{changes.length} viewed</span>
          </div>
        </div>
        <FileTree nodes={tree} selected={current.item.path} onSelect={select} stats={stats} viewed={isViewed} setViewed={setViewed}
          comments={counts} collapsed={collapsed} setCollapsed={setCollapsed} />
        <p className="files-side-foot"><kbd>j</kbd><kbd>k</kbd> next / previous file <kbd>v</kbd> viewed</p>
        <ResizeHandle width={sideWidth} onChange={setSideWidth} />
      </aside>
      <section className="files-main">
        <div className="file-head">
          <img className="file-icon" src={fileIconUrl(current.item.path)} alt="" />
          <code className="file-path" title={current.item.path}>
            <span dir="ltr">
              {current.originalPath && current.originalPath !== current.item.path && <span className="muted">{current.originalPath} → </span>}
              {current.item.path}
            </span>
          </code>
          <LineCounts s={stats?.get(current.item.path)} type={current.changeType} />
          <span className={`change-badge tone-${tone}`} title={current.changeType}>{letter}</span>
          <span className="topbar-spacer" />
          <label className="check check-viewed" title="Viewed (v)"><input type="checkbox" checked={isViewed(current)} onChange={() => toggleViewed(current)} aria-keyshortcuts="v" />Viewed</label>
          <span className="file-nav">
            <button className="icon-button" disabled={idx <= 0} onClick={() => select(ordered[idx - 1])} aria-label="Previous file" title="Previous file (k)" aria-keyshortcuts="k"><Icon name="chevronLeft" size={16} /></button>
            <span className="file-index">{idx + 1}/{ordered.length}</span>
            <button className="icon-button" disabled={idx >= ordered.length - 1} onClick={() => select(ordered[idx + 1])} aria-label="Next file" title="Next file (j)" aria-keyshortcuts="j"><Icon name="chevronRight" size={16} /></button>
            <button ref={viewTrigger} className="icon-button" popoverTarget="view-settings" aria-haspopup="dialog" aria-label="View settings" title="View settings"><Icon name="settings" size={16} /></button>
            <div id="view-settings" className="range-pop view-pop" popover="auto" role="dialog" aria-label="View settings" onBeforeToggle={placeViewSettings}>
              <div className="segmented" role="group" aria-label="Diff layout" title={oneSided ? 'Added and deleted files are always unified' : undefined}>
                <button aria-pressed={split && !oneSided} disabled={oneSided} onClick={() => pref('split', setSplit)(true)}>Split</button>
                <button aria-pressed={!split || oneSided} disabled={oneSided} onClick={() => pref('split', setSplit)(false)}>Unified</button>
              </div>
              <label className="check"><input type="checkbox" checked={wrap} onChange={(e) => pref('wrap', setWrap)(e.target.checked)} />Wrap</label>
            </div>
          </span>
        </div>
        <div className="diff-scroll" ref={diffRef}>
          <DiffPane key={current.item.path} change={current} repo={repoId} pr={prId} iteration={iteration} threads={byPath.get(current.item.path) ?? []}
            drafts={drafts} me={me} theme={theme} split={split && !oneSided} wrap={wrap} readOnly={!!commit} />
        </div>
      </section>
    </div>
  );
}

const NO_VIEWED: Record<string, string> = {}; // stable empty value for useSyncExternalStore
const DEFAULT_SIDEBAR = 320;
const clampWidth = (w: number) => Math.round(Math.min(Math.max(w, 200), window.innerWidth * 0.7));

/** Drag (or use the arrow keys) to resize the sidebar; double-click resets it. The width is remembered. */
function ResizeHandle({ width, onChange }: { width: number; onChange: (w: number) => void }) {
  const set = (w: number) => { const c = clampWidth(w); onChange(c); localStorage.setItem('sidebarWidth', String(c)); };
  const startDrag = (e: ReactPointerEvent) => {
    const startX = e.clientX;
    const move = (ev: PointerEvent) => set(width + ev.clientX - startX);
    const stop = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', stop); document.body.classList.remove('resizing'); };
    document.body.classList.add('resizing'); // keeps the col-resize cursor and stops text selection while dragging
    addEventListener('pointermove', move);
    addEventListener('pointerup', stop);
  };
  return (
    <div className="resize-handle" role="separator" aria-orientation="vertical" aria-label="Resize file list" tabIndex={0}
      aria-valuenow={width} aria-valuemin={200} onPointerDown={startDrag} onDoubleClick={() => set(DEFAULT_SIDEBAR)}
      onKeyDown={(e) => { if (e.key === 'ArrowLeft') set(width - 24); if (e.key === 'ArrowRight') set(width + 24); }} />
  );
}

function SubmitDialog({ pr, drafts, threads, iteration, repoId, summary, setSummary, onClose, onDone }: {
  pr: PullRequest; drafts: Draft[]; threads: Thread[]; iteration: number; repoId: string; summary: string; setSummary: (s: string) => void; onClose: () => void; onDone: () => void;
}) {
  const { me } = useApp();
  const ref = useRef<HTMLDialogElement>(null);
  const [verdict, setVerdict] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => { ref.current?.showModal(); }, []);

  // Comments and replies, read back as rendered Markdown: general ones first, then by file and line.
  const written = drafts.filter((x): x is ThreadDraft | ReplyDraft => isThreadDraft(x) || x.kind === 'reply')
    .sort((a, b) => order(a).localeCompare(order(b)) || ((a as ThreadDraft).start ?? 0) - ((b as ThreadDraft).start ?? 0));
  function order(x: ThreadDraft | ReplyDraft) { return isThreadDraft(x) ? (x.path ? `1${x.path}` : '0') : '2'; }
  function where(x: ThreadDraft | ReplyDraft) {
    if (!isThreadDraft(x)) return `Reply on ${threads.find((t) => t.id === x.threadId)?.threadContext?.filePath ?? 'the discussion'}`;
    return x.path ? `${x.path}${x.start ? `:${lineSpan(x.start, x.end)}` : ''}${x.side === 'left' ? ' (old)' : ''}` : 'General comment';
  }
  const statuses = drafts.filter((x): x is StatusDraft => x.kind === 'status');
  const n = (kind: string) => drafts.filter((x) => (isThreadDraft(x) ? 'thread' : x.kind) === kind).length;
  const submit = async () => {
    setBusy(true); setError(undefined);
    try {
      if (summary.trim()) {
        await createThread(repoId, pr.pullRequestId, threadBody({ id: '', repo: repoId, pr: pr.pullRequestId, iteration, text: summary.trim() }));
        setSummary(''); // posted: a retry after a later failure must not post it twice
      }
      for (const x of publishOrder(drafts)) {
        if (isThreadDraft(x)) await createThread(repoId, pr.pullRequestId, threadBody(x));
        else if (x.kind === 'reply') await replyToThread(repoId, pr.pullRequestId, x.threadId, x.parentCommentId, x.text);
        else {
          await setThreadStatus(repoId, pr.pullRequestId, x.threadId, x.status);
          mark([resolvedId(pr, x.threadId, x.status)], 'done'); // your own change is no news in your inbox
        }
        store.remove(x.id); // only once posted, so a failure keeps the rest
      }
      if (verdict !== null && me) await vote(repoId, pr.pullRequestId, me.id, verdict);
      onDone();
      onClose();
    } catch (e) {
      setError(`Stopped: ${(e as Error).message}. Unpublished drafts are kept.`);
      onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={ref} className="dialog" onClose={onClose}>
      <h2>Submit review</h2>
      <p className="muted">Everything below is posted to !{pr.pullRequestId} at once. The author is notified.</p>
      <ul className="summary">
        <li><strong>{n('thread')}</strong> new comment{n('thread') === 1 ? '' : 's'}</li>
        <li><strong>{n('reply')}</strong> repl{n('reply') === 1 ? 'y' : 'ies'}</li>
        <li><strong>{n('status')}</strong> status change{n('status') === 1 ? '' : 's'}</li>
      </ul>
      {written.length > 0 && (
        <section className="review-drafts" aria-label="Your comments">
          {written.map((x) => (
            <div key={x.id} className="review-draft">
              <div className="review-draft-where muted">{where(x)}</div>
              <DraftComment draft={x} author={me?.name ?? 'You'} />
            </div>
          ))}
        </section>
      )}
      {statuses.length > 0 && (
        <ul className="review-statuses" aria-label="Status changes">
          {statuses.map((x) => {
            const t = threads.find((t) => t.id === x.threadId);
            const c = t?.threadContext;
            const first = t?.comments.find(isTextComment);
            const from = (t?.status ?? 'active') as ThreadStatus;
            return (
              <li key={x.id}>
                <code>{c ? `${c.filePath.split('/').pop()}${lineOf(c) ? `:${lineOf(c)}` : ''}` : 'General'}</code>
                <span className="review-status-text muted" title={first?.content}>{first ? `${first.author.displayName}: ${first.content}` : ''}</span>
                <span className="review-status-change">{THREAD_STATUSES[from] ?? from} → <strong>{THREAD_STATUSES[x.status]}</strong></span>
              </li>
            );
          })}
        </ul>
      )}
      <label className="review-summary">
        <span>Overall comment <span className="muted">(optional, Markdown, posted as a general PR comment)</span></span>
        <textarea value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Summarize your review…" />
      </label>
      <fieldset className="verdicts">
        <legend>Vote</legend>
        <label><input type="radio" name="vote" checked={verdict === null} onChange={() => setVerdict(null)} />Comment only (keep current vote)</label>
        {VOTES.map((v) => (
          <label key={v.value}><input type="radio" name="vote" checked={verdict === v.value} onChange={() => setVerdict(v.value)} />{v.label}</label>
        ))}
      </fieldset>
      {error && <ErrorBox error={error} />}
      <div className="dialog-actions">
        <button className="button button-ghost" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="button button-primary" onClick={submit} disabled={busy || (!drafts.length && !summary.trim() && verdict === null)}>
          {busy ? 'Publishing…' : 'Publish'}
        </button>
      </div>
    </dialog>
  );
}

