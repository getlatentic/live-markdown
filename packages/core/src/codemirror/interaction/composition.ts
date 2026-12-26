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

/** Opens the line that text typed at the caret would go on. */
function openLine(view: EditorView): void {
  const { state } = view;
  const { head } = state.selection.main;
  const beside = besideBlock(state, head, "x");
  if (!beside) return;
  const { changes, newSelection } = state.update(beside);
  const caret = newSelection.main.head - 1;
  const { state: typed } = state.update({ changes });
  view.dispatch({ changes: changes.compose(typed.changes({ from: caret, to: caret + 1 })), selection: { anchor: caret }, userEvent: EVENT });
}

export const compositionPlace = EditorView.domEventHandlers({
  compositionstart(_event, view) {
    const { state } = view;
    if (!markersHidden(state) || state.readOnly || state.selection.ranges.length > 1) return false;
    if (state.selection.main.empty) {
      openLine(view);
      return false;
    }
    const kept = withoutLastBreak(state);
    if (kept) view.dispatch({ selection: kept });
    if (!view.state.selection.main.empty) visibleDeleteForward(view);
    return false;
  },
});
