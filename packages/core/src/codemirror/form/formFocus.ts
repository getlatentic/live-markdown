/** Keeps the focus where it is typed when the note changes around a form, by
 *  an undo, another window or another program. */

import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";

import { formBlockAt } from "./formEdit";
import { type FormPage, formPageOf } from "./formPage";
import { focusForm } from "./insertForm";

type Field = HTMLInputElement | HTMLTextAreaElement;

/** The form whose field has the focus. */
export function typedForm(view: EditorView): HTMLElement | null {
  const field = view.root.activeElement;
  return field && view.contentDOM.contains(field) ? field.closest<HTMLElement>(".cm-form") : null;
}

interface Typed {
  readonly field: Field;
  /** Where its form ends after the change. Text put in above can go in behind
   *  the form's first line, where it is the same, so the start may be another's. */
  readonly form: number;
  readonly page: FormPage;
  readonly row: number;
  readonly selected: readonly [number, number] | null;
}

function typedBefore(update: ViewUpdate): Typed | null {
  const { view, startState } = update;
  const dom = typedForm(view);
  const page = dom && formPageOf(dom);
  const block = dom && formBlockAt(startState, view.posAtDOM(dom));
  if (!page || !block) return null;
  const field = view.root.activeElement as Field;
  const form = update.changes.mapPos(block.to, -1);
  page.expectedAt = form;
  // A date, a button and a choice have no selected text, and say null or nothing.
  const { selectionStart: from, selectionEnd: to } = field;
  return { field, form, page, row: page.rowOf(field), selected: typeof from === "number" && typeof to === "number" ? [from, to] : null };
}

function typeOnIn(view: EditorView, { field, form, row, selected }: Typed): void {
  if (view.root.activeElement === field) return;
  if (field.isConnected) field.focus({ preventScroll: true });
  else focusForm(view, form, row);
  const now = view.root.activeElement as Field | null;
  if (!now || !typedForm(view)) view.focus();
  else if (selected && now.type === field.type && now.value === field.value) now.setSelectionRange(...selected);
}

class FormFocus {
  private typed: Typed | null = null;

  /** Runs before the page is drawn again. */
  update(update: ViewUpdate): void {
    this.typed = update.docChanged ? typedBefore(update) : null;
  }

  drawn(view: EditorView): void {
    const { typed } = this;
    this.typed = null;
    if (!typed) return;
    typed.page.expectedAt = null;
    typeOnIn(view, typed);
  }
}

const plugin = ViewPlugin.fromClass(FormFocus);

export const formFocus = [plugin, EditorView.updateListener.of(({ view }) => view.plugin(plugin)?.drawn(view))];
