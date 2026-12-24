import { DiffModeEnum, DiffView, SplitSide } from '@git-diff-view/react';
import { generateDiffFile } from '@git-diff-view/file';
import { getDiffViewHighlighter, type DiffHighlighter } from '@git-diff-view/shiki';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Thread } from './ado.ts';
import type { Theme } from './App.tsx';
import type { ThreadDraft } from './drafts.ts';
import { Composer } from './Threads.tsx';

let highlighter: Promise<DiffHighlighter> | undefined;

export type Side = 'left' | 'right';
export type LineItems = { threads: Thread[]; drafts: ThreadDraft[] };
export type SideItems = Record<Side, Map<number, LineItems>>;
export const emptyItems = (): SideItems => ({ left: new Map(), right: new Map() });
export function itemsAt(items: SideItems, side: Side, line: number) {
  let v = items[side].get(line);
  if (!v) items[side].set(line, (v = { threads: [], drafts: [] }));
  return v;
}
/** Comments hang under the last line they cover, like GitHub and Azure DevOps. */
export function anchorOf(x: Thread | ThreadDraft): { side: Side; line: number } | undefined {
  if (!('comments' in x)) return x.end ? { side: x.side ?? 'right', line: x.end } : undefined;
  const c = x.threadContext!;
  const right = (c.rightFileEnd ?? c.rightFileStart)?.line;
  const left = (c.leftFileEnd ?? c.leftFileStart)?.line;
  return right ? { side: 'right', line: right } : left ? { side: 'left', line: left } : undefined;
}

/** The adapter preloads ~35 languages; any other grammar shiki has (YAML, PowerShell, Razor…) is fetched the first time a file needs it. */
function useHighlighter(lang: string) {
  const [ready, setReady] = useState<{ hl: DiffHighlighter; lang: string }>();
  useEffect(() => {
    let live = true;
    (highlighter ??= getDiffViewHighlighter()).then(async (hl) => {
      const engine = hl.getHighlighterEngine()!;
      if (!engine.getLoadedLanguages().includes(lang)) await engine.loadLanguage(lang as never).catch(() => {}); // unknown to shiki: plain text
      if (live) setReady({ hl, lang });
    });
    return () => { live = false; };
  }, [lang]);
  return ready?.lang === lang ? ready.hl : undefined;
}

/** One highlighted diff with inline comments; used for whole files and for single notebook cells. */
/** `suggest` offers suggested changes on new-side lines; only when those lines are the real file's (not notebook cells). */
export function CodeDiff({ oldText, newText, name, lang, items, onAdd, renderItems, theme, split, wrap, expandAll, suggest }: {
  oldText: string; newText: string; name: string; lang: string; items: SideItems; onAdd?: (side: Side, line: number, text: string) => void;
  renderItems: (data: LineItems) => ReactNode; theme: Theme; split: boolean; wrap: boolean; expandAll?: boolean; suggest?: boolean;
}) {
  const hl = useHighlighter(lang);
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

  const extendData = useMemo(() => ({
    oldFile: Object.fromEntries([...items.left].map(([line, data]) => [line, { data }])),
    newFile: Object.fromEntries([...items.right].map(([line, data]) => [line, { data }])),
  }), [items]);

  return (
    <DiffView<LineItems>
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
      renderWidgetLine={({ side, lineNumber, onClose }) => (
        <div className="inline-comments">
          <Composer suggestion={suggest && side === SplitSide.new ? newText.split('\n')[lineNumber - 1] : undefined} onCancel={onClose} onSave={(text) => { onAdd?.(side === SplitSide.old ? 'left' : 'right', lineNumber, text); onClose(); }} />
        </div>
      )}
    />
  );
}
