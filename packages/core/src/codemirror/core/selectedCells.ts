/**
 * Cells of a table selected by a drag. They are no selection of the editor's:
 * its caret stays where it was in the text, out of sight. So a command that
 * edits what is selected asks here first.
 */

import { Facet, type TransactionSpec } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";

export interface CellText {
  readonly from: number;
  readonly to: number;
}

/** Dispatches what `edit` makes of the text of the selected cells, in the
 *  order they stand in, and keeps them selected. False when none are. */
export type EditCells = (view: EditorView, edit: (cells: readonly CellText[]) => TransactionSpec | null) => boolean;

/** How the drawn tables of an editor answer. */
export const cellEditor = Facet.define<EditCells>();

export const editSelectedCells: EditCells = (view, edit) => view.state.facet(cellEditor).some((editCells) => editCells(view, edit));

/** `command`, which is for lines of text: selected cells have none. */
export const notOnCells =
  (command: Command): Command =>
  (view) =>
    editSelectedCells(view, () => null) || command(view);
