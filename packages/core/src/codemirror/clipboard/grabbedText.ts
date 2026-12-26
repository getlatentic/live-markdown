/**
 * A drag carries the text that was selected when the mouse went down on it.
 * The first movement can come before the browser says that a drag has started,
 * and CodeMirror takes a long one for the start of a new selection.
 */

import type { EditorState } from "@codemirror/state";
import { type EditorView, ViewPlugin } from "@codemirror/view";

class GrabbedText {
  private pressed: EditorState | null = null;

  press(view: EditorView) {
    this.pressed = view.state;
  }

  selectAgain(view: EditorView) {
    const { pressed } = this;
    if (!pressed || pressed.selection.main.empty || !pressed.doc.eq(view.state.doc)) return;
    if (!pressed.selection.eq(view.state.selection)) view.dispatch({ selection: pressed.selection });
  }
}

export const grabbedText = ViewPlugin.fromClass(GrabbedText, {
  eventObservers: {
    mousedown(_event, view) {
      this.press(view);
    },
    dragstart(_event, view) {
      this.selectAgain(view);
    },
  },
});
