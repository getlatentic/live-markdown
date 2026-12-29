/** Keys in the fields of a form. Tab goes from field to field, whatever the
 *  system lets it stop at, and out of the form at its ends. */

import { redo, undo } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";

/** A key of an input method. WebKit sends the Enter that takes a word after
 *  the composition has ended, and only its code says so. */
export const isComposing = (event: KeyboardEvent): boolean => event.isComposing || event.keyCode === 229;

const FIELDS = "input, textarea, select, button";

/** Where Tab stops: of a question with choices, at the chosen one. */
function fieldsOf(form: HTMLElement): HTMLElement[] {
  return [...form.querySelectorAll<HTMLInputElement>(FIELDS)].filter((field) => {
    if (field.disabled || field.closest("[hidden]")) return false;
    if (field.type !== "radio" || field.checked) return true;
    const group = [...form.querySelectorAll<HTMLInputElement>(`input[name="${field.name}"]`)];
    return group[0] === field && !group.some(({ checked }) => checked);
  });
}

export interface FormKeys {
  /** Goes on in the note above the form or below it. */
  leave(step: 1 | -1): void;
  /** Enter in a field of one line. False where it goes to the next field. */
  enter(field: HTMLElement): boolean;
}

function step(form: HTMLElement, from: HTMLElement, by: 1 | -1): HTMLElement | undefined {
  const fields = fieldsOf(form);
  return fields[fields.indexOf(from) + by];
}

export function formKeys(view: EditorView, form: HTMLElement, { leave, enter }: FormKeys): void {
  form.addEventListener("keydown", (event) => {
    const field = event.target as HTMLElement;
    if (isComposing(event)) return;
    if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "z") {
      event.preventDefault();
      (event.shiftKey ? redo : undo)(view);
    } else if (event.key === "Tab" && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      const by = event.shiftKey ? -1 : 1;
      const next = step(form, field, by);
      if (next) next.focus();
      else leave(by);
    } else if (event.key === "Enter" && field instanceof HTMLInputElement) {
      event.preventDefault();
      if (!enter(field)) step(form, field, 1)?.focus();
    }
  });
  // The Edit menu's Undo is about the note, not about one field.
  form.addEventListener("beforeinput", (event) => {
    const run = { historyUndo: undo, historyRedo: redo }[event.inputType];
    if (!run) return;
    event.preventDefault();
    run(view);
  });
}
