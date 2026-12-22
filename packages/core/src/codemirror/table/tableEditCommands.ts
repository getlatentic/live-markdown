import { type ChangeSpec, type EditorState } from "@codemirror/state";

import { type TableModel } from "./tableModel";
import { columnOf, modelAt, rowsAt, type TableRowGeometry } from "./tableGeometry";

/**
 * Structural table edits — add/remove rows (columns land next) — as pure
 * `ChangeSpec` builders computed from the Lezer tree, never from the rendered
 * DOM. Each takes the document position the action targets (a cell the cursor or
 * a control sits in) and returns the change, or null when `pos` isn't in a table.
 * The rebuilt table widget re-renders from the new source, so there's nothing to
 * keep in sync.
 */

/** An empty body row with `columns` cells: `|  |  | … |`. */
function emptyRow(columns: number): string {
  return "|" + "  |".repeat(columns);
}

/** The header + delimiter lines of `model` (the delimiter is the line after the
 *  header). */
function frame(state: EditorState, model: TableModel) {
  const header = state.doc.lineAt(model.from);
  return { header, delimiter: state.doc.lineAt(header.to + 1) };
}

/**
 * Insert an empty row below the row at `pos`. From the header or delimiter the
 * new row becomes the first body row (right after the delimiter).
 */
export function addRowBelow(state: EditorState, pos: number): ChangeSpec | null {
  const model = modelAt(state, pos);
  if (!model) return null;
  const { delimiter } = frame(state, model);
  const current = state.doc.lineAt(pos);
  const after = current.from <= delimiter.from ? delimiter : current;
  return { from: after.to, insert: "\n" + emptyRow(model.data.header.length) };
}

/**
 * Insert an empty row above the body row at `pos`. From the header or delimiter
 * it inserts as the first body row.
 */
export function addRowAbove(state: EditorState, pos: number): ChangeSpec | null {
  const model = modelAt(state, pos);
  if (!model) return null;
  const { delimiter } = frame(state, model);
  const current = state.doc.lineAt(pos);
  const row = emptyRow(model.data.header.length);
  if (current.from <= delimiter.from) {
    return { from: delimiter.to, insert: "\n" + row };
  }
  return { from: current.from, insert: row + "\n" };
}

/**
 * Delete the body row at `pos`. A no-op on the header or delimiter (those define
 * the table); deleting the last body row is allowed and leaves an empty-bodied
 * table.
 */
export function deleteRow(state: EditorState, pos: number): ChangeSpec | null {
  const model = modelAt(state, pos);
  if (!model) return null;
  const { delimiter } = frame(state, model);
  const current = state.doc.lineAt(pos);
  if (current.from <= delimiter.from) return null;
  // Take the line and the newline that precedes it, joining its neighbours.
  return { from: current.from - 1, to: current.to };
}

/** An empty cell for `row`: `---` in the delimiter row, blank elsewhere. */
function newCell(row: TableRowGeometry): string {
  return row.delimiter ? " --- " : "  ";
}

/** Insert `cell` so it becomes column `col` of `row`. A new first or last
 *  cell brings the outer pipe it needs: `a | b` takes a third column as
 *  `a | b |  |`, since `a | b |` is still two. */
function insertCell(row: TableRowGeometry, col: number, cell: string): ChangeSpec {
  if (col < row.cells.length) {
    const at = row.cells[col];
    return col === 0 && !row.leading ? { from: row.from, insert: `|${cell}| ` } : { from: at.from, insert: `${cell}|` };
  }
  return row.trailing ? { from: row.to, insert: `${cell}|` } : { from: row.to, insert: ` |${cell}|` };
}

/** Insert an empty column at `col`, in every row. */
function insertColumn(state: EditorState, pos: number, offset: 0 | 1): ChangeSpec | null {
  const rows = rowsAt(state, pos);
  if (!rows) return null;
  const col = columnOf(rows, pos) + offset;
  return rows.map((row) => insertCell(row, Math.min(col, row.cells.length), newCell(row)));
}

/** Insert an empty column to the right of the cursor's column. */
export function addColumnAfter(state: EditorState, pos: number): ChangeSpec | null {
  return insertColumn(state, pos, 1);
}

/** Insert an empty column to the left of the cursor's column. */
export function addColumnBefore(state: EditorState, pos: number): ChangeSpec | null {
  return insertColumn(state, pos, 0);
}

/** Remove column `col` of `row` with one of the pipes beside it, keeping the
 *  line a row of the table. One cell is a row only between two pipes, as GFM
 *  reads it: an empty line, or a lone pipe, ends the table. So a row's only
 *  cell is rewritten as `| |`, and a two-cell row as `|cell|`. */
function removeCell(state: EditorState, row: TableRowGeometry, col: number): ChangeSpec {
  const cell = row.cells[col];
  if (row.cells.length === 1) return { from: row.from, to: row.to, insert: "| |" };
  if (row.cells.length === 2) {
    const kept = row.cells[1 - col];
    return { from: row.from, to: row.to, insert: `|${state.sliceDoc(kept.from, kept.to)}|` };
  }
  const last = col === row.cells.length - 1;
  return last && !row.trailing ? { from: cell.from - 1, to: cell.to } : { from: cell.from, to: cell.to + 1 };
}

/** Delete the cursor's column from every row. No-op on a single-column table. */
export function deleteColumn(state: EditorState, pos: number): ChangeSpec | null {
  const model = modelAt(state, pos);
  const rows = rowsAt(state, pos);
  if (!model || !rows || model.data.header.length <= 1) return null;
  const col = columnOf(rows, pos);
  return rows.flatMap((row) => (col < row.cells.length ? [removeCell(state, row, col)] : []));
}

/** Remove the whole table at `pos` (its source lines and the line break after
 *  them); the surrounding prose is untouched. */
export function deleteTable(state: EditorState, pos: number): ChangeSpec | null {
  const model = modelAt(state, pos);
  if (!model) return null;
  return { from: model.from, to: Math.min(state.doc.length, model.to + 1) };
}
