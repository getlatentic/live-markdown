import { type EditorState } from "@codemirror/state";

import { parseTableNode, type TableModel } from "./tableModel";
import { treeAt } from "../core/treeAt";

/**
 * Position → table geometry: which table a document offset falls in, and the
 * rows and cells of its source. Shared by the structural edit commands and the
 * row/column excerpt builder — both reason about a table from a cell position,
 * so the geometry lives apart from either's specific job.
 *
 * Cell boundaries come from the syntax tree, never from splitting a line on
 * `|`: the parser decides which pipes are escaped (`a \| b` is one cell,
 * `a \\| b` is two) and whether a row has outer pipes at all (`a | b` is a
 * two-column row).
 */

/** Minimal Lezer node shape — `parseTableNode`'s, plus `parent` for walking up. */
export type LezerNode = {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly firstChild: LezerNode | null;
  readonly nextSibling: LezerNode | null;
  readonly parent: LezerNode | null;
};

/** One line of a table's source: the header, the delimiter row or a body row. */
export interface TableRowGeometry {
  from: number;
  to: number;
  delimiter: boolean;
  /** Whether the row starts / ends with a pipe. */
  leading: boolean;
  trailing: boolean;
  /** Each cell's span between its pipes (or the row's edge), spaces included. */
  cells: { from: number; to: number }[];
}

/** The `Table` node enclosing `pos`, or null. */
function tableNodeAt(state: EditorState, pos: number): LezerNode | null {
  // side +1: at a boundary, resolve the node that STARTS at `pos` (the table),
  // not the gap before it — so the table's own `from` (used for keyboard entry
  // and cell navigation) still finds it. Inside a cell this is unchanged.
  let node = treeAt(state, pos).resolveInner(pos, 1) as unknown as LezerNode | null;
  while (node && node.name !== "Table") node = node.parent;
  return node;
}

/** The table model whose source range encloses `pos`, or null. */
export function modelAt(state: EditorState, pos: number): TableModel | null {
  const node = tableNodeAt(state, pos);
  const model = node && parseTableNode(state, node);
  return model && pos >= model.from && pos <= model.to ? model : null;
}

/** The pipes of one row node: its `TableDelimiter` children, or for the
 *  delimiter row (one node of `|`, `-`, `:` and spaces) every `|` in it. */
function pipesOf(state: EditorState, row: LezerNode): number[] {
  if (row.name === "TableDelimiter") {
    const text = state.sliceDoc(row.from, row.to);
    const out: number[] = [];
    for (let i = text.indexOf("|"); i !== -1; i = text.indexOf("|", i + 1)) out.push(row.from + i);
    return out;
  }
  const out: number[] = [];
  for (let child = row.firstChild; child; child = child.nextSibling) {
    if (child.name === "TableDelimiter") out.push(child.from);
  }
  return out;
}

function geometryOf(state: EditorState, row: LezerNode): TableRowGeometry {
  const pipes = pipesOf(state, row);
  const leading = pipes[0] === row.from;
  const trailing = pipes.length > (leading ? 1 : 0) && pipes[pipes.length - 1] === row.to - 1;
  const inner = pipes.slice(leading ? 1 : 0, trailing ? pipes.length - 1 : pipes.length);
  const starts = [leading ? row.from + 1 : row.from, ...inner.map((p) => p + 1)];
  const ends = [...inner, trailing ? row.to - 1 : row.to];
  return {
    from: row.from,
    to: row.to,
    delimiter: row.name === "TableDelimiter",
    leading,
    trailing,
    cells: starts.map((from, i) => ({ from, to: ends[i] })),
  };
}

/** Every row of the table at `pos`, header and delimiter row included, in
 *  document order. Null when `pos` isn't in a table. */
export function rowsAt(state: EditorState, pos: number): TableRowGeometry[] | null {
  const model = modelAt(state, pos);
  const node = model && tableNodeAt(state, pos);
  if (!model || !node) return null;
  const rows: TableRowGeometry[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.to > model.to) break;
    if (child.name === "TableHeader" || child.name === "TableRow" || child.name === "TableDelimiter") {
      const row = geometryOf(state, child);
      if (row.delimiter || row.cells.length > 1 || row.leading || row.trailing) rows.push(row);
    }
  }
  return rows;
}

/** The 0-based column of `pos` in the row it is on. */
export function columnAt(rows: readonly TableRowGeometry[], pos: number): number {
  const row = rows.find((r) => pos >= r.from && pos <= r.to);
  if (!row) return 0;
  const index = row.cells.findIndex((cell) => pos <= cell.to);
  return index === -1 ? row.cells.length - 1 : index;
}
