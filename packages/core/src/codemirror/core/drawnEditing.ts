/** A drawn thing (a formula, HTML) as one: a click selects it, and a
 *  double-click, or Enter with it selected, opens it to be changed. */

import { type EditorState, type Extension, Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import { markersHidden } from "./markersHidden";

interface Drawn {
  readonly from: number;
  readonly to: number;
}

export interface DrawnEditing<T extends Drawn> {
  /** The elements that are drawings of it. */
  readonly selector: string;
  /** The one drawn at `pos`, where its element is. */
  readonly drawnAt: (state: EditorState, pos: number) => T | null;
  /** The one that is all of the selection. */
  readonly selected: (state: EditorState) => T | null;
  readonly open: (view: EditorView, thing: T) => void;
  /** A button in the drawing that opens it. */
  readonly button?: string;
  /** Parts of the drawing with a click of their own. */
  readonly acts?: string;
}

export function drawnEditing<T extends Drawn>({ selector, drawnAt, selected, open, button, acts }: DrawnEditing<T>): Extension {
  // One in a cell of a table is part of the table.
  const clicked = (view: EditorView, target: EventTarget | null): T | null => {
    const drawn = target instanceof Element ? target.closest<HTMLElement>(selector) : null;
    return drawn && view.contentDOM.contains(drawn) ? drawnAt(view.state, view.posAtDOM(drawn)) : null;
  };
  const isOn = (target: EventTarget | null, part: string | undefined): boolean => part !== undefined && target instanceof Element && target.closest(part) !== null;
  const select = (view: EditorView, { from, to }: T): void => view.dispatch({ selection: { anchor: from, head: to }, userEvent: "select.pointer" });
  const mouse = EditorView.domEventHandlers({
    mousedown(event, view) {
      const opens = isOn(event.target, button) || (event.detail >= 2 && !isOn(event.target, acts));
      const thing = event.button === 0 && opens ? clicked(view, event.target) : null;
      if (!thing) return false;
      event.preventDefault();
      select(view, thing);
      open(view, thing);
      return true;
    },
    // Not at the press, from which a drag can select text.
    click(event, view) {
      const thing = event.detail === 1 && !event.shiftKey && !isOn(event.target, acts) ? clicked(view, event.target) : null;
      if (thing && view.state.selection.main.empty) select(view, thing);
      return false;
    },
  });
  // In front of every key binding, as the editor's own Enter takes a selection.
  const enter = Prec.highest(
    EditorView.domEventHandlers({
      keydown(event, view) {
        const isEnter = event.key === "Enter" && !event.isComposing && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey;
        const thing = isEnter && event.target === view.contentDOM && !view.state.selection.main.empty && markersHidden(view.state) ? selected(view.state) : null;
        if (!thing) return false;
        event.preventDefault();
        open(view, thing);
        return true;
      },
    }),
  );
  return [mouse, enter];
}
