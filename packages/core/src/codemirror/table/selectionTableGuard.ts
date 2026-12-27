/**
 * The table wall for deleting a selection. A selection across lines joins
 * what stands before it to what stands after it, which can put text onto a
 * table's row or in front of its header, or cut a table apart.
 */

import type { EditorState, Line } from "@codemirror/state";

import { closingGapBreaksTable, joinedReadsAsRow, tableEndingOn, tableStartingOn, tableUnder, textFrom } from "./tableJoinGuard";
import { tableField } from "./tableField";

type Range = { from: number; to: number };

/** The drawn table whose source holds `pos` strictly inside it. */
function tableAround(state: EditorState, pos: number): Range | null {
  let found: Range | null = null;
  state.field(tableField, false)?.between(pos, pos, (from, to) => {
    if (from < pos && pos < to) found = { from, to };
  });
  return found;
}

/** `pos` ends a row of `table` below its delimiter row, so what follows it
 *  is whole rows. */
function endsBodyRow(state: EditorState, table: Range, pos: number): boolean {
  const line = state.doc.lineAt(pos);
  return pos === line.to && line.number >= state.doc.lineAt(table.from).number + 2;
}

/** Text before `from` on its line, past the line's block prefix. */
function keepsText(state: EditorState, line: Line, from: number): boolean {
  return state.sliceDoc(Math.min(textFrom(state, line), from), from).trim() !== "";
}

/** The selection cuts into a table from outside, or out of one other than
 *  at the end of a row with nothing brought up after it. */
function cutsTable(state: EditorState, from: number, to: number, bringsText: boolean): boolean {
  const start = tableAround(state, from);
  const end = tableAround(state, to);
  if (start && end && start.from === end.from) return false;
  if (end) return true;
  return start !== null && (bringsText || !endsBodyRow(state, start, from));
}

/** Whether a line break in place of `from`–`to` would leave a part of a table. */
export const breakCutsTable = (state: EditorState, from: number, to: number): boolean => from < to && cutsTable(state, from, to, false);

/** Text brought up to a header, or a container prefix that takes it in:
 *  the prefix the header ends up with is not the one it had. Without one,
 *  the line above the selection must let a table stand under it. */
function reachesHeader(state: EditorState, upper: Line, lower: Line, from: number, to: number, header: Range): boolean {
  const prefix = state.sliceDoc(upper.from, from) + state.sliceDoc(to, header.from);
  if (prefix !== state.sliceDoc(lower.from, header.from)) return true;
  return upper.number > 1 && closingGapBreaksTable(state, state.doc.line(upper.number - 1), header);
}

/**
 * Deleting `from`–`to` across lines would cut a table apart, join text onto
 * a table's last row, stand it under the table as a row, or bring text, or
 * a block that takes it in, up to a header.
 */
export function selectionBreaksTable(state: EditorState, from: number, to: number): boolean {
  const upper = state.doc.lineAt(from);
  const lower = state.doc.lineAt(to);
  if (upper.number === lower.number) return false;
  const bringsText = state.sliceDoc(to, lower.to).trim() !== "";
  if (cutsTable(state, from, to, bringsText)) return true;
  const under = tableUnder(state, upper);
  if (under && bringsText) {
    if (tableEndingOn(state, upper)) return true;
    if (joinedReadsAsRow(state, lower, to > lower.from)) return true;
  }
  const header = tableStartingOn(state, lower);
  if (header && to <= header.from) return reachesHeader(state, upper, lower, from, to, header);
  const below = !bringsText && lower.number < state.doc.lines ? tableStartingOn(state, state.doc.line(lower.number + 1)) : null;
  return below !== null && keepsText(state, upper, from) && closingGapBreaksTable(state, upper, below);
}
