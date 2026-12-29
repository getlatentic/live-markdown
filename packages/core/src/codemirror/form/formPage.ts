/** A form on the page: its questions as fields, or open to be changed. It
 *  stays on the page while it is typed in, and shows what the note says. */

import { Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { typeAtCaret } from "../core/heldInput";
import { fencedCodeAt } from "../format/blocksAround";
import { answerRow, type FormRow } from "./answerRow";
import { element } from "./element";
import { addQuestion, clearAnswers, hasAnswers, removeQuestion, setChoices, setKind, setQuestion, swapWithNext } from "./formChanges";
import { type FormBlock, formSource, writeForm } from "./formEdit";
import { formKeys } from "./formKeys";
import { readForm } from "./formText";
import { changeQuestions } from "./openForm";
import { button, questionRow } from "./questionRow";

export interface ShownForm {
  readonly source: string;
  /** Its block is selected as a whole. */
  readonly isSelected: boolean;
  /** Its questions are being changed. */
  readonly isOpen: boolean;
}

const pages = new WeakMap<HTMLElement, FormPage>();

/** The form that is drawn as `dom`. */
export const formPageOf = (dom: HTMLElement): FormPage | undefined => pages.get(dom);

export class FormPage {
  readonly dom = element("div", { class: "cm-form", role: "group", "aria-label": "Form" });
  private readonly card = element("div", { class: "cm-form__card" });
  private readonly list = element("div", { class: "cm-form__questions" });
  private readonly clear = button("Clear answers", () => this.edit(clearAnswers));
  private readonly actions = element("div", { class: "cm-form__actions" });
  private rows: FormRow[] = [];
  /** What each row was made for: rows of the same kind are shown again. */
  private made: string[] = [];

  constructor(
    private readonly view: EditorView,
    form: ShownForm,
  ) {
    pages.set(this.dom, this);
    this.card.append(this.list, this.actions);
    this.dom.append(this.card);
    this.show(form);
    this.dom.addEventListener("mousedown", (event) => this.selectFrom(event));
    this.dom.addEventListener("focusin", () => this.caretHere());
    formKeys(view, this.dom, { leave: (by) => this.leave(by), enter: (field) => this.enter(field) });
  }

  show({ source, isSelected, isOpen }: ShownForm): void {
    this.dom.classList.toggle("cm-form--selected", isSelected);
    this.showActions(isOpen, source);
    const questions = readForm(source).map(({ question }) => question);
    const wanted = questions.map(({ kind }) => (isOpen ? "open" : kind));
    wanted.forEach((made, at) => {
      if (this.made[at] === made) return;
      const row = this.makeRow(made, isOpen);
      if (this.rows[at]) this.rows[at].dom.replaceWith(row.dom);
      else this.list.append(row.dom);
      this.rows[at] = row;
    });
    for (const row of this.rows.splice(wanted.length)) row.dom.remove();
    this.made = wanted;
    questions.forEach((question, at) => this.rows[at].show(question));
    if (this.view.state.readOnly) for (const field of this.dom.querySelectorAll<HTMLInputElement>("input, textarea, select, button")) field.disabled = true;
  }

  /** Puts the caret in the first field. */
  focus(): void {
    this.dom.querySelector<HTMLElement>("input, textarea")?.focus();
  }

  private makeRow(made: string, isOpen: boolean): FormRow {
    const row: FormRow = isOpen
      ? questionRow({
          label: (label) => this.edit((source) => setQuestion(source, at(), { label })),
          kind: (kind) => this.edit((source) => setKind(source, at(), kind)),
          choices: (choices) => this.edit((source) => setChoices(source, at(), choices)),
          moveUp: () => this.move(at(), -1),
          moveDown: () => this.move(at(), 1),
          remove: () => this.remove(at()),
        })
      : answerRow(made as Parameters<typeof answerRow>[0], (answer) => this.edit((source) => setQuestion(source, at(), { answer })));
    const at = (): number => this.rows.indexOf(row);
    return row;
  }

  private showActions(isOpen: boolean, source: string): void {
    this.clear.hidden = isOpen || !hasAnswers(source);
    if (this.actions.dataset.open === String(isOpen)) return;
    this.actions.dataset.open = String(isOpen);
    this.actions.replaceChildren(
      ...(isOpen
        ? [button("+ Add a question", () => this.add()), button("Done", () => this.setOpen(false), { class: "cm-form__done" })]
        : [button("Edit questions", () => this.setOpen(true)), this.clear]),
    );
  }

  private block(): FormBlock | null {
    return this.dom.isConnected ? fencedCodeAt(this.view.state, this.view.posAtDOM(this.dom)) : null;
  }

  private edit(change: (source: string) => string): void {
    const block = this.block();
    if (!block || this.view.state.readOnly) return;
    writeForm(this.view, block, change(formSource(this.view.state, block)), "input.type.form");
  }

  private add(): void {
    this.edit(addQuestion);
    this.focusQuestion(this.rows.length - 1);
  }

  private remove(at: number): void {
    this.edit((source) => removeQuestion(source, at));
    if (this.rows.length > 0) this.focusQuestion(Math.min(at, this.rows.length - 1));
    else this.actions.querySelector("button")?.focus();
  }

  private move(at: number, by: 1 | -1): void {
    if (at + by < 0 || at + by >= this.rows.length) return;
    this.edit((source) => swapWithNext(source, Math.min(at, at + by)));
    this.focusQuestion(at + by);
  }

  private focusQuestion(at: number): void {
    this.rows[at]?.dom.querySelector<HTMLElement>("input, textarea")?.focus();
  }

  private setOpen(isOpen: boolean): void {
    const block = this.block();
    if (!block) return;
    this.view.dispatch({ effects: changeQuestions.of(isOpen ? block.from : null) });
    this.focus();
  }

  /** Enter in the last question asks for one more. */
  private enter(field: HTMLElement): boolean {
    const at = this.rows.findIndex(({ dom }) => dom.contains(field));
    if (this.made[at] !== "open") return false;
    if (at === this.rows.length - 1) this.add();
    else this.focusQuestion(at + 1);
    return true;
  }

  private leave(by: 1 | -1): void {
    const block = this.block();
    if (!block) return;
    const { doc } = this.view.state;
    const isLast = by === 1 && block.to === doc.length && !this.view.state.readOnly;
    const anchor = by === 1 ? Math.min(block.to + 1, doc.length + (isLast ? 1 : 0)) : Math.max(block.from - 1, 0);
    this.view.dispatch({ changes: isLast ? { from: block.to, insert: Text.of(["", ""]) } : undefined, selection: { anchor }, scrollIntoView: true, userEvent: isLast ? "input" : "select" });
    typeAtCaret(this.view);
  }

  /** The editor's own caret stands at the end of the form that is typed in,
   *  where a command for the caret changes no other text. */
  private caretHere(): void {
    const block = this.block();
    const { main } = this.view.state.selection;
    if (block && (main.anchor !== block.to || main.head !== block.to)) this.view.dispatch({ selection: { anchor: block.to } });
  }

  /** A press beside the fields selects the form as one block. */
  private selectFrom(event: MouseEvent): void {
    if ((event.target as HTMLElement).closest("input, textarea, select, button, label, legend, p")) return;
    event.preventDefault();
    const block = this.block();
    if (!block) return;
    this.view.dispatch({ selection: { anchor: block.from, head: block.to } });
    this.view.focus();
  }
}
