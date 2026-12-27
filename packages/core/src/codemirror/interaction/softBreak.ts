/**
 * Shift-Enter: a line break in the block, written outside the markers of
 * styled text it stands at the edge of. Indenting the new line is
 * CodeMirror's.
 */

import { insertNewlineAndIndent } from "@codemirror/commands";
import { EditorSelection, type EditorState, type Text, type Transaction } from "@codemirror/state";
import type { Command } from "@codemirror/view";

import { headingTextEnd, lineStructure } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { breakStyled } from "../inline/break";
import { withItemsKept } from "../structure/listNumbersAfter";
import { wholeLinesEnd } from "./selectedText";
import { lineBreakSite } from "./lineBreak";

export const softBreak: Command = (view) => {
  const { state } = view;
  const { main, ranges } = state.selection;
  if (ranges.length > 1 || !markersHidden(state)) return false;
  const structure = lineStructure(state, state.doc.lineAt(main.from));
  if (structure.inCode) return false;
  const from = lineBreakSite(state, main.from);
  const to = main.empty ? from : Math.max(from, lineBreakSite(state, wholeLinesEnd(state)));
  // A heading is one line: what follows it is a block of its own.
  const heading = Boolean(structure.heading ?? structure.headingInItem);
  const cut = breakStyled(state, from, to, heading);
  const lastLine = state.doc.lineAt(to);
  const textEndsAt = heading ? headingTextEnd(state, lastLine, to) : lastLine.to;
  const changes = state.changes([
    { from: cut.from, to: heading ? Math.min(cut.to, textEndsAt) : cut.to, insert: cut.before + cut.after },
    ...(heading ? [{ from: textEndsAt, to: lastLine.to }] : []),
  ]);
  const marked = state.update({ changes, selection: EditorSelection.cursor(changes.mapPos(cut.from, -1) + cut.before.length) });
  const broken = breakAtCaret(marked.state);
  if (!broken) return false;
  const edit = { changes: changes.compose(marked.state.changes(broken)), selection: EditorSelection.cursor(broken.from + broken.insert.length + cut.caret) };
  view.dispatch({
    ...(withItemsKept(state.update({ ...edit, filter: false })) ?? edit),
    userEvent: "input",
    scrollIntoView: true,
  });
  return true;
};

interface Break {
  from: number;
  to: number;
  insert: Text;
}

const BRACKETS: ReadonlySet<string> = new Set(["()", "[]", "{}"]);

/** The break and the indent CodeMirror puts at the caret. What the rules for
 *  edits add to it elsewhere is for a note without the selection, which no one
 *  sees: they are asked again of the whole edit. */
function breakAtCaret(state: EditorState): Break | null {
  const { head } = state.selection.main;
  // Between brackets CodeMirror makes two breaks, as code has them. With a
  // letter in front of the caret it stands in text.
  if (BRACKETS.has(state.sliceDoc(head - 1, head + 1))) {
    const own = breakAtCaret(state.update({ changes: { from: head, insert: "x" }, selection: { anchor: head + 1 }, filter: false }).state);
    return own && { from: own.from - 1, to: own.to - 1, insert: own.insert };
  }
  let own: Break | null = null;
  const dispatch = ({ changes }: Transaction) => changes.iterChanges((from, to, _fromB, _toB, insert) => void (from <= head && head <= to && (own = { from, to, insert })));
  insertNewlineAndIndent({ state, dispatch });
  return own;
}
