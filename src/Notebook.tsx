// Cell-by-cell notebook diff: code cells as highlighted diffs, markdown rendered, outputs shown like Jupyter.
import DOMPurify from 'dompurify';
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import type { Thread } from './ado.ts';
import type { Theme } from './App.tsx';
import { anchorOf, CodeDiff, emptyItems, itemsAt, type LineItems, type Side, type SideItems } from './CodeDiff.tsx';
import type { ThreadDraft } from './drafts.ts';
import { diffCells, rawLineIndex, type CellPair, type Notebook, type Output } from './notebook.ts';
import { Icon, Markdown } from './ui.tsx';

const STATUS_LABEL = { added: 'Added', removed: 'Removed', modified: 'Modified', unchanged: '' } as const;
const STATUS_TONE = { added: 'success', removed: 'danger', modified: 'warning', unchanged: '' } as const;

type Props = {
  old: Notebook;
  new: Notebook;
  threads: Thread[];
  drafts: ThreadDraft[];
  addDraft?: (side: Side, rawStart: number, rawEnd: number, text: string) => void;
  renderItems: (data: LineItems) => ReactNode;
  theme: Theme;
  split: boolean;
  wrap: boolean;
};

export function NotebookDiff({ old, new: next, threads, drafts, addDraft, renderItems, theme, split, wrap }: Props) {
  const pairs = useMemo(() => diffCells(old.cells, next.cells), [old, next]);
  // Place each comment in the cell (and cell line) its raw .ipynb line belongs to.
  const { perCell, loose } = useMemo(() => {
    const index = rawLineIndex(pairs);
    const perCell: SideItems[] = pairs.map(emptyItems);
    const loose: LineItems = { threads: [], drafts: [] };
    for (const x of [...threads, ...drafts]) {
      const a = anchorOf(x);
      const hit = a && index[a.side === 'left' ? 'old' : 'new'].get(a.line);
      const slot = hit ? itemsAt(perCell[hit.cell], a.side, hit.line) : loose;
      if ('comments' in x) slot.threads.push(x); else slot.drafts.push(x);
    }
    return { perCell, loose };
  }, [pairs, threads, drafts]);

  // Runs of unchanged cells without comments collapse into one bar, like unchanged lines in a diff.
  const hasItems = (i: number) => perCell[i].left.size + perCell[i].right.size > 0;
  const groups: { start: number; end: number; quiet: boolean }[] = [];
  pairs.forEach((p, i) => {
    const quiet = p.status === 'unchanged' && !hasItems(i);
    const last = groups.at(-1);
    if (last && last.quiet && quiet) last.end = i; else groups.push({ start: i, end: i, quiet });
  });
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const changed = pairs.filter((p) => p.status !== 'unchanged').length;

  return (
    <div className="notebook">
      <div className="nb-summary muted">{pairs.length} cells · {changed} changed</div>
      {(loose.threads.length > 0 || loose.drafts.length > 0) && (
        <div className="nb-loose">
          <div className="muted">Comments on notebook JSON outside the cell sources (metadata or outputs)</div>
          {renderItems(loose)}
        </div>
      )}
      {groups.map((g) => g.quiet && !expanded.has(g.start) && (g.end > g.start || pairs.length > 1)
        ? (
          <button key={g.start} className="nb-collapsed" onClick={() => setExpanded(new Set(expanded).add(g.start))}>
            <Icon name="chevronDown" size={14} />{g.end - g.start + 1} unchanged cell{g.end > g.start ? 's' : ''}
          </button>
        )
        : (
          <Fragment key={g.start}>
            {pairs.slice(g.start, g.end + 1).map((p, k) => (
              <CellView key={g.start + k} pair={p} items={perCell[g.start + k]} lang={next.lang || old.lang}
                addDraft={addDraft} renderItems={renderItems} theme={theme} split={split} wrap={wrap} />
            ))}
          </Fragment>
        ))}
    </div>
  );
}

function CellView({ pair, items, lang, addDraft, renderItems, theme, split, wrap }: {
  pair: CellPair; items: SideItems; lang: string; addDraft: Props['addDraft']; renderItems: Props['renderItems']; theme: Theme; split: boolean; wrap: boolean;
}) {
  const cell = (pair.new ?? pair.old)!;
  const isCode = cell.type === 'code';
  const hasComments = items.left.size + items.right.size > 0;
  const [showSource, setShowSource] = useState(isCode || pair.status === 'modified' || hasComments);
  const empty = !pair.old?.source && !pair.new?.source;
  const onAdd = (side: Side, start: number, end: number, text: string) => {
    const raw = (side === 'left' ? pair.old : pair.new)?.rawLines;
    if (raw?.[start - 1] && raw[end - 1]) addDraft?.(side, raw[start - 1], raw[end - 1], text);
  };

  return (
    <section className={`nb-cell nb-${pair.status}`}>
      <header className="nb-cell-head">
        <span className="nb-prompt">{isCode ? `In [${cell.execCount ?? ' '}]` : cell.type === 'markdown' ? 'Markdown' : 'Raw'}</span>
        {pair.status !== 'unchanged' && <span className={`pill pill-${STATUS_TONE[pair.status]}`}>{STATUS_LABEL[pair.status]}</span>}
        {pair.outputsChanged && <span className="pill">Outputs changed</span>}
        <span className="topbar-spacer" />
        {!isCode && !empty && (
          <button className="button button-ghost nb-toggle" onClick={() => setShowSource(!showSource)}>{showSource ? 'Rendered' : 'Source'}</button>
        )}
      </header>
      {empty ? <div className="nb-empty muted">Empty cell</div>
        : showSource ? (
          <CodeDiff oldText={pair.old?.source ?? ''} newText={pair.new?.source ?? ''} name={isCode ? `cell.${lang}` : 'cell.md'} lang={isCode ? lang : 'markdown'}
            items={items} onAdd={addDraft && onAdd} renderItems={renderItems} theme={theme} wrap={wrap} expandAll
            // A one-sided split wastes half the width.
            split={split && pair.status === 'modified'} />
        ) : <div className="nb-markdown"><Markdown text={cell.source} /></div>}
      {cell.outputs.length > 0 && <div className="nb-outputs">{cell.outputs.map((o, i) => <OutputView key={i} o={o} />)}</div>}
    </section>
  );
}

const joined = (t?: string | string[]) => (Array.isArray(t) ? t.join('') : t ?? '');
const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif'];

/** Outputs are untrusted: HTML and SVG are sanitized, and <style> is dropped so a DataFrame cannot restyle the app. */
function OutputView({ o }: { o: Output }) {
  if (o.output_type === 'stream') return <pre className={`nb-text ${o.name === 'stderr' ? 'nb-stderr' : ''}`}>{joined(o.text)}</pre>;
  if (o.output_type === 'error') return <pre className="nb-text nb-error">{(o.traceback ?? []).join('\n').replace(ANSI, '') || `${o.ename}: ${o.evalue}`}</pre>;
  const d = o.data ?? {};
  const img = IMAGE_TYPES.find((t) => d[t]);
  if (img) return <img className="nb-image" alt="Cell output" src={`data:${img};base64,${joined(d[img]).replace(/\s/g, '')}`} />;
  if (d['image/svg+xml']) return <div className="nb-html" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(joined(d['image/svg+xml']), { USE_PROFILES: { svg: true } }) }} />;
  if (d['text/html']) return <div className="nb-html" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(joined(d['text/html']), { FORBID_TAGS: ['style'] }) }} />;
  if (d['text/markdown']) return <div className="nb-markdown"><Markdown text={joined(d['text/markdown'])} /></div>;
  if (d['text/plain']) return <pre className="nb-text">{joined(d['text/plain'])}</pre>;
  return <pre className="nb-text muted">[{Object.keys(d).join(', ') || o.output_type} output]</pre>;
}
