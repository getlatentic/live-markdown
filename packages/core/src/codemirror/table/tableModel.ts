/**
 * Turns a Lezer `Table` node into the per-table row/column models the widget
 * renders. Reading the parsed tree (not re-splitting the source on `|`) keeps
 * the model aligned with Lezer's boundaries:
 *
 *   - Escaped pipes (`x \| y`) stay inside one `TableCell`.
 *   - Cell inline markdown (`**b**`, `` `c` ``, links) renders via the cell's
 *     inline child nodes (see {@link renderInlineCell}).
 *   - Trailing prose Lezer folds into the table (no blank-line gap) carries no
 *     `TableDelimiter`, so it's dropped rather than rendered as a junk row.
 *   - Only the line right after the header is the delimiter row. A later
 *     line of dashes is an ordinary body row, as GFM (and the export) read it.
 */

import { type EditorState } from "@codemirror/state";

import { renderInlineCell } from "./tableInline";

type SyntaxNodeLike = {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly firstChild: SyntaxNodeLike | null;
  readonly nextSibling: SyntaxNodeLike | null;
};

export interface TableCellData {
  /** Inline-rendered HTML (sanitised at render time). */
  html: string;
  /** The cell's content range in the document — the span a cell editor edits. */
  from: number;
  to: number;
}

export interface TableData {
  header: TableCellData[];
  rows: TableCellData[][];
  alignments: Array<"left" | "right" | "center" | null>;
}

/** One rendered table plus the document range its source occupies. */
export interface TableModel {
  data: TableData;
  from: number;
  to: number;
}

function alignmentFor(spec: string): "left" | "right" | "center" | null {
  const t = spec.trim();
  if (!t) return null;
  const left = t.startsWith(":");
  const right = t.endsWith(":");
  if (left && right) return "center";
  if (right) return "right";
  if (left) return "left";
  return null;
}

/**
 * A row's cells in document order, including empty ones. Lezer emits a
 * `TableCell` only for non-empty cells, so an empty cell shows up as two
 * adjacent `TableDelimiter` pipes with nothing between — reconstruct those as
 * empty cells (range = the gap) so blank or freshly inserted rows and columns
 * still render and stay editable. Walking the pipe/cell nodes (rather than
 * splitting on `|`) keeps an escaped pipe (`x \| y`) inside its one cell.
 */
function cells(state: EditorState, row: SyntaxNodeLike): TableCellData[] {
  const out: TableCellData[] = [];
  let lastPipeTo: number | null = null;
  let sawCell = false;
  for (let child = row.firstChild; child; child = child.nextSibling) {
    if (child.name === "TableCell") {
      out.push({ html: renderInlineCell(state, child), from: child.from, to: child.to });
      sawCell = true;
    } else if (child.name === "TableDelimiter") {
      if (lastPipeTo !== null && !sawCell) {
        out.push({ html: "", from: lastPipeTo, to: child.from });
      }
      lastPipeTo = child.to;
      sawCell = false;
    }
  }
  return out;
}

/** A row written with at least one `|`. A line written without one is a
 *  row as GFM reads it, but after the table's last row with pipes it is
 *  the line being typed under the table, and stays text. */
function hasPipe(row: SyntaxNodeLike): boolean {
  for (let child = row.firstChild; child; child = child.nextSibling) {
    if (child.name === "TableDelimiter") return true;
  }
  return false;
}

function alignmentsFrom(state: EditorState, delimiterLine: SyntaxNodeLike): string[] {
  return state
    .sliceDoc(delimiterLine.from, delimiterLine.to)
    .replace(/^\s*\|/, "")
    .replace(/\|\s*$/, "")
    .split("|")
    .map((s) => s.trim());
}

/** The table a Lezer `Table` node holds, as a list of at most one: a node
 *  holds one table. Kept for callers of the published API; `readTable` is
 *  the same without the list. */
export function parseTableNode(state: EditorState, table: SyntaxNodeLike): TableModel[] {
  const model = readTable(state, table);
  return model ? [model] : [];
}

/** The table a Lezer `Table` node holds: its header, its alignments and its
 *  body rows. Null when the node has no header or delimiter row. */
export function readTable(state: EditorState, table: SyntaxNodeLike): TableModel | null {
  let header: SyntaxNodeLike | null = null;
  let delimiter: SyntaxNodeLike | null = null;
  const rows: TableCellData[][] = [];
  // Rows without pipes, kept until a row with pipes comes after them.
  const pending: SyntaxNodeLike[] = [];
  let to = 0;
  for (let child = table.firstChild; child; child = child.nextSibling) {
    if (child.name === "TableHeader") header = child;
    else if (child.name === "TableDelimiter") delimiter = child;
    else if (child.name === "TableRow") {
      pending.push(child);
      if (!hasPipe(child)) continue;
      for (const row of pending) rows.push(cells(state, row));
      pending.length = 0;
      to = child.to;
    }
  }
  if (!header || !delimiter) return null;
  return {
    data: {
      header: cells(state, header),
      rows,
      alignments: alignmentsFrom(state, delimiter).map(alignmentFor),
    },
    from: header.from,
    to: Math.max(to, delimiter.to),
  };
}
