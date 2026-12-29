/** A form drawn over its block. */

import { type EditorView, WidgetType } from "@codemirror/view";

import { FormPage, formPageOf, type ShownForm } from "./formPage";
import { readForm } from "./formText";

const LINE_HEIGHT = 22;
const QUESTION_HEIGHT = 78;
const CARD_HEIGHT = 80;

export class FormWidget extends WidgetType {
  constructor(readonly form: ShownForm) {
    super();
  }

  override eq({ form }: FormWidget): boolean {
    return form.source === this.form.source && form.isSelected === this.form.isSelected && form.isOpen === this.form.isOpen;
  }

  override toDOM(view: EditorView): HTMLElement {
    return new FormPage(view, this.form).dom;
  }

  /** The page stays, so that a field typed in keeps its caret. */
  override updateDOM(dom: HTMLElement): boolean {
    const page = formPageOf(dom);
    page?.show(this.form);
    return page !== undefined;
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
