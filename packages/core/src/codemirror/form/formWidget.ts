/** A form drawn over its block. */

import { type EditorView, WidgetType } from "@codemirror/view";

import { FormPage, formPageOf, type ShownForm } from "./formPage";
import { readForm } from "./formText";

const LINE_HEIGHT = 22;
const QUESTION_HEIGHT = 78;
const CARD_HEIGHT = 80;

export class FormWidget extends WidgetType {
  /** `to` is where its block ended when it was drawn. */
  constructor(
    readonly form: ShownForm,
    private readonly to: number,
  ) {
    super();
  }

  override eq({ form }: FormWidget): boolean {
    return form.source === this.form.source && form.isSelected === this.form.isSelected && form.isOpen === this.form.isOpen && form.isReadOnly === this.form.isReadOnly;
  }

  override toDOM(view: EditorView): HTMLElement {
    return new FormPage(view, this.form).dom;
  }

  /** The page stays, so that a field typed in keeps its caret. The one that is
   *  typed in is not given to another form of the note. */
  override updateDOM(dom: HTMLElement): boolean {
    const page = formPageOf(dom);
    if (!page || (page.expectedAt !== null && page.expectedAt !== this.to)) return false;
    page.show(this.form);
    return true;
  }

  /** The fields have their own keys and presses. */
  override ignoreEvent(): boolean {
    return true;
  }

  override get estimatedHeight(): number {
    const lines = this.form.source.split("\n").length;
    return CARD_HEIGHT + readForm(this.form.source).length * QUESTION_HEIGHT + lines * LINE_HEIGHT * 0.5;
  }
}
