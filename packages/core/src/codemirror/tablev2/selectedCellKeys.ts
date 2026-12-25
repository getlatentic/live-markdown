/**
 * The keys while cells are selected. The table has the focus then, so that
 * nothing pressed or typed reaches the caret in the text. Backspace empties
 * the cells, a letter replaces the text of the first one, and a key that moves
 * goes into it.
 */

import type { Extension } from "@codemirror/state";
import { type EditorView, runScopeHandlers, ViewPlugin } from "@codemirror/view";

import { cellEditor } from "../core/selectedCells";
import { modelAt } from "../table/tableGeometry";
import { gridSize } from "./bridgeRules";
import type { CellEditingSurface } from "./cellEditingSurface";
import type { CellSelectionController } from "./tableV2Selection";

const GOES_IN = new Set(["Enter", "Tab", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);

/** Take the text out of the selected cells, where the table keeps its rows
 *  and columns without it. */
function emptyCells(view: EditorView, selection: CellSelectionController): void {
  const selected = selection.get();
  if (!selected) return;
  selection.edit(view, (cells) => {
    const spec = { changes: cells.map(({ from, to }) => ({ from, to })), userEvent: "delete.table.cells" };
    const before = modelAt(view.state, selected.tableFrom);
    const after = modelAt(view.state.update(spec).state, selected.tableFrom);
    if (!before || !after) return null;
    const [was, is] = [gridSize(before), gridSize(after)];
    return was.rows === is.rows && was.cols === is.cols ? spec : null;
  });
}

/** Edit the first selected cell, with the caret at its end or, where it is to
 *  be typed over, all of its text selected. */
function editFirst(view: EditorView, surface: CellEditingSurface, selection: CellSelectionController, typedOver: boolean): void {
  const selected = selection.get();
  if (!selected) return;
  const { tableFrom, rect } = selected;
  selection.clear(view);
  surface.begin(view, tableFrom, { row: rect.r0, col: rect.c0 }, Number.MAX_SAFE_INTEGER);
  const cell = surface.editingElement();
  if (cell && typedOver) cell.ownerDocument.getSelection()?.selectAllChildren(cell);
}

function pressed(view: EditorView, surface: CellEditingSurface, selection: CellSelectionController, event: KeyboardEvent): boolean {
  const { key } = event;
  if (event.metaKey || event.ctrlKey) {
    const letter = key.toLowerCase();
    if (letter === "c" || letter === "x") {
      view.dom.ownerDocument.execCommand("copy");
      if (letter === "x") emptyCells(view, selection);
      return true;
    }
    if (letter === "v") {
      // The paste that follows goes where the focus is.
      editFirst(view, surface, selection, true);
      return false;
    }
  }
  if (key === "Backspace" || key === "Delete") emptyCells(view, selection);
  else if (key === "Escape") {
    selection.clear(view);
    view.focus();
  } else if (GOES_IN.has(key)) editFirst(view, surface, selection, false);
  else if (event.metaKey || event.ctrlKey) return runScopeHandlers(view, event, "editor");
  else if (key.length === 1 || key === "Dead" || key === "Process") {
    editFirst(view, surface, selection, true);
    return false;
  } else return false;
  return true;
}

export function selectedCellKeys(surface: CellEditingSurface, selection: CellSelectionController): Extension {
  return [
    cellEditor.of((view, edit) => selection.edit(view, edit)),
    ViewPlugin.define((view) => {
      const onKeyDown = (event: KeyboardEvent): void => {
        if (selection.hasFocus(view) && pressed(view, surface, selection, event)) event.preventDefault();
      };
      // A button gives the text the focus once its command has run.
      const onFocusIn = (event: FocusEvent): void => {
        if (event.target === view.contentDOM && selection.get()) queueMicrotask(() => selection.focus(view));
      };
      const onCopy = (event: ClipboardEvent): void => {
        const tsv = selection.hasFocus(view) ? selection.tsv(view) : null;
        if (tsv === null) return;
        event.clipboardData?.setData("text/plain", tsv);
        event.preventDefault();
      };
      const { ownerDocument } = view.dom;
      view.dom.addEventListener("keydown", onKeyDown);
      view.dom.addEventListener("focusin", onFocusIn);
      ownerDocument.addEventListener("copy", onCopy, true);
      return {
        destroy() {
          view.dom.removeEventListener("keydown", onKeyDown);
          view.dom.removeEventListener("focusin", onFocusIn);
          ownerDocument.removeEventListener("copy", onCopy, true);
        },
      };
    }),
  ];
}
