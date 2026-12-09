/**
 * A table wall for deletion. A line joined onto a table's last row, or onto
 * an empty quote line under it, reads as more of that row, and a table's
 * header joined onto a line of text is no longer a table. Backspace and
 * Delete ask these before joining two lines.
 */

import type { EditorState, Line } from "@codemirror/state";

import { blockPrefixEnd } from "../core/lineStructure";
import { tableField } from "./tableField";

type Range = { from: number; to: number };

/** The drawn table on `line` that `test` accepts. */
function drawnTable(state: EditorState, line: Line, test: (from: number, to: number) => boolean): Range | null {
  let found: Range | null = null;
  state.field(tableField, false)?.between(line.from, line.to, (from, to) => {
    if (test(from, to)) {
      found = { from, to };
      return false;
    }
  });
  return found;
}

/** The line holds text past its quote marks and indent. */
export const hasText = (state: EditorState, line: Line): boolean => state.sliceDoc(blockPrefixEnd(state, line), line.to).trim() !== "";

/** How many quote marks open the line. */
const quoteDepth = (text: string): number => (/^[ \t>]*/.exec(text)![0].match(/>/g) ?? []).length;

/** The table text joined onto `line` would stand directly under: one
 *  ending on it, or on the line above it when it holds only the quote
 *  marks of the table's own quote. */
export function tableUnder(state: EditorState, line: Line): Range | null {
  const ends = (at: Line) => drawnTable(state, at, (_from, to) => to === at.to);
  const own = ends(line);
  if (own || line.number === 1 || !/^[ \t>]*$/.test(line.text) || quoteDepth(line.text) === 0) return own;
  const above = state.doc.line(line.number - 1);
  return quoteDepth(above.text) === quoteDepth(line.text) ? ends(above) : null;
}

/** Joining `lower` onto `upper` would merge a table's header with text. */
export function joinsHeader(state: EditorState, upper: Line, lower: Line): boolean {
  const textFrom = lower.from + /^[ \t>]*/.exec(lower.text)![0].length;
  const starts = drawnTable(state, lower, (from) => from === textFrom);
  return starts !== null && hasText(state, upper);
}

/** A drawn table's source starts at `pos`. */
export function startsTable(state: EditorState, pos: number): boolean {
  return drawnTable(state, state.doc.lineAt(pos), (from) => from === pos) !== null;
}
