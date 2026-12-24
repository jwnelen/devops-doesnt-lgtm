import { useMemo, useState, type CSSProperties } from 'react';
import { branch, countComments, listProjectPullRequests, listPullRequests, stackLinks, type PullRequest } from './ado.ts';
import { useApp } from './App.tsx';
import { usePrDrafts } from './drafts.ts';
import { Avatar, ErrorBox, hueOf, Icon, Spinner, timeAgo, useAsync, VOTE_STYLE } from './ui.tsx';

type Filter = 'all' | 'review' | 'mine';
const ALL = '*'; // repo picker value for every repository in the project
const FILTERS: [Filter, string][] = [['all', 'Open'], ['review', 'Review requested'], ['mine', 'Created by me']];

export function PrList() {
  const { repos, favorites, me } = useApp();
  const [repoId, setRepoId] = useState(() => localStorage.getItem('repo') ?? '');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('review');
  const prs = useAsync(async () => (repoId === ALL ? listProjectPullRequests() : repoId ? listPullRequests(repoId) : []), [repoId]);

  const pick = (id: string) => {
    setRepoId(id);
    localStorage.setItem('repo', id);
    // shortcut: every listed row fetches its comment count, and the project has ~500 open PRs; start on the ones waiting for you. Fetch counts only for rows in view if Open gets slow.
    if (id === ALL) setFilter('review');
  };
  const matches = (f: Filter, p: PullRequest) => f === 'all' || (f === 'mine' ? p.createdBy.id === me?.id : p.reviewers.some((r) => r.id === me?.id));
  const searched = (prs.data ?? []).filter((p) =>
    `!${p.pullRequestId} ${p.title} ${p.createdBy.displayName} ${p.labels?.map((l) => l.name).join(' ')}`.toLowerCase().includes(query.toLowerCase()));
  const visible = searched.filter((p) => matches(filter, p));
  // From every open PR, not the filtered ones, so a stack shows even when its other PRs are hidden.
  const stacks = useMemo(() => stackLinks(prs.data ?? []), [prs.data]);

  return (
    <main className="page">
      <div className="page-head">
        <h1>Pull requests</h1>
        <label className="field">
          <select value={repoId} onChange={(e) => pick(e.target.value)} aria-label="Repository">
            <option value="">Choose a repository</option>
            <option value={ALL}>All repositories</option>
            {favorites.length > 0 && <optgroup label="Favorites">{favorites.map((r) => <option key={r.id} value={r.id}>★ {r.name}</option>)}</optgroup>}
            <optgroup label="Repositories">{repos.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</optgroup>
          </select>
        </label>
      </div>
      {favorites.length > 0 && (
        <div className="favorites" role="group" aria-label="Favorite repositories">
          {favorites.map((r) => <button key={r.id} className="chip" aria-pressed={r.id === repoId} onClick={() => pick(r.id === repoId ? ALL : r.id)}><Icon name="star" size={13} />{r.name}</button>)}
        </div>
      )}

      {!repoId ? (
        <div className="empty">
          <strong>Pick where to review</strong>
          <p>Choose a repository{favorites.length > 0 ? ', or one of your starred ones above' : ''}. Or start with every open pull request waiting for your review, across all repositories.</p>
          <button className="button button-primary" onClick={() => pick(ALL)}>Show all repositories</button>
        </div>
      ) : (
        <>
          <label className="search search-wide">
            <Icon name="search" />
            <input placeholder="Filter by title, author, label or !id…" autoComplete="off" spellCheck={false} value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Filter pull requests" />
          </label>
          <section className="pr-box">
            <div className="pr-box-head" role="group" aria-label="Filter">
              {FILTERS.map(([f, label]) => (
                <button key={f} className="pr-tab" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {f === 'all' && <PrIcon />}{label}<span className="pr-tab-count">{searched.filter((p) => matches(f, p)).length}</span>
                </button>
              ))}
            </div>
            {prs.error ? <ErrorBox error={prs.error} />
              : prs.loading ? <Spinner />
              : !visible.length ? <div className="pr-box-empty"><strong>No pull requests here</strong>{query ? 'Nothing matches that filter. Clear it, or try another tab.' : 'Try another tab or repository.'}</div>
              : <ul className="pr-list">{visible.map((p) => <PrRow key={p.pullRequestId} pr={p} stack={stacks.get(p.pullRequestId)} repoId={p.repository.id} repoName={repoId === ALL ? p.repository.name : undefined} />)}</ul>}
          </section>
        </>
      )}
    </main>
  );
}

// Pull request icons from GitHub Octicons (MIT).
const PR_PATH = 'M1.5 3.25a2.25 2.25 0 1 1 3 2.122v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.25 2.25 0 0 1 1.5 3.25Zm5.677-.177L9.573.677A.25.25 0 0 1 10 .854V2.5h1A2.5 2.5 0 0 1 13.5 5v5.628a2.251 2.251 0 1 1-1.5 0V5a1 1 0 0 0-1-1h-1v1.646a.25.25 0 0 1-.427.177L7.177 3.427a.25.25 0 0 1 0-.354ZM3.75 2.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm0 9.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm8.25.75a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Z';
const DRAFT_PATH = 'M3.25 1A2.25 2.25 0 0 1 4 5.372v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.251 2.251 0 0 1 3.25 1Zm9.5 14a2.25 2.25 0 1 1 0-4.5 2.25 2.25 0 0 1 0 4.5ZM2.5 3.25a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0ZM3.25 12a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm9.5 0a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5ZM14 7.5a1.25 1.25 0 1 1-2.5 0 1.25 1.25 0 0 1 2.5 0Zm0-4.25a1.25 1.25 0 1 1-2.5 0 1.25 1.25 0 0 1 2.5 0Z';
const PrIcon = ({ draft, className }: { draft?: boolean; className?: string }) => (
  <svg className={className} viewBox="0 0 16 16" width="16" height="16" aria-hidden fill="currentColor"><path d={draft ? DRAFT_PATH : PR_PATH} /></svg>
);

/** The review state, said the way GitHub says it, with a matching color. */
function reviewState(pr: PullRequest) {
  const votes = pr.reviewers.map((r) => r.vote);
  if (votes.includes(-10)) return { tone: 'danger', label: 'Rejected', icon: 'close' as const };
  if (votes.includes(-5)) return { tone: 'warning', label: 'Waiting for author', icon: 'circleDot' as const };
  if (votes.some((v) => v > 0)) return { tone: 'success', label: 'Approved', icon: 'checkmark' as const };
  return { tone: 'muted', label: 'Review required' };
}

/** Labels get a stable color per name from the design system's core palette. */
const Label = ({ name }: { name: string }) => (
  <span className="label" style={{ '--label': `var(--hue-${hueOf(name)})` } as CSSProperties}>{name}</span>
);

type Stack = ReturnType<typeof stackLinks> extends Map<number, infer S> ? S : never;

export function PrRow({ pr, stack, repoId, repoName }: { pr: PullRequest; stack?: Stack; repoId: string; repoName?: string }) {
  const { me } = useApp();
  const drafts = usePrDrafts(repoId, pr.pullRequestId);
  // shortcut: one threads call per row (220 for Backend), fine locally; fetch only rows in view if ADO starts throttling.
  const comments = useAsync(() => countComments(repoId, pr.pullRequestId), [repoId, pr.pullRequestId]);
  const myVote = pr.reviewers.find((r) => r.id === me?.id)?.vote;
  const people = pr.reviewers.filter((r) => !r.isContainer);
  const state = reviewState(pr);
  return (
    <li>
      <a className="pr-row" href={`#/pr/${repoId}/${pr.pullRequestId}`}>
        <PrIcon draft={pr.isDraft} className={`pr-icon ${pr.isDraft ? 'pr-icon-draft' : 'pr-icon-open'}`} />
        <span className="pr-row-main">
          <span className="pr-row-title">
            <span className="pr-title">{pr.title}</span>
            {pr.isDraft && <span className="pill pill-draft">Draft</span>}
            {pr.labels?.filter((l) => l.active).map((l) => <Label key={l.name} name={l.name} />)}
            {stack && <StackPill stack={stack} />}
            {myVote === 0 && <span className="pill pill-mine">Your review requested</span>}
            {drafts.length > 0 && <span className="pill pill-warning"><Icon name="edit" size={11} />{drafts.length} draft{drafts.length > 1 ? 's' : ''}</span>}
          </span>
          <span className="pr-row-meta">
            {repoName && <span className="pr-author">{repoName}</span>}
            <span className="pr-id">!{pr.pullRequestId}</span>
            <span>·</span>
            <span><strong className="pr-author">{pr.createdBy.displayName}</strong> opened {timeAgo(pr.creationDate)}</span>
            <span>·</span>
            <span className={`review-state tone-text-${state.tone}`}>{state.icon && <Icon name={state.icon} size={13} />}{state.label}</span>
            {pr.mergeStatus === 'conflicts' && <><span>·</span><span className="review-state tone-text-danger"><Icon name="close" size={13} />Merge conflicts</span></>}
            <span className="branches">
              <span>·</span>
              <code className="branch branch-source">{branch(pr.sourceRefName)}</code>
              <span aria-label="into">→</span>
              <code className="branch branch-target">{branch(pr.targetRefName)}</code>
            </span>
          </span>
        </span>
        <span className="pr-row-side">
          {myVote !== undefined && myVote !== 0 && <span className={`pill pill-${VOTE_STYLE[myVote]?.tone}`}>You: {VOTE_STYLE[myVote]?.label}</span>}
          <span className="reviewer-stack">
            {people.slice(0, 4).map((r) => (
              <span key={r.id} className={`vote-ring vote-${VOTE_STYLE[r.vote]?.tone}`} title={`${r.displayName}: ${VOTE_STYLE[r.vote]?.label}`}>
                <Avatar name={r.displayName} size={22} />
              </span>
            ))}
          </span>
          <span className={`comment-count ${comments.data ? '' : 'is-empty'}`} title={`${comments.data ?? 0} comments`}>
            <Icon name="message" size={16} />{comments.data || ''}
          </span>
        </span>
      </a>
    </li>
  );
}

const ids = (prs: PullRequest[]) => prs.map((p) => `!${p.pullRequestId}`).join(', ');

/** Information only: says where this PR sits in an inferred stack. */
function StackPill({ stack: { below, above } }: { stack: Stack }) {
  const text = [below ? `Stacked on !${below.pullRequestId}` : 'Stack base', above.length > 0 && `${ids(above)} on top`].filter(Boolean).join(' · ');
  const title = [
    below && `Targets ${branch(below.sourceRefName)}, the source branch of !${below.pullRequestId} "${below.title}". Merge that one first.`,
    above.length > 0 && `${ids(above)} target${above.length > 1 ? '' : 's'} this PR's branch.`,
  ].filter(Boolean).join(' ');
  return <span className="pill pill-neutral" title={title}><Icon name="layers" size={11} />{text}</span>;
}
