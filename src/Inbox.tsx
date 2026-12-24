import { listPrThreads, listProjectPullRequests } from './ado.ts';
import { useApp } from './App.tsx';
import { inboxEvents, mark, useInbox, type InboxEvent } from './inbox.ts';
import { Avatar, ErrorBox, Icon, Spinner, timeAgo, useAsync, VOTE_STYLE } from './ui.tsx';

/** What others did on your open PRs, newest first. Reload the page to fetch again. */
export function Inbox() {
  const { me, meError } = useApp();
  const marks = useInbox();
  const data = useAsync(async () => {
    if (!me) return undefined;
    const prs = await listProjectPullRequests(me.id);
    const threads = await Promise.all(prs.map((p) => listPrThreads(p.repository.id, p.pullRequestId)));
    const events = prs.flatMap((p, i) => inboxEvents(p, threads[i], me.id)).sort((a, b) => b.when.localeCompare(a.when));
    return { events };
  }, [me?.id]);

  const open = data.data?.events.filter((e) => marks[e.id] !== 'done') ?? [];
  const unread = open.filter((e) => !marks[e.id]).length;

  if (data.error || meError) return <main className="page"><ErrorBox error={data.error ?? meError!} /></main>;
  if (!data.data) return <main className="page"><Spinner /></main>;
  return (
    <main className="page">
      <div className="page-head"><h1>Inbox</h1></div>
      <section className="pr-box">
        <div className="pr-box-head">
          <span className="pr-tab">Unread<span className="pr-tab-count">{unread}</span></span>
          <span className="topbar-spacer" />
          <button className="button button-ghost" disabled={!open.length} onClick={() => mark(open.map((e) => e.id), 'done')}>
            <Icon name="checkmark" size={14} />Mark all as done
          </button>
        </div>
        {!open.length ? <div className="pr-box-empty"><strong>All caught up</strong>New votes, comments and replies on your open pull requests show up here.</div>
          : <ul className="pr-list">{open.map((e) => <EventRow key={e.id} event={e} read={marks[e.id] === 'read'} />)}</ul>}
      </section>
    </main>
  );
}

function EventRow({ event: e, read }: { event: InboxEvent; read: boolean }) {
  const vote = e.vote !== undefined ? VOTE_STYLE[e.vote] : undefined;
  const action = e.kind === 'vote' ? <span className={`tone-text-${vote?.tone ?? 'muted'}`}>voted <b>{vote?.label ?? e.vote}</b></span>
    : <>{e.kind === 'reply' ? 'replied' : 'commented'}{e.path && <> on <code>{e.path.split('/').pop()}</code></>}</>;
  return (
    <li className={`inbox-row ${read ? '' : 'is-unread'}`}>
      <a className="pr-row" href={`#/pr/${e.pr.repository.id}/${e.pr.pullRequestId}`} onClick={() => { if (!read) mark([e.id], 'read'); }}>
        <span className="inbox-dot" aria-label={read ? undefined : 'Unread'} />
        <Avatar name={e.who} size={28} />
        <span className="pr-row-main">
          <span className="pr-row-title"><span><strong className="pr-author">{e.who}</strong> {action}</span></span>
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
