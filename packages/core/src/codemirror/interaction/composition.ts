/**
 * Text from an input method, as Japanese or an accent typed as two keys. It
 * is in the page before the editor sees it, and no rule may move it while it
 * is composed. So the place for it is made ready when it starts, as typing
 * makes it.
 */

import type { ChangeSet, EditorSelection, Text } from "@codemirror/state";
import { type EditorView, ViewPlugin } from "@codemirror/view";

import { markersHidden } from "../core/markersHidden";
import { besideBlock } from "./blockEdgeTyping";
import { visibleDeleteForward } from "./deleteNormalizer";

const EVENT = "input.type.compose";
/** Stands for the text to come. */
const LETTER = "x";
/** Milliseconds in which the editor has read the page after a composition. */
export const TAKE_BACK_AFTER = 60;

/** What was made of the note for the text to come. */
interface Made {
  doc: Text;
  undo: ChangeSet;
  selection: EditorSelection;
}

/** Makes of the note what a letter typed over the selection would, but for
 *  the letter: the text selected goes, a line of its own opens beside a drawn
 *  block, and the lines under it read as they do with text above them. */
function makePlace(view: EditorView): Made | null {
  const { state } = view;
  const { main } = state.selection;
  const typed = state.update({ ...((main.empty && besideBlock(state, main.head, LETTER)) || state.replaceSelection(LETTER)), userEvent: "input.type" });
  const caret = typed.newSelection.main.head - LETTER.length;
  if (caret < 0 || typed.newDoc.sliceString(caret, caret + LETTER.length) !== LETTER) return null;
  const made = typed.changes.compose(typed.state.changes({ from: caret, to: caret + LETTER.length }));
  const isSame = made.apply(state.doc).eq(state.doc);
  view.dispatch(isSame ? { selection: { anchor: caret } } : { changes: made, selection: { anchor: caret }, userEvent: EVENT });
  return isSame ? null : { doc: view.state.doc, undo: made.invert(state.doc), selection: state.selection };
}

/** Text that never came, as after a dead key taken back, changes nothing. */
function takeBack(view: EditorView, { doc, undo, selection }: Made): void {
  if (view.state.doc.eq(doc)) view.dispatch({ changes: undo, selection, userEvent: EVENT });
}

class CompositionPlace {
  private made: Made | null = null;

  start(view: EditorView): void {
    const { state } = view;
    this.made = null;
    if (!markersHidden(state) || state.readOnly || state.selection.ranges.length > 1) return;
    this.made = makePlace(view);
    if (this.made !== null || view.state.selection.main.empty) return;
    // No letter can take the place of this selection: it goes first.
    visibleDeleteForward(view);
    if (view.state.selection.main.empty) this.made = makePlace(view);
  }

  end(event: CompositionEvent, view: EditorView): void {
    const { made } = this;
    this.made = null;
    // The editor reads what the page has after this event.
    if (made && event.data === "") setTimeout(() => view.dom.isConnected && takeBack(view, made), TAKE_BACK_AFTER);
  }
}

export const compositionPlace = ViewPlugin.fromClass(CompositionPlace, {
  eventHandlers: {
    compositionstart(_event, view) {
      this.start(view);
    },
    compositionend(event, view) {
      this.end(event, view);
    },
  },
});
