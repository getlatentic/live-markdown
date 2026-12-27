/**
 * Text from an input method, as Japanese or an accent typed as two keys. It
 * is in the page before the editor sees it, and no rule may move it while it
 * is composed. So the place for it is made ready when it starts: what is
 * selected leaves as the Delete key takes it, and beside a drawn block a line
 * of its own opens.
 */

import { EditorView } from "@codemirror/view";

import { markersHidden } from "../core/markersHidden";
import { besideBlock } from "./blockEdgeTyping";
import { visibleDeleteForward } from "./deleteNormalizer";
import { withoutLastBreak } from "./selectedText";

const EVENT = "input.type.compose";

/** Makes of the note what a letter typed at the caret would, but for the
 *  letter: a line of its own beside a drawn block, and the lines under it as
 *  they read with text above them. */
function openLine(view: EditorView): void {
  const { state } = view;
  const typed = state.update({ ...(besideBlock(state, state.selection.main.head, "x") ?? state.replaceSelection("x")), userEvent: "input.type" });
  const { changes, newSelection } = typed;
  const caret = newSelection.main.head - 1;
  if (typed.newDoc.sliceString(caret, caret + 1) !== "x") return;
  const opened = changes.compose(typed.state.changes({ from: caret, to: caret + 1 }));
  if (opened.apply(state.doc).eq(state.doc)) return;
  view.dispatch({ changes: opened, selection: { anchor: caret }, userEvent: EVENT });
}

export const compositionPlace = EditorView.domEventHandlers({
  compositionstart(_event, view) {
    const { state } = view;
    if (!markersHidden(state) || state.readOnly || state.selection.ranges.length > 1) return false;
    const kept = withoutLastBreak(state);
    if (kept) view.dispatch({ selection: kept });
    if (!view.state.selection.main.empty) visibleDeleteForward(view);
    if (view.state.selection.main.empty) openLine(view);
    return false;
  },
});
