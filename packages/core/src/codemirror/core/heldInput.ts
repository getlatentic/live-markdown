/**
 * Text typed in the page that is not in the document yet, as in a table cell
 * being edited. Asked for before the document is read to be saved or left.
 */

import { Facet } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

export interface HeldInput {
  /** Puts the text in the document, and leaves the user typing. */
  write(view: EditorView): void;
  /** Puts the text in the document, and ends the edit. */
  commit(view: EditorView): void;
  /** Where the caret in the text is in the document, which has the text. Null
   *  while nothing is typed in. */
  caretInNote(view: EditorView): number | null;
  /** Goes on with the text that is at `pos` of the document, from there. False
   *  where the text at `pos` is the editor's own. */
  resume(view: EditorView, pos: number): boolean;
}

export const heldInput = Facet.define<HeldInput>();

export function writeHeldInput(view: EditorView): void {
  for (const held of view.state.facet(heldInput)) held.write(view);
}

export function commitHeldInput(view: EditorView): void {
  for (const held of view.state.facet(heldInput)) held.commit(view);
}

/** Whether the user is typing in a text of its own, not at the editor's caret. */
export const isTypingElsewhere = (view: EditorView): boolean => view.state.facet(heldInput).some((held) => held.caretInNote(view) !== null);

/** Puts the editor's caret where the user is typing, and ends the edit there.
 *  For a command that is about the caret: while a cell is typed in, the
 *  editor's own may be anywhere. */
export function caretToEditor(view: EditorView): void {
  writeHeldInput(view);
  const held = view.state.facet(heldInput);
  const caret = held.map((input) => input.caretInNote(view)).find((pos) => pos !== null) ?? null;
  if (caret === null) return;
  for (const input of held) input.commit(view);
  view.dispatch({ selection: { anchor: caret } });
}

/** Leaves the user typing at the editor's caret, in the cell it is in or in
 *  the text. */
export function typeAtCaret(view: EditorView): void {
  const { empty, head } = view.state.selection.main;
  if (empty && view.state.facet(heldInput).some((input) => input.resume(view, head))) return;
  view.focus();
}
