import { type EditorState } from "@codemirror/state";

import { type SourceRange } from "../../types";
import { byteRangeOf } from "../byteOffset";
import { columnOf, modelAt, rowsAt, type TableRowGeometry } from "./tableGeometry";

/**
 * Pull a table row or column out as a self-contained markdown table fragment,
 * paired with the source range it came from. Drives the table context menu's
 * "Ask the assistant about this row/column": the fragment is the quoted excerpt
 * the assistant sees, the range anchors the chat's source chip.
 */
export interface TableExcerpt {
  text: string;
  range: SourceRange;
}

/** Source text of column `col` of `row`, trimmed; empty string when the row
 *  has no such cell. */
function cellText(state: EditorState, row: TableRowGeometry, col: number): string {
  const cell = row.cells[col];
  return cell ? state.sliceDoc(cell.from, cell.to).trim() : "";
}

/**
 * The row at `pos` as a standalone table — the header and delimiter lines plus
 * this row, verbatim — so the assistant receives valid, self-describing markdown.
 * Right-clicking the header row yields just the header. Range = the clicked row's
 * line. Null when `pos` isn't in a table.
 */
export function rowExcerptAt(state: EditorState, pos: number): TableExcerpt | null {
  const model = modelAt(state, pos);
  if (!model) return null;
  const header = state.doc.lineAt(model.from);
  const row = state.doc.lineAt(pos);
  const lines =
    row.from <= header.to
      ? [header.text]
      : [header.text, state.doc.line(header.number + 1).text, row.text];
  return { text: lines.join("\n"), range: byteRangeOf(state, row.from, row.to) };
}

/**
 * The column at `pos` as a one-column table — its header cell, a delimiter, and
 * the cell from every body row. Range = the whole table (a column's source is
 * non-contiguous, so the chip anchors to the table). Null when `pos` isn't in a
 * table.
 */
export function columnExcerptAt(state: EditorState, pos: number): TableExcerpt | null {
  const model = modelAt(state, pos);
  const rows = rowsAt(state, pos);
  if (!model || !rows) return null;
  const col = columnOf(rows, pos);
  const [header, , ...body] = rows;
  const lines = [`| ${cellText(state, header, col)} |`, "| --- |"];
  for (const row of body) lines.push(`| ${cellText(state, row, col)} |`);
  return { text: lines.join("\n"), range: byteRangeOf(state, model.from, model.to) };
}
