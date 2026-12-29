/** A drawn formula as one thing: a click selects it, and a double-click, or
 *  Enter with it selected, opens it in the host's own panel. */

import { Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import { markersHidden } from "../core/markersHidden";
import type { MarkdownExtension } from "../extensions/types";
import { type Formula, formulaAt, formulaFrom } from "./formula";

export type OpenFormula = (view: EditorView, formula: Formula) => void;

/** The formula of the note that `target` is drawn for. One in a cell of a
 *  table is part of the table. */
function clicked(view: EditorView, target: EventTarget | null): Formula | null {
  const drawn = target instanceof Element ? target.closest<HTMLElement>(".cm-math-block, .cm-math-inline") : null;
  return drawn && view.contentDOM.contains(drawn) ? formulaFrom(view.state, view.posAtDOM(drawn)) : null;
}

const select = (view: EditorView, { from, to }: Formula): void => view.dispatch({ selection: { anchor: from, head: to }, userEvent: "select.pointer" });

export function formulaEditing(open: OpenFormula): MarkdownExtension {
  const openSelected = (view: EditorView): boolean => {
    const { from, to, empty } = view.state.selection.main;
    const formula = empty || !markersHidden(view.state) ? null : formulaAt(view.state, from, to);
    if (formula) open(view, formula);
    return formula !== null;
  };
  const mouse = EditorView.domEventHandlers({
    mousedown(event, view) {
      if (event.button !== 0 || event.detail < 2) return false;
      const formula = clicked(view, event.target);
      if (!formula) return false;
      event.preventDefault();
      select(view, formula);
      open(view, formula);
      return true;
    },
    // Not at the press, from which a drag can select text.
    click(event, view) {
      const formula = event.detail === 1 && !event.shiftKey ? clicked(view, event.target) : null;
      if (formula && view.state.selection.main.empty) select(view, formula);
      return false;
    },
  });
  // In front of every key binding, as the editor's own Enter takes a selection.
  const enter = Prec.highest(
    EditorView.domEventHandlers({
      keydown(event, view) {
        const isEnter = event.key === "Enter" && !event.isComposing && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey;
        if (!isEnter || event.target !== view.contentDOM || !openSelected(view)) return false;
        event.preventDefault();
        return true;
      },
    }),
  );
  return {
    name: "@compose/formula-editing",
    version: "0.1.0",
    description: "Opens a formula in the host's panel.",
    extensions: [mouse, enter],
  };
}
