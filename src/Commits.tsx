// Commits tab: the PR's commits, newest first and grouped by day. Each one opens its own changes under Files.
import { useRef, useState } from 'react';
import { toggleRange, type PrCommit } from './ado.ts';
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

/** Files tab picker: all changes, or an unbroken run of commits ticked in a list and applied with Save. Newest first, like the Commits tab. */
export function CommitRange({ commits, commit, from, onPick }: {
  commits: PrCommit[]; commit?: string; from?: string; onPick: (newest?: string, oldest?: string) => void;
}) {
  const pop = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const ids = commits.map((c) => c.commitId);
  const hi = commit ? ids.indexOf(commit) : -1; // newest selected
  const lo = from ? ids.indexOf(from) : hi; // oldest selected
  const known = hi >= 0 && lo >= hi; // false for a link to commits a force-push removed
  const [run, setRun] = useState<[number, number]>(); // the ticked run while the list is open, applied on Save
  // The list sits in the top layer so the sidebar cannot clip it; place it under the button and start from what is shown.
  const open = (e: { newState: string }) => {
    if (e.newState !== 'open') return;
    setRun(known ? [hi, lo] : undefined);
    const r = trigger.current!.getBoundingClientRect();
    Object.assign(pop.current!.style, { top: `${r.bottom + 4}px`, left: `${r.left}px`, maxHeight: `min(36rem, calc(100vh - ${r.bottom + 12}px))` });
  };
  const save = () => {
    pop.current?.hidePopover();
    onPick(run && ids[run[0]], run && ids[run[1]]);
  };
  const first = (c: PrCommit) => c.comment.split('\n')[0];
  const plural = (n: number) => `${n} commit${n === 1 ? '' : 's'}`;

  return (
    <>
      <button ref={trigger} className="range-trigger" popoverTarget="commit-range" aria-haspopup="dialog" aria-label="Changes to show">
        <Icon name={!commit ? 'layers' : 'commit'} />
        <span className="range-trigger-text">
          {!commit ? <>All changes <span className="muted">· {plural(commits.length)}</span></>
            : !known ? <>Unknown selection <span className="muted">· not in this PR's commits</span></>
            : hi === lo ? first(commits[hi])
            : <>{plural(lo - hi + 1)} <span className="muted">of {commits.length}</span></>}
        </span>
        <Icon name="chevronDown" />
      </button>
      <div ref={pop} id="commit-range" className="range-pop" popover="auto" role="dialog" aria-label="Select commits to view" onBeforeToggle={open}>
        <div className="range-head">
          <strong>Select commits to view</strong>
          <button className="icon-button" onClick={() => pop.current?.hidePopover()} aria-label="Close"><Icon name="close" /></button>
        </div>
        <div className="range-body">
          <button className="range-all" aria-pressed={!run} onClick={() => setRun(undefined)}>
            <span className="range-check">{!run && <Icon name="checkmark" />}</span>
            <span className="pr-row-main"><strong>All changes</strong><span className="muted">{plural(commits.length)}</span></span>
          </button>
          <p className="range-section">Select a range of commits <span className="muted">· commits in between are included</span></p>
          <ul className="range-list">
            {commits.map((c, i) => (
              <li key={c.commitId}>
                <label className="range-row">
                  <input type="checkbox" checked={!!run && i >= run[0] && i <= run[1]} onChange={() => setRun((r) => toggleRange(r, i))} />
                  <span className="pr-row-main">
                    <span className="commit-title" title={c.comment}>{first(c)}</span>
                    <span className="pr-row-meta">
                      {i === 0 && <span className="pill pill-brand">Latest</span>}
                      <Avatar name={c.author.name} size={16} />
                      <span><strong className="pr-author">{c.author.name}</strong> committed {timeAgo(c.author.date)}</span>
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </div>
        <div className="range-foot">
          <button className="button button-ghost" onClick={() => pop.current?.hidePopover()}>Cancel</button>
          <button className="button button-primary" onClick={save}>Save</button>
        </div>
      </div>
    </>
  );
}
