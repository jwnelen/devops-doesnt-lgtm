// Comment UI shared by the inline diff and the overview: existing threads, drafts and the composer.
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { isTextComment, lineSpan, THREAD_STATUSES, type Thread, type ThreadStatus } from './ado.ts';
import { drafts as store, type Draft, type ReplyDraft, type StatusDraft, type ThreadDraft } from './drafts.ts';
import { Avatar, Icon, Markdown, timeAgo } from './ui.tsx';

/** `suggestion` is the current text of the commented lines; when given, the composer offers a suggested change Azure DevOps can apply. */
export function Composer({ initial = '', placeholder = 'Leave a comment…', submitLabel = 'Save draft', onSave, onCancel, autoFocus = true, suggestion }: {
  initial?: string; placeholder?: string; submitLabel?: string; onSave: (text: string) => void; onCancel?: () => void; autoFocus?: boolean; suggestion?: string;
}) {
  const [text, setText] = useState(initial);
  const [preview, setPreview] = useState(false);
  const save = () => { if (text.trim()) { onSave(text.trim()); setText(''); setPreview(false); } };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save();
    if (e.key === 'Escape') onCancel?.();
  };
  return (
    <div className="composer">
      <div className="composer-tabs" role="tablist">
        <button role="tab" aria-selected={!preview} onClick={() => setPreview(false)}>Write</button>
        <button role="tab" aria-selected={preview} onClick={() => setPreview(true)}>Preview</button>
        {suggestion !== undefined && <button className="composer-suggest" onClick={() => { setText((t) => `${t ? `${t}\n\n` : ''}\`\`\`suggestion\n${suggestion}\n\`\`\``); setPreview(false); }}>Suggest change</button>}
      </div>
      {preview ? <div className="composer-preview"><Markdown text={text || '_Nothing to preview_'} /></div>
        : <textarea autoFocus={autoFocus} value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} aria-label={placeholder} />}
      <div className="composer-actions">
        <span className="hint">Markdown supported · ⌘↵ to save · only you can see drafts</span>
        {onCancel && <button className="button button-ghost" onClick={onCancel}>Cancel</button>}
        <button className="button button-primary" onClick={save} disabled={!text.trim()}>{submitLabel}</button>
      </div>
    </div>
  );
}

/** A comment you wrote that is not published yet. */
export function DraftComment({ draft, author }: { draft: ThreadDraft | ReplyDraft; author: string }) {
  const [editing, setEditing] = useState(false);
  if (editing) return <Composer initial={draft.text} submitLabel="Update draft" onSave={(text) => { store.update(draft.id, { text }); setEditing(false); }} onCancel={() => setEditing(false)} />;
  return (
    <div className="comment comment-draft">
      <Avatar name={author} />
      <div className="comment-body">
        <div className="comment-head">
          <strong>{author}</strong><span className="pill pill-warning">Draft</span>
          <span className="comment-actions">
            <button className="icon-button" onClick={() => setEditing(true)} aria-label="Edit draft"><Icon name="edit" /></button>
            <button className="icon-button" onClick={() => confirm('Delete this draft?') && store.remove(draft.id)} aria-label="Delete draft"><Icon name="del" /></button>
          </span>
        </div>
        <Markdown text={draft.text} />
      </div>
    </div>
  );
}

export const NewThreadDraft = ({ draft, me, lines }: { draft: ThreadDraft; me: string; lines?: string }) => (
  <div className="thread thread-draft">{lines && <div className="thread-lines muted">{lines}</div>}<DraftComment draft={draft} author={me} /></div>
);

export const lineOf = (c: NonNullable<Thread['threadContext']>) => {
  const [start, end] = c.rightFileStart ? [c.rightFileStart, c.rightFileEnd] : [c.leftFileStart, c.leftFileEnd];
  return start && lineSpan(start.line, end?.line);
};

/** `showPath`, `href` (the file under Files) and `code` (the commented lines) are for threads shown away from their diff. */
export function ThreadCard({ thread, drafts, me, repo, pr, showPath, href, code, lines }: {
  thread: Thread; drafts: Draft[]; me: string; repo: string; pr: number; showPath?: boolean; href?: string; code?: ReactNode; lines?: string;
}) {
  const [replying, setReplying] = useState(false);
  const comments = thread.comments.filter(isTextComment);
  const replies = drafts.filter((d): d is ReplyDraft => d.kind === 'reply' && d.threadId === thread.id);
  const pendingStatus = drafts.find((d): d is StatusDraft => d.kind === 'status' && d.threadId === thread.id);
  const status = (thread.status ?? 'active') as ThreadStatus;
  const resolved = status !== 'active' && status !== 'pending';
  const [collapsed, setCollapsed] = useState(resolved && !replies.length && !pendingStatus);

  const c = showPath && thread.threadContext;
  const path = c && <code>{c.filePath.split('/').pop()}{lineOf(c) ? `:${lineOf(c)}` : ''}</code>;

  const setStatus = (next: ThreadStatus) =>
    next === status ? pendingStatus && store.remove(pendingStatus.id) : store.setStatus({ repo, pr, threadId: thread.id, status: next });

  return (
    <div className={`thread ${resolved ? 'thread-resolved' : ''}`}>
      <div className="thread-head">
        <button className="thread-toggle" onClick={() => setCollapsed(!collapsed)} aria-expanded={!collapsed} aria-label={path ? 'Comment thread' : undefined}>
          <Icon name={collapsed ? 'chevronRight' : 'chevronDown'} size={14} />
          {lines && <span className="muted">{lines}</span>}
          {showPath && !path && !collapsed && <span className="muted">General comment</span>}
          {!path && collapsed && <span className="thread-summary">{comments[0]?.author.displayName}: {comments[0]?.content?.slice(0, 80)}</span>}
        </button>
        {path && <span className="thread-path">{href ? <a href={href} title={`Open ${c.filePath} under Files`}>{path}</a> : path}
          {collapsed && <span className="muted"> {comments[0]?.content?.slice(0, 80)}</span>}</span>}
        {pendingStatus && <span className="pill pill-warning">Draft: was {THREAD_STATUSES[status] ?? status}</span>}
        <label className={`status-select tone-${pendingStatus ? 'warning' : resolved ? 'success' : 'brand'}`}>
          <span className="sr-only">Thread status</span>
          <select value={pendingStatus?.status ?? status} onChange={(e) => setStatus(e.target.value as ThreadStatus)}>
            {Object.entries(THREAD_STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
      </div>
      {!collapsed && (
        <>
          {code}
          {comments.map((c) => (
            <div key={c.id} className="comment">
              <Avatar name={c.author.displayName} />
              <div className="comment-body">
                <div className="comment-head"><strong>{c.author.displayName}</strong><span className="muted">{timeAgo(c.publishedDate)}</span></div>
                <Markdown text={c.content} />
              </div>
            </div>
          ))}
          {replies.map((d) => <DraftComment key={d.id} draft={d} author={me} />)}
          <div className="thread-reply">
            {replying ? (
              <Composer placeholder="Reply" onCancel={() => setReplying(false)}
                onSave={(text) => { store.add({ kind: 'reply', repo, pr, threadId: thread.id, parentCommentId: comments[0]?.id ?? 1, text }); setReplying(false); }} />
            ) : <button className="reply-input" onClick={() => setReplying(true)}>Reply…</button>}
          </div>
        </>
      )}
    </div>
  );
}
