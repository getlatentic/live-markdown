/** Puts a new form in the note, open at its first question. */

import { ChangeSet } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";

import { caretToEditor } from "../core/heldInput";
import { putBlock } from "../format/putBlock";
import { addQuestion } from "./formChanges";
import { formBlockAt } from "./formEdit";
import { formPageOf } from "./formPage";
import { changeQuestions } from "./openForm";

const NEW_FORM = `\`\`\`form\n${addQuestion("")}\n\`\`\``;

/** Puts the caret in the first field of the form that `pos` is in, or in that
 *  of its question at `row`. */
export function focusForm(view: EditorView, pos: number, row?: number): void {
  const at = [...view.dom.querySelectorAll<HTMLElement>(".cm-form")].find((dom) => {
    const block = formBlockAt(view.state, view.posAtDOM(dom));
    return block && block.from <= pos && pos <= block.to;
  });
  if (at) formPageOf(at)?.focus(row);
}

export const insertForm: Command = (view) => {
  caretToEditor(view);
  const { state } = view;
  const put = putBlock(state, state.selection.main.from, NEW_FORM);
  if (!put) return false;
  const changes = state.changes(put.changes);
  const end = put.start + NEW_FORM.length;
  // A line to go on in: nothing can be typed under a block that ends the note.
  const below = end === changes.newLength ? ChangeSet.of({ from: end, insert: "\n" }, end) : ChangeSet.empty(changes.newLength);
  view.dispatch({
    changes: changes.compose(below),
    selection: { anchor: end },
    effects: changeQuestions.of(put.start),
    scrollIntoView: true,
    userEvent: "input.format.form",
  });
  focusForm(view, put.start);
  return true;
};
