/**
 * Backspace and Delete on visible text — spec §8. They are line keys: the
 * line-key table chooses their rule (`lineKeys/table.ts`).
 */

import { deleteCharBackward, deleteCharForward } from "@codemirror/commands";
import { Prec } from "@codemirror/state";
import { keymap, type Command } from "@codemirror/view";

import { markersHidden } from "../core/markersHidden";
import { deleteKey, lineKey } from "../lineKeys/lineKey";
import { backspaceOnRule, deleteAtRule } from "./ruleKeys";

export * from "./visibleDelete";

export const visibleBackspace: Command = (view) => {
  const sel = view.state.selection.main;
  return (sel.empty && sel.head === 0) || backspaceOnRule(view) || lineKey(view, "Backspace");
};

export const visibleDeleteForward: Command = (view) => {
  const sel = view.state.selection.main;
  return (sel.empty && sel.head >= view.state.doc.length) || deleteAtRule(view) || deleteKey(view);
};

/** While the markers show, these keys take one character, whatever it is. */
export const deleteNormalizerKeymap = Prec.high(
  keymap.of([
    { key: "Backspace", run: (view) => (markersHidden(view.state) ? visibleBackspace : deleteCharBackward)(view) },
    { key: "Delete", run: (view) => (markersHidden(view.state) ? visibleDeleteForward : deleteCharForward)(view) },
  ]),
);
