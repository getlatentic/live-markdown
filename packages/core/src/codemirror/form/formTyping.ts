/** Typing in the fields of a form, for the commands and keys of the editor. */

import { Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import { heldInput } from "../core/heldInput";
import { fencedCodeAt } from "../format/blocksAround";
import { focusForm } from "./insertForm";
import { formBlocks } from "./formBlocks";

/** The form whose field has the focus. */
function typedForm(view: EditorView): HTMLElement | null {
  const field = view.root.activeElement;
  return field && view.contentDOM.contains(field) ? field.closest<HTMLElement>(".cm-form") : null;
}

/** What is typed in a form is in the note at once, so there is none to write.
 *  A command that is about the caret acts behind the form. */
const formInput = heldInput.of({
  write: () => {},
  commit: (view) => {
    if (typedForm(view)) (view.root.activeElement as HTMLElement).blur();
  },
  caretInNote(view) {
    const form = typedForm(view);
    return form && (fencedCodeAt(view.state, view.posAtDOM(form))?.to ?? null);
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
      const isEnter = event.key === "Enter" && !event.isComposing && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey;
      if (!isEnter || event.target !== view.contentDOM || !openSelected(view)) return false;
      event.preventDefault();
      return true;
    },
  }),
);

export const formTyping = [formInput, enterForm];
