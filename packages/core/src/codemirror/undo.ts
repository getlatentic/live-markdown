/**
 * Undo and redo, wherever the history of the text is kept. The editor's is
 * CodeMirror's. A view that holds only a part of its text keeps its own.
 */
import { redo as redoInState, undo as undoInState } from "@codemirror/commands";
import { type Extension, Facet, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";

export interface OwnHistory {
  /** Takes the last edit back. False when there is none. */
  undo(): boolean;
  /** Makes the edit last taken back again. */
  redo(): boolean;
}

const ownHistory = Facet.define<OwnHistory, OwnHistory | null>({ combine: (values) => values[0] ?? null });

export const undo = (view: EditorView): boolean => view.state.facet(ownHistory)?.undo() ?? undoInState(view);
export const redo = (view: EditorView): boolean => view.state.facet(ownHistory)?.redo() ?? redoInState(view);

/** Keeps the history of the text in `history`, for a surface without
 *  CodeMirror's. */
export function keepHistoryIn(history: OwnHistory): Extension {
  return [
    ownHistory.of(history),
    Prec.highest(
      keymap.of([
        { key: "Mod-z", run: undo, preventDefault: true },
        { key: "Mod-y", mac: "Mod-Shift-z", run: redo, preventDefault: true },
        { linux: "Ctrl-Shift-z", run: redo, preventDefault: true },
      ]),
    ),
    // The Edit menu's.
    EditorView.domEventHandlers({
      beforeinput(event, view) {
        const run = { historyUndo: undo, historyRedo: redo }[event.inputType];
        if (!run) return false;
        event.preventDefault();
        return run(view);
      },
    }),
  ];
}
