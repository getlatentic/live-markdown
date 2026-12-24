/**
 * A blank line in code that is in a quote or a list item. Joining the line
 * below onto it would leave that line without the marks and indent that keep
 * it in the block, so the blank line goes whole instead.
 */

import { EditorSelection, type EditorState, type Line } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { afterQuoteMarks, blockPrefixEnd, lineStructure } from "../core/lineStructure";

function isBlankInContainer(state: EditorState, line: Line): boolean {
  const { list, quoteTo } = lineStructure(state, line);
  if (list) return false; // An empty item's own line: its marker stays.
  const from = Math.max(blockPrefixEnd(state, line), quoteTo === null ? line.from : afterQuoteMarks(line));
  return state.sliceDoc(from, line.to).trim() === "";
}

/** Take the blank line `above` a line of code in a container. False where the
 *  lines are not such a pair. Going forward the caret ends at the code;
 *  going backward it is already there. */
export function takeBlankLineAboveCode(view: EditorView, above: Line, code: Line, direction: "forward" | "backward"): boolean {
  const { state } = view;
  const codeFrom = blockPrefixEnd(state, code);
  if (codeFrom === code.from || !lineStructure(state, code).inCode || !isBlankInContainer(state, above)) return false;
  const changes = state.changes({ from: above.from, to: code.from });
  const caret = direction === "forward" ? codeFrom : state.selection.main.head;
  view.dispatch({ changes, selection: EditorSelection.cursor(changes.mapPos(caret)), userEvent: `delete.${direction}`, scrollIntoView: true });
  return true;
}
