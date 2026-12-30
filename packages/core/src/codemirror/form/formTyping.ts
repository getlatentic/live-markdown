/** Typing in the fields of a form, for the commands and keys of the editor. */

import { Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import { heldInput } from "../core/heldInput";
import { focusForm } from "./insertForm";
import { formBlocks } from "./formBlocks";
import { formBlockAt } from "./formEdit";
import { formFocus, typedForm } from "./formFocus";
import { isComposing } from "./formKeys";

/** What is typed in a form is in the note at once, so there is none to write.
 *  A command that is about the caret acts behind the form. */
const formInput = heldInput.of({
  write: () => {},
  commit: (view) => {
    if (typedForm(view)) (view.root.activeElement as HTMLElement).blur();
  },
  caretInNote(view) {
    const form = typedForm(view);
    return form && (formBlockAt(view.state, view.posAtDOM(form))?.to ?? null);
  },
  resume: () => false,
});

function openSelected(view: EditorView): boolean {
  const { from, to, empty } = view.state.selection.main;
  let isForm = false;
  if (!empty) view.state.field(formBlocks).decorations.between(from, to, (start, end) => void (isForm ||= start === from && end === to));
  if (isForm) focusForm(view, from);
  return isForm;
}

/** Enter with a form selected goes to its first field, in front of the
 *  editor's own Enter, which would take the form away. */
const enterForm = Prec.highest(
  EditorView.domEventHandlers({
    keydown(event, view) {
      const isEnter = event.key === "Enter" && !isComposing(event) && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey;
      if (!isEnter || event.target !== view.contentDOM || !openSelected(view)) return false;
      event.preventDefault();
      return true;
    },
  }),
);

export const formTyping = [formInput, enterForm, formFocus];
