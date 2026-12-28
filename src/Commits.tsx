// Commits tab: the PR's commits, newest first and grouped by day. Each one opens its own changes under Files.
import { useState } from 'react';
import type { PrCommit } from './ado.ts';
import { Avatar, ErrorBox, Icon, Spinner, timeAgo, type Async } from './ui.tsx';

export function Commits({ commits, base }: { commits: Async<PrCommit[]>; base: string }) {
  if (commits.error) return <main className="page"><ErrorBox error={commits.error} /></main>;
  if (!commits.data) return <main className="page"><Spinner label="Loading commits…" /></main>;
  if (!commits.data.length) return <main className="page"><div className="empty">This pull request has no commits.</div></main>;

  const days = new Map<string, PrCommit[]>();
  for (const c of commits.data) { // Azure DevOps lists newest first
    const day = new Date(c.author.date).toLocaleDateString('en', { dateStyle: 'medium' });
    days.set(day, [...(days.get(day) ?? []), c]);
  }
  return (
    <main className="page">
      {commits.data.length > 1 && <p className="commit-order muted">Newest first, older commits below</p>}
      {[...days].map(([day, cs]) => (
        <section key={day} className="commit-day">
          <h2 className="commit-day-head"><Icon name="commit" />Commits on {day}</h2>
          <ul className="pr-box pr-list">
            {cs.map((c) => <CommitRow key={c.commitId} c={c} href={`${base}/files?commit=${c.commitId}`} latest={c === commits.data![0]} />)}
          </ul>
        </section>
      ))}
    </main>
  );
}

function CommitRow({ c, href, latest }: { c: PrCommit; href: string; latest: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(c.commitId).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  return (
    <li>
      <div className="pr-row">
        <span className="pr-row-main">
          <a className="pr-title commit-title" href={href}>{c.comment.split('\n')[0]}</a>
          <span className="pr-row-meta">
            {latest && <span className="pill pill-brand">Latest</span>}
            <Avatar name={c.author.name} size={18} />
            <span><strong className="pr-author">{c.author.name}</strong> committed {timeAgo(c.author.date)}</span>
          </span>
        </span>
        <span className="commit-actions">
          <code className="commit-sha" title={c.commitId}>{c.commitId.slice(0, 7)}</code>
          <button className="icon-button" onClick={copy} aria-label={copied ? 'Copied' : 'Copy full SHA'} title="Copy full SHA">
            <Icon name={copied ? 'checkmark' : 'copy'} />
          </button>
          <a className="icon-button" href={href} aria-label="Show this commit's changes" title="Show this commit's changes"><Icon name="code" /></a>
        </span>
      </div>
    </li>
  );
}
