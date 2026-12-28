import { getLang } from '@git-diff-view/react';
import { useEffect, useMemo, useState } from 'react';
import { getBlob, lineSpan, type Change, type Thread } from './ado.ts';
import type { Theme } from './App.tsx';
import { anchorOf, CodeDiff, emptyItems, itemsAt, type LineItems, type Side } from './CodeDiff.tsx';
import { drafts as store, isThreadDraft, type Draft, type ThreadDraft } from './drafts.ts';
import { NotebookDiff } from './Notebook.tsx';
import { parseNotebook } from './notebook.ts';
import { Composer, NewThreadDraft, ThreadCard } from './Threads.tsx';
import { ErrorBox, Spinner } from './ui.tsx';
const blobs = new Map<string, Promise<string>>(); // objectIds are content hashes, so caching forever is safe

// Extensions shiki knows under another name.
const LANG_ALIASES: Record<string, string> = { csproj: 'xml', fsproj: 'xml', vbproj: 'xml', props: 'xml', targets: 'xml', resx: 'xml', config: 'xml', nuspec: 'xml', xaml: 'xml', csx: 'csharp',
  psm1: 'powershell', psd1: 'powershell', Dockerfile: 'docker', cshtml: 'razor', arb: 'json', ipynb: 'json', R: 'r' };
const langOf = (path: string) => { const l = getLang(path.split('/').pop()!); return LANG_ALIASES[l] ?? l; };
const isBinary = (s: string) => s.slice(0, 8000).includes('\u0000');
const isData = (path: string) => /\.(csv|parquet)$/i.test(path); // data files can be huge and are not reviewed, so never fetched

export function DiffPane({ change, repo, pr, iteration, threads, drafts, me, theme, split, wrap, readOnly }: {
  change: Change; repo: string; pr: number; iteration: number; threads: Thread[]; drafts: Draft[]; me: string; theme: Theme; split: boolean; wrap: boolean;
  readOnly?: boolean; // a single commit: its line numbers are not the PR's, so comments would land in the wrong place
}) {
  const [content, setContent] = useState<{ old: string; new: string; error?: string }>();
  const [view, setView] = useState<'rendered' | 'raw'>('rendered');
  const [commenting, setCommenting] = useState(false);
  const path = change.item.path;

  useEffect(() => {
    if (isData(change.item.path)) return;
    let live = true;
    setContent(undefined);
    const load = (id?: string) => { if (!id) return Promise.resolve(''); if (!blobs.has(id)) blobs.set(id, getBlob(repo, id)); return blobs.get(id)!; };
    Promise.all([load(change.item.originalObjectId), load(change.item.objectId)])
      .then(([o, n]) => live && setContent({ old: o, new: n }), (e) => live && setContent({ old: '', new: '', error: String(e.message) }));
    return () => { live = false; };
  }, [repo, change]);

  const fileDrafts = useMemo(() => drafts.filter(isThreadDraft).filter((d) => d.path === path), [drafts, path]);
  // Comments without a line (file-level, as Azure DevOps makes them) are shown above the diff instead.
  const { items, fileLevel } = useMemo(() => {
    const it = emptyItems();
    const fileLevel: LineItems = { threads: [], drafts: [] };
    for (const x of [...threads, ...fileDrafts]) {
      const a = anchorOf(x);
      const slot = a ? itemsAt(it, a.side, a.line) : fileLevel;
      if ('comments' in x) slot.threads.push(x); else slot.drafts.push(x);
    }
    return { items: it, fileLevel };
  }, [threads, fileDrafts]);
  const notebook = useMemo(() => {
    if (!path.endsWith('.ipynb') || !content || content.error) return undefined;
    const o = parseNotebook(content.old), n = parseNotebook(content.new);
    return o && n ? { old: o, new: n } : undefined;
  }, [path, content]);

  // The rendered notebook has its own line numbers; the stored ones are those of the raw .ipynb.
  const linesLabel = (x: Thread | ThreadDraft) => {
    const a = anchorOf(x);
    return a && a.line > a.start && !(notebook && view === 'rendered') ? `Lines ${lineSpan(a.start, a.line)}` : undefined;
  };
  const renderItems = (data: LineItems) => (
    <div className="inline-comments">
      {data.threads.map((t) => <ThreadCard key={t.id} thread={t} drafts={drafts} me={me} repo={repo} pr={pr} lines={linesLabel(t)} />)}
      {data.drafts.map((d) => <NewThreadDraft key={d.id} draft={d} me={me} lines={linesLabel(d)} />)}
    </div>
  );
  const fileComments = readOnly ? null : (
    <div className="file-comments">
      {(fileLevel.threads.length > 0 || fileLevel.drafts.length > 0) && renderItems(fileLevel)}
      {commenting
        ? <Composer placeholder="Comment on this file…" onCancel={() => setCommenting(false)}
            onSave={(text) => { store.add({ repo, pr, iteration, text, path, trackingId: change.changeTrackingId }); setCommenting(false); }} />
        : <button className="reply-input" onClick={() => setCommenting(true)}>Comment on this file…</button>}
    </div>
  );

  if (isData(path)) return <>{fileComments}<div className="empty">Data file, not shown.</div></>;
  if (!content) return <Spinner label="Loading file…" />;
  if (content.error) return <ErrorBox error={content.error} />;
  if (isBinary(content.old) || isBinary(content.new)) return <>{fileComments}<div className="empty">Binary file, not shown.</div></>;

  /** Drafts always anchor to lines of the real file, which is what Azure DevOps stores. */
  const addDraft = (side: Side, start: number, end: number, text: string) => {
    const lines = (side === 'left' ? content.old : content.new).split('\n');
    store.add({ repo, pr, iteration, text, path, trackingId: change.changeTrackingId, side, start, end, endOffset: (lines[end - 1]?.length ?? 0) + 1 });
  };

  return (
    <>
      {notebook && (
        <div className="view-switch">
          <div className="segmented" role="group" aria-label="Notebook view">
            <button aria-pressed={view === 'rendered'} onClick={() => setView('rendered')}>Notebook</button>
            <button aria-pressed={view === 'raw'} onClick={() => setView('raw')}>Raw JSON</button>
          </div>
        </div>
      )}
      {fileComments}
      {notebook && view === 'rendered'
        ? <NotebookDiff old={notebook.old} new={notebook.new} threads={threads.filter(anchorOf)} drafts={fileDrafts.filter(anchorOf)} addDraft={readOnly ? undefined : addDraft} renderItems={renderItems} theme={theme} split={split} wrap={wrap} />
        : <CodeDiff oldText={content.old} newText={content.new} name={path.split('/').pop()!} lang={langOf(path)} items={items} onAdd={readOnly ? undefined : addDraft}
            renderItems={renderItems} theme={theme} split={split} wrap={wrap} suggest />}
    </>
  );
}
