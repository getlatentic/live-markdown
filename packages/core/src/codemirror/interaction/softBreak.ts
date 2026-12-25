/**
 * Shift-Enter: a line break in the block, written outside the markers of
 * styled text it stands at the edge of. Indenting the new line is
 * CodeMirror's.
 */

import { insertNewlineAndIndent } from "@codemirror/commands";
import { EditorSelection, type Transaction } from "@codemirror/state";
import type { Command } from "@codemirror/view";

import { lineStructure } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { lineBreakAt, lineBreakSite } from "./lineBreak";

export const softBreak: Command = (view) => {
  const { state } = view;
  const { main, ranges } = state.selection;
  if (ranges.length > 1 || !markersHidden(state)) return false;
  const structure = lineStructure(state, state.doc.lineAt(main.from));
  if (structure.inCode) return false;
  const from = lineBreakSite(state, main.from);
  const to = main.empty ? from : Math.max(from, lineBreakSite(state, main.to));
  // A heading is one line: what follows it is a block of its own.
  const cut = lineBreakAt(state, from, to, Boolean(structure.heading ?? structure.headingInItem));
  const marked = state.update({
    changes: { from: cut.from, to: cut.to, insert: cut.close + cut.open },
    selection: EditorSelection.cursor(cut.from + cut.close.length),
  });
  let broken: Transaction | null = null;
  insertNewlineAndIndent({ state: marked.state, dispatch: (tr) => (broken = tr) });
  if (!broken) return false;
  const { changes, newSelection } = broken as Transaction;
  view.dispatch({
    changes: marked.changes.compose(changes),
    selection: EditorSelection.cursor(newSelection.main.head + cut.open.length),
    userEvent: "input",
    scrollIntoView: true,
  });
  return true;
};
