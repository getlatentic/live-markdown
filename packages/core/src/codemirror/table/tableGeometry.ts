import { type EditorState } from "@codemirror/state";

import { readTable, type TableModel } from "./tableModel";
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
  const model = node && readTable(state, node);
  return model && pos >= model.from && pos <= model.to ? model : null;
}

/** The source of the cell that `pos` is in. */
export function cellAround(state: EditorState, pos: number): { from: number; to: number } | null {
  const model = modelAt(state, pos);
  const cells = model ? [model.data.header, ...model.data.rows].flat() : [];
  return cells.find((cell) => cell.from <= pos && pos <= cell.to) ?? null;
}

/** The tables that have some of the text from `from` to `to`. */
export function tablesIn(state: EditorState, from: number, to: number): TableModel[] {
  const found: TableModel[] = [];
  treeAt(state, to).iterate({
    from,
    to,
    enter: (node) => {
      if (node.name !== "Table") return true;
      const model = node.from < to && node.to > from ? readTable(state, node.node as unknown as LezerNode) : null;
      if (model) found.push(model);
      return false;
    },
  });
  return found;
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
      rows.push(geometryOf(state, child));
    }
  }
  return rows;
}

/** Absolute positions of the pipes in `line`, a line of a table: the ones
 *  the parser counts as cell boundaries, so an escaped pipe is not one. The
 *  table is found from the row's first pipe: an indent, a `> ` or a list
 *  marker may stand before the row on its line. */
export function pipes(state: EditorState, line: { from: number; to: number }): number[] {
  const firstPipe = state.sliceDoc(line.from, line.to).indexOf("|");
  if (firstPipe === -1) return [];
  const row = rowsAt(state, line.from + firstPipe)?.find((r) => r.from >= line.from && r.to <= line.to);
  if (!row) return [];
  const bounds = row.cells.flatMap((cell, i) => [i === 0 && row.leading ? cell.from - 1 : null, i < row.cells.length - 1 || row.trailing ? cell.to : null]);
  return bounds.filter((p): p is number => p !== null);
}

/** The 0-based column `pos` sits in, in the table row it is on. */
export function columnAt(state: EditorState, pos: number): number {
  return columnOf(rowsAt(state, pos) ?? [], pos);
}

/** The 0-based column of `pos` among `rows`, in the row it is on. */
export function columnOf(rows: readonly TableRowGeometry[], pos: number): number {
  const row = rows.find((r) => pos >= r.from && pos <= r.to);
  if (!row) return 0;
  const index = row.cells.findIndex((cell) => pos <= cell.to);
  return index === -1 ? row.cells.length - 1 : index;
}
