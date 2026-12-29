import { DiffModeEnum, DiffViewWithMultiSelect, SplitSide, type DiffViewWithMultiSelectRef, type MultiSelectResult } from '@git-diff-view/react';
import { generateDiffFile } from '@git-diff-view/file';
import { getDiffViewHighlighter, type DiffHighlighter } from '@git-diff-view/shiki';
import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { lineSpan, type Thread } from './ado.ts';
import type { Theme } from './App.tsx';
import type { ThreadDraft } from './drafts.ts';
import { Composer } from './Threads.tsx';

let highlighter: Promise<DiffHighlighter> | undefined;

export type Side = 'left' | 'right';
type Range = { side: Side; start: number; end: number };
export type LineItems = { threads: Thread[]; drafts: ThreadDraft[] };
export type SideItems = Record<Side, Map<number, LineItems>>;
export const emptyItems = (): SideItems => ({ left: new Map(), right: new Map() });
export function itemsAt(items: SideItems, side: Side, line: number) {
  let v = items[side].get(line);
  if (!v) items[side].set(line, (v = { threads: [], drafts: [] }));
  return v;
}
/** Comments hang under the last line they cover, like GitHub and Azure DevOps. */
export function anchorOf(x: Thread | ThreadDraft): { side: Side; start: number; line: number } | undefined {
  if (!('comments' in x)) return x.end ? { side: x.side ?? 'right', start: x.start ?? x.end, line: x.end } : undefined;
  const c = x.threadContext!;
  const right = (c.rightFileEnd ?? c.rightFileStart)?.line;
  const left = (c.leftFileEnd ?? c.leftFileStart)?.line;
  return right ? { side: 'right', start: c.rightFileStart?.line ?? right, line: right }
    : left ? { side: 'left', start: c.leftFileStart?.line ?? left, line: left } : undefined;
}

/** The adapter preloads ~35 languages; any other grammar shiki has (YAML, PowerShell, Razor…) is fetched the first time a file needs it. */
export function useHighlighter(lang: string) {
  const [ready, setReady] = useState<{ hl: DiffHighlighter; lang: string }>();
  useEffect(() => {
    let live = true;
    (highlighter ??= getDiffViewHighlighter()).then(async (hl) => {
      const engine = hl.getHighlighterEngine()!;
      if (!engine.getLoadedLanguages().includes(lang)) try { await engine.loadLanguage(lang as never); } catch { /* unknown to shiki (it throws right away): plain text */ }
      if (live) setReady({ hl, lang });
    });
    return () => { live = false; };
  }, [lang]);
  return ready?.lang === lang ? ready.hl : undefined;
}

/** One highlighted diff with inline comments; used for whole files and for single notebook cells. */
/** `suggest` offers suggested changes on new-side lines; only when those lines are the real file's (not notebook cells). */
export function CodeDiff({ oldText, newText, name, lang, items, onAdd, renderItems, theme, split, wrap, expandAll, suggest }: {
  oldText: string; newText: string; name: string; lang: string; items: SideItems; onAdd?: (side: Side, start: number, end: number, text: string) => void;
  renderItems: (data: LineItems) => ReactNode; theme: Theme; split: boolean; wrap: boolean; expandAll?: boolean; suggest?: boolean;
}) {
  const hl = useHighlighter(lang);
  // The lines the open composer is about, fixed when + is clicked so a later selection cannot move the comment.
  const [picked, setPicked] = useState<Range>();
  const view = useRef<DiffViewWithMultiSelectRef>(null);
  const openAt = useRef<(at: { side?: SplitSide; lineNumber?: number }) => void>(undefined);
  const selected = useRef<Range>(undefined);
  const fromPlus = useRef(false);
  const diffFile = useMemo(() => {
    const f = generateDiffFile(name, oldText, name, newText, lang, lang);
    f.initTheme(theme);
    f.initRaw();
    if (hl) f.initSyntax({ registerHighlighter: hl });
    f.buildSplitDiffLines();
    f.buildUnifiedDiffLines();
    if (expandAll) { f.onAllExpand('split'); f.onAllExpand('unified'); }
    return f;
  }, [oldText, newText, name, lang, hl, theme, expandAll]);

  useEffect(() => { selected.current = undefined; }, [diffFile, split, wrap]); // the view drops its selection then too

  const select = (r?: Range) => {
    selected.current = r;
    view.current?.setPreselectedLines({ old: r?.side === 'left' ? [r.start, r.end] : [], new: r?.side === 'right' ? [r.start, r.end] : [] });
  };
  // Selecting works like GitHub: drag from + to comment on release, or select line numbers (drag, or click and Shift-click) and then click +.
  const onMouseDown = (e: ReactMouseEvent) => {
    if (!onAdd || e.button !== 0 || !(e.target instanceof Element)) return;
    const row = e.target.closest('tr');
    const plus = e.target.closest<HTMLElement>('[data-add-widget]');
    if (plus) {
      // The view would open the composer right here; start a selection on this line instead.
      e.stopPropagation();
      e.preventDefault();
      fromPlus.current = true;
      row?.querySelector(`.diff-line-${plus.dataset.addWidget}-num, .diff-line-num`)?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      return;
    }
    const cell = e.target.closest('.diff-line-num, .diff-line-old-num, .diff-line-new-num');
    if (!cell || !e.nativeEvent.isTrusted) return;
    fromPlus.current = false;
    const from = selected.current;
    if (!e.shiftKey || !from) return;
    const key = from.side === 'left' ? 'old' : 'new';
    const line = Number((cell.matches(`.diff-line-${key}-num`) ? cell.querySelector('[data-line-num]')?.getAttribute('data-line-num')
      : cell.querySelector(`[data-line-${key}-num]`)?.getAttribute(`data-line-${key}-num`)) ?? 0);
    if (!line) return; // the other side: starts a new selection
    e.stopPropagation();
    e.preventDefault();
    select({ side: from.side, start: Math.min(from.start, line), end: Math.max(from.start, line) });
  };
  const onSelected = ({ range }: MultiSelectResult) => {
    let r: Range = { side: range.side === 'old' ? 'left' : 'right', start: range.startLineNumber, end: range.endLineNumber };
    const prev = selected.current;
    // A plain click on + inside the selected lines comments on all of them.
    if (fromPlus.current && r.start === r.end && prev?.side === r.side && prev.start <= r.start && r.end <= prev.end) r = prev;
    selected.current = r;
    if (!fromPlus.current) return;
    fromPlus.current = false;
    setPicked(r);
    openAt.current?.({ side: r.side === 'left' ? SplitSide.old : SplitSide.new, lineNumber: r.end });
    queueMicrotask(() => select(r)); // after the view has marked only the clicked line
  };

  const extendData = useMemo(() => ({
    oldFile: Object.fromEntries([...items.left].map(([line, data]) => [line, { data }])),
    newFile: Object.fromEntries([...items.right].map(([line, data]) => [line, { data }])),
  }), [items]);

  return (
    <div onMouseDownCapture={onMouseDown}
      // The unified view only follows a drag over the line numbers; let it follow over the code too.
      onMouseOver={(e) => { if (e.buttons === 1 && e.target instanceof Element) e.target.closest('.diff-line-content')?.closest('tr')?.querySelector('.diff-line-num')?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); }}>
    <DiffViewWithMultiSelect<LineItems>
      ref={view}
      onCreateUseWidgetHook={(hook) => { openAt.current = hook.getReadonlyState().setWidget; }}
      onMultiSelectComplete={onSelected}
      key={diffFile.getId()} // line selection keeps the diff it was mounted with
      enableMultiSelect={!!onAdd}
      diffFile={diffFile}
      diffViewMode={split ? DiffModeEnum.Split : DiffModeEnum.Unified}
      diffViewWrap={wrap}
      diffViewTheme={theme}
      diffViewHighlight={!!hl}
      registerHighlighter={hl}
      diffViewFontSize={13}
      diffViewAddWidget={!!onAdd}
      extendData={extendData}
      // Called for both halves of a split row; only the side the comment belongs to has data.
      renderExtendLine={({ data }) => data && renderItems(data)}
      renderWidgetLine={({ onClose }) => picked && (
        <div className="inline-comments">
          {picked.end > picked.start && <div className="muted">Lines {lineSpan(picked.start, picked.end)}</div>}
          <Composer suggestion={suggest && picked.side === 'right' ? newText.split('\n').slice(picked.start - 1, picked.end).join('\n') : undefined} onCancel={() => { select(); onClose(); }}
            onSave={(text) => { onAdd?.(picked.side, picked.start, picked.end, text); select(); onClose(); }} />
        </div>
      )}
    />
    </div>
  );
}
