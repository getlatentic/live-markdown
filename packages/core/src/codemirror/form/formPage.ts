/** A form on the page: its questions as fields, or open to be changed. It
 *  stays on the page while it is typed in, and shows what the note says. */

import { Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { typeAtCaret } from "../core/heldInput";
import { answerRow, type FormRow } from "./answerRow";
import { element } from "./element";
import { addQuestion, clearAnswers, hasAnswers, removeQuestion, setChoices, setKind, setQuestion, swapWithNext } from "./formChanges";
import { type FormBlock, formBlockAt, formSource, writeForm } from "./formEdit";
import { formKeys } from "./formKeys";
import { type Question, readForm } from "./formText";
import { keptRows } from "./keptRows";
import { changeQuestions } from "./openForm";
import { button, questionRow } from "./questionRow";

export interface ShownForm {
  readonly source: string;
  /** Its block is selected as a whole. */
  readonly isSelected: boolean;
  /** Its questions are being changed. */
  readonly isOpen: boolean;
  readonly isReadOnly: boolean;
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
  /** While its field has the focus and the note changes: where the form then ends. */
  expectedAt: number | null = null;
  private questions: readonly Question[] = [];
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

  show({ source, isSelected, isOpen, isReadOnly }: ShownForm): void {
    this.dom.classList.toggle("cm-form--selected", isSelected);
    this.showActions(isOpen, source);
    this.showRows(readForm(source).map(({ question }) => question), isOpen);
    for (const field of this.dom.querySelectorAll<HTMLInputElement>("input, textarea, select, button")) field.disabled = isReadOnly;
  }

  /** Each question in the row it had, in the order of the form. */
  private showRows(questions: readonly Question[], isOpen: boolean): void {
    const made = questions.map(({ kind }) => (isOpen ? "open" : kind));
    const rows = keptRows(this.questions, questions).map((was, at) => (this.made[was] === made[at] ? this.rows[was] : this.makeRow(made[at], isOpen)));
    for (const row of this.rows) if (!rows.includes(row)) row.dom.remove();
    let next = this.list.firstElementChild;
    for (const { dom } of rows) {
      if (dom === next) next = next.nextElementSibling;
      else this.list.insertBefore(dom, next);
    }
    [this.questions, this.rows, this.made] = [questions, rows, made];
    questions.forEach((question, at) => rows[at].show(question));
  }

  /** The row that `field` is in, or -1. */
  rowOf(field: HTMLElement): number {
    return this.rows.findIndex(({ dom }) => dom.contains(field));
  }

  /** Puts the caret in the first field, or in that of the question at `row`. */
  focus(row = -1): void {
    const from = this.rows[Math.min(row, this.rows.length - 1)]?.dom ?? this.dom;
    from.querySelector<HTMLElement>("input, textarea")?.focus();
  }

  private makeRow(made: string, isOpen: boolean): FormRow {
    const row: FormRow = isOpen
      ? questionRow({
          label: (label) => this.edit((source) => setQuestion(source, at(), { label })),
          kind: (kind) => this.edit((source) => setKind(source, at(), kind)),
          choices: (choices, renamed) => this.edit((source) => setChoices(source, at(), choices, renamed)),
          limit: (limit) => this.edit((source) => setQuestion(source, at(), { limit })),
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
    return this.dom.isConnected ? formBlockAt(this.view.state, this.view.posAtDOM(this.dom)) : null;
  }

  private edit(change: (source: string) => string): void {
    const block = this.block();
    if (!block || this.view.state.readOnly) return;
    writeForm(this.view, block, change(formSource(this.view.state, block)), "input.type.form");
  }

  private add(): void {
    this.edit(addQuestion);
    this.focus(this.rows.length - 1);
  }

  private remove(at: number): void {
    this.edit((source) => removeQuestion(source, at));
    if (this.rows.length > 0) this.focus(Math.min(at, this.rows.length - 1));
    else this.actions.querySelector("button")?.focus();
  }

  private move(at: number, by: 1 | -1): void {
    if (at + by < 0 || at + by >= this.rows.length) return;
    this.edit((source) => swapWithNext(source, Math.min(at, at + by)));
    this.focus(at + by);
  }

  private setOpen(isOpen: boolean): void {
    const block = this.block();
    if (!block) return;
    this.view.dispatch({ effects: changeQuestions.of(isOpen ? block.from : null) });
    this.focus();
  }

  /** Enter in the last question asks for one more. */
  private enter(field: HTMLElement): boolean {
    const at = this.rowOf(field);
    if (this.made[at] !== "open") return false;
    if (at === this.rows.length - 1) this.add();
    else this.focus(at + 1);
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
