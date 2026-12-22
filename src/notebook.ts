// Jupyter notebooks: parse cells, map each source line to its line in the raw .ipynb JSON
// (Azure DevOps anchors comments to raw lines), and pair old/new cells for a cell-by-cell diff.

export type Output = {
  output_type: string;
  name?: string;
  text?: string | string[];
  data?: Record<string, string | string[]>;
  traceback?: string[];
  ename?: string;
  evalue?: string;
};
export type Cell = {
  type: string;
  id?: string;
  source: string;
  /** Raw .ipynb line (1-based) of each source line. */
  rawLines: number[];
  outputs: Output[];
  execCount?: number | null;
};
export type Notebook = { cells: Cell[]; lang: string };

/** Null when the text is not a notebook; an empty notebook for an empty side (added or deleted file). */
export function parseNotebook(raw: string): Notebook | null {
  if (!raw.trim()) return { cells: [], lang: 'python' };
  let nb;
  try { nb = JSON.parse(raw); } catch { return null; }
  if (!Array.isArray(nb?.cells)) return null;

  const lines = raw.split('\n');
  let cursor = 0;
  const cells: Cell[] = nb.cells.map((c: Record<string, unknown>) => {
    const parts: string[] = Array.isArray(c.source) ? c.source : String(c.source ?? '').split(/(?<=\n)/);
    // Jupyter writes "source": [ with one JSON line per source line, after the cell's outputs.
    const at = lines.findIndex((l, i) => i >= cursor && /^\s*"source":/.test(l));
    const oneLinePerPart = at >= 0 && Array.isArray(c.source) && /\[\s*$/.test(lines[at])
      && parts.every((_, k) => lines[at + 1 + k]?.trimStart().startsWith('"'));
    if (at >= 0) cursor = at + 1 + (oneLinePerPart ? parts.length : 0);
    return {
      type: String(c.cell_type),
      id: typeof c.id === 'string' ? c.id : undefined,
      source: parts.map((p) => p.replace(/\r?\n$/, '')).join('\n'),
      // Minified or single-string sources cannot be mapped per line; anchor them to the "source" line.
      rawLines: parts.map((_, k) => (oneLinePerPart ? at + 2 + k : at + 1 || 1)),
      outputs: Array.isArray(c.outputs) ? c.outputs : [],
      execCount: c.execution_count as number | null | undefined,
    };
  });
  const lang = nb.metadata?.language_info?.name ?? nb.metadata?.kernelspec?.language ?? 'python';
  return { cells, lang };
}

export type CellStatus = 'added' | 'removed' | 'modified' | 'unchanged';
export type CellPair = { old?: Cell; new?: Cell; status: CellStatus; outputsChanged: boolean };

const key = (c: Cell) => c.id ?? `${c.type}\0${c.source}`;
const sameOutputs = (a: Cell, b: Cell) => JSON.stringify(a.outputs) === JSON.stringify(b.outputs);

function pair(a: Cell, b: Cell): CellPair {
  const outputsChanged = !sameOutputs(a, b);
  return { old: a, new: b, outputsChanged, status: a.source === b.source && !outputsChanged ? 'unchanged' : 'modified' };
}

/** Cells matched by id (or by identical source when ids are missing); unmatched cells between matches are paired in order. */
export function diffCells(a: Cell[], b: Cell[]): CellPair[] {
  const n = a.length, m = b.length;
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      lcs[i][j] = key(a[i]) === key(b[j]) ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);

  const out: CellPair[] = [];
  let runA: Cell[] = [], runB: Cell[] = [];
  const flush = () => {
    const added: CellPair[] = [];
    for (let k = 0; k < Math.max(runA.length, runB.length); k++) {
      const x = runA[k], y = runB[k];
      // Different ids are different cells; only id-less cells of the same type count as edits of each other.
      if (x && y && x.type === y.type && !(x.id && y.id)) out.push(pair(x, y));
      else {
        if (x) out.push({ old: x, status: 'removed', outputsChanged: false });
        if (y) added.push({ new: y, status: 'added', outputsChanged: false });
      }
    }
    out.push(...added);
    runA = []; runB = [];
  };
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (key(a[i]) === key(b[j])) { flush(); out.push(pair(a[i++], b[j++])); }
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) runA.push(a[i++]);
    else runB.push(b[j++]);
  }
  runA.push(...a.slice(i));
  runB.push(...b.slice(j));
  flush();
  return out;
}

/** Raw .ipynb line → position inside a cell, per side, for placing comments. */
export function rawLineIndex(pairs: CellPair[]) {
  const index = { old: new Map<number, { cell: number; line: number }>(), new: new Map<number, { cell: number; line: number }>() };
  pairs.forEach((p, cell) => {
    for (const side of ['old', 'new'] as const)
      p[side]?.rawLines.forEach((raw, k) => { if (!index[side].has(raw)) index[side].set(raw, { cell, line: k + 1 }); });
  });
  return index;
}
