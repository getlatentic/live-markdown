/**
 * Shift-Enter: a line break in the block, written outside the markers of
 * styled text it stands at the edge of. Indenting the new line is
 * CodeMirror's.
 */

import { insertNewlineAndIndent } from "@codemirror/commands";
import { EditorSelection, type Transaction } from "@codemirror/state";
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
  let broken: Transaction | null = null;
  insertNewlineAndIndent({ state: marked.state, dispatch: (tr) => (broken = tr) });
  if (!broken) return false;
  const { changes: breaking, newSelection } = broken as Transaction;
  const edit = { changes: changes.compose(breaking), selection: EditorSelection.cursor(newSelection.main.head + cut.caret) };
  view.dispatch({
    ...(withItemsKept(state.update({ ...edit, filter: false })) ?? edit),
    userEvent: "input",
    scrollIntoView: true,
  });
  return true;
};
