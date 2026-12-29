/** A question of a form as it is changed: what it asks, what kind of answer it
 *  takes, and its place among the others. */

import type { FormRow } from "./answerRow";
import { element, showValue } from "./element";
import type { Limit } from "./formKind";
import { asChoices, asLabel, type Question, type QuestionKind, takesLines } from "./formText";
import { limitField } from "./limitField";

export interface QuestionChanges {
  label(label: string): void;
  kind(kind: QuestionKind): void;
  /** `renamed` is the chosen one under its new name. */
  choices(choices: readonly string[], renamed?: string): void;
  limit(limit: Limit | null): void;
  moveUp(): void;
  moveDown(): void;
  remove(): void;
}

const KINDS: Readonly<Record<QuestionKind, string>> = {
  "short answer": "Short answer",
  "long answer": "Long answer",
  "choose one": "Choose one",
  "tick box": "Tick box",
  number: "Number",
  date: "Date",
  text: "Only text",
};

export function button(name: string, press: () => void, attributes: Readonly<Record<string, string>> = {}): HTMLButtonElement {
  const made = element("button", { type: "button", ...attributes }, name);
  made.addEventListener("click", press);
  return made;
}

/** The chosen one can be renamed by way of an empty line, which is no choice. */
function choicesField(changed: QuestionChanges["choices"]): { dom: HTMLElement; show(question: Question): void } {
  let chosen = -1;
  let isEmptied = false;
  let lines: string[] = [];
  const field = element("textarea", { rows: "3", placeholder: "One choice on each line", "aria-label": "Choices, one on each line" });
  const dom = element("div", { class: "cm-form__long" }, field);
  field.addEventListener("input", () => {
    dom.dataset.text = field.value;
    const typed = field.value.split("\n").map((line) => line.trim());
    if (typed.length !== lines.length) chosen = -1;
    lines = typed;
    const wasEmpty = isEmptied;
    isEmptied = typed[chosen] === "";
    changed(asChoices(field.value), wasEmpty && !isEmptied ? typed[chosen] : undefined);
  });
  return {
    dom,
    show({ choices, answer }) {
      showValue(field, choices.join("\n"), (typed) => asChoices(typed).join("\n"));
      dom.dataset.text = field.value;
      lines = field.value.split("\n").map((line) => line.trim());
      if (!isEmptied) chosen = answer === "" ? -1 : lines.indexOf(answer);
    },
  };
}

export function questionRow(changes: QuestionChanges): FormRow {
  const label = element("input", { type: "text", class: "cm-form__label", placeholder: "Type your question", "aria-label": "Question", autocomplete: "off" });
  label.addEventListener("input", () => changes.label(label.value));
  const kind = element("select", { "aria-label": "Kind of answer" }, ...Object.entries(KINDS).map(([value, name]) => element("option", { value }, name)));
  kind.addEventListener("change", () => changes.kind(kind.value as QuestionKind));
  const tools = element(
    "div",
    { class: "cm-form__tools" },
    kind,
    button("↑", changes.moveUp, { "aria-label": "Move up", title: "Move up" }),
    button("↓", changes.moveDown, { "aria-label": "Move down", title: "Move down" }),
    button("Remove", changes.remove),
  );
  const choices = choicesField(changes.choices);
  const limit = limitField(changes.limit);
  return {
    dom: element("div", { class: "cm-form__question cm-form__question--open" }, element("div", { class: "cm-form__ask" }, label, tools), choices.dom, limit.dom),
    show(question) {
      showValue(label, question.label, asLabel);
      kind.value = question.kind;
      choices.dom.hidden = question.kind !== "choose one";
      choices.show(question);
      limit.dom.hidden = !takesLines(question.kind);
      limit.show(question.limit);
    },
  };
}
