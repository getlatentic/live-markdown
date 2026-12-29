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
}

export const heldInput = Facet.define<HeldInput>();

export function writeHeldInput(view: EditorView): void {
  for (const held of view.state.facet(heldInput)) held.write(view);
}

export function commitHeldInput(view: EditorView): void {
  for (const held of view.state.facet(heldInput)) held.commit(view);
}
