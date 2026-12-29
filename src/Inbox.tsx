import { useState } from 'react';
import { useApp } from './App.tsx';
import { THREAD_STATUSES } from './ado.ts';
import { mark, useInbox, type InboxEvent } from './inbox.ts';
import { ALL, RepoPicker } from './RepoPicker.tsx';
import { Avatar, ErrorBox, Icon, Spinner, timeAgo, VOTE_STYLE } from './ui.tsx';

/** What others did on your open PRs, newest first. App.tsx fetches them. */
export function Inbox() {
  const { inbox: data, meError } = useApp();
  const marks = useInbox();
  const [repoId, setRepoId] = useState(() => localStorage.getItem('inboxRepo') ?? ALL);
  const pick = (id: string) => { setRepoId(id); localStorage.setItem('inboxRepo', id); };

  const all = data?.data?.filter((e) => marks[e.id] !== 'done') ?? [];
  const open = all.filter((e) => repoId === ALL || e.pr.repository.id === repoId);
  const unread = open.filter((e) => !marks[e.id]).length;

  if (meError || (data?.error && !data.data)) return <main className="page"><ErrorBox error={meError ?? data!.error!} /></main>;
  if (!data?.data) return <main className="page"><Spinner /></main>;
  return (
    <main className="page">
      <RepoPicker title="Inbox" repoId={repoId} pick={pick} unread={(id) => all.filter((e) => e.pr.repository.id === id && !marks[e.id]).length} />
      {data.error && <ErrorBox error={`Could not refresh, showing the last loaded inbox. ${data.error}`} />}
      <section className="pr-box">
        <div className="pr-box-head">
          <span className="pr-tab">Unread<span className="pr-tab-count">{unread}</span></span>
          <span className="topbar-spacer" />
          <button className="button button-ghost" disabled={!open.length} onClick={() => mark(open.map((e) => e.id), 'done')}>
            <Icon name="checkmark" size={14} />Mark all as done
          </button>
        </div>
        {!open.length ? <div className="pr-box-empty"><strong>All caught up</strong>New votes, comments, replies and resolved comments on your open pull requests{repoId !== ALL && ' in this repository'} show up here.</div>
          : <ul className="pr-list">{open.map((e) => <EventRow key={e.id} event={e} read={marks[e.id] === 'read'} />)}</ul>}
      </section>
    </main>
  );
}

function EventRow({ event: e, read }: { event: InboxEvent; read: boolean }) {
  const vote = e.vote !== undefined ? VOTE_STYLE[e.vote] : undefined;
  const on = e.path && <> on <code>{e.path.split('/').pop()}</code></>;
  const action = e.kind === 'vote' ? <span className={`tone-text-${vote?.tone ?? 'muted'}`}>voted <b>{vote?.label ?? e.vote}</b></span>
    : e.kind === 'resolved' ? <>’s comment{on} was marked <b className="tone-text-success">{THREAD_STATUSES[e.status!]}</b></>
    : <>{e.kind === 'reply' ? 'replied' : 'commented'}{on}</>;
  return (
    <li className={`inbox-row ${read ? '' : 'is-unread'}`}>
      <a className="pr-row" href={`#/pr/${e.pr.repository.id}/${e.pr.pullRequestId}`} onClick={() => { if (!read) mark([e.id], 'read'); }}>
        <span className="inbox-dot" aria-label={read ? undefined : 'Unread'} />
        <Avatar name={e.who} size={28} />
        <span className="pr-row-main">
          <span className="pr-row-title"><span><strong className="pr-author">{e.who}</strong>{e.kind !== 'resolved' && ' '}{action}</span></span>
          <span className="pr-row-meta">
            <span>{e.pr.repository.name}</span>
            <span className="pr-id">!{e.pr.pullRequestId}</span>
            <span className="inbox-pr-title">{e.pr.title}</span>
            <span>· {timeAgo(e.when)}</span>
          </span>
          {e.text && <span className="inbox-text">{e.text}</span>}
        </span>
      </a>
      <span className="inbox-actions">
        {!read && <button className="button button-ghost" onClick={() => mark([e.id], 'read')}>Read</button>}
        <button className="button button-ghost" onClick={() => mark([e.id], 'done')}><Icon name="checkmark" size={14} />Done</button>
      </span>
    </li>
  );
}
