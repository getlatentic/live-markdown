/** A question of a form as it is filled in: its label, and a field for the
 *  answer. */

import { element, newId, showValue } from "./element";
import { limitCount } from "./formLimit";
import { type Question, type QuestionKind, TICKED } from "./formText";

/** One question on the page. It is made once, and shown again after an edit. */
export interface FormRow {
  readonly dom: HTMLElement;
  show(question: Question): void;
}

type Answered = (answer: string) => void;

const NO_NAME = "Untitled question";
const nameOf = (label: string): string => label || NO_NAME;

const rowOf = (dom: HTMLElement, show: (question: Question) => void): FormRow => ({ dom, show });

const ISO_DATE = /^\d{4}-\d\d-\d\d$/;
const isNumber = (text: string): boolean => text.trim() !== "" && Number.isFinite(Number(text.trim().replace(/,(?=\d{3}\b)/g, "").replace(",", ".")));

function lineRow(kind: "short answer" | "number" | "date", answered: Answered): FormRow {
  const id = newId();
  const label = element("label", { for: id });
  const field = element("input", { id, type: "text", autocomplete: "off", ...(kind === "number" ? { inputmode: "decimal" } : {}) });
  const problem = element("p", { class: "cm-form__problem", id: `${id}-problem`, hidden: "" }, "This is not a number.");
  const count = limitCount(`${id}-count`);
  field.setAttribute("aria-describedby", `${problem.id} ${count.dom.id}`);
  field.addEventListener("input", () => answered(field.value));
  return rowOf(element("div", { class: `cm-form__question cm-form__question--${kind === "short answer" ? "line" : "small"}` }, label, field, problem, count.dom), (question) => {
    label.textContent = nameOf(question.label);
    // A date written some other way stays as it was written, where the
    // browser's own date field would show nothing.
    const type = kind === "date" && (question.answer === "" || ISO_DATE.test(question.answer)) ? "date" : "text";
    if (field.type !== type) field.type = type;
    showValue(field, question.answer);
    const isWrong = kind === "number" && question.answer !== "" && !isNumber(question.answer);
    field.setAttribute("aria-invalid", String(isWrong));
    problem.hidden = !isWrong;
    count.show(question.limit, question.answer);
  });
}

function longRow(answered: Answered): FormRow {
  const id = newId();
  const label = element("label", { for: id });
  const count = limitCount(`${id}-count`);
  const field = element("textarea", { id, rows: "3", "aria-describedby": count.dom.id });
  // The box behind the field holds the same text, and is what gives it its height.
  const box = element("div", { class: "cm-form__long" }, field);
  field.addEventListener("input", () => answered(field.value));
  return rowOf(element("div", { class: "cm-form__question" }, label, box, count.dom), (question) => {
    label.textContent = nameOf(question.label);
    showValue(field, question.answer);
    box.dataset.text = question.answer;
    count.show(question.limit, question.answer);
  });
}

function choiceRow(answered: Answered): FormRow {
  const name = newId();
  const legend = element("legend");
  const choices = element("div", { class: "cm-form__choices" });
  let drawn: readonly string[] | null = null;
  const draw = (all: readonly string[]): void => {
    choices.replaceChildren(
      ...all.map((choice) => {
        const field = element("input", { type: "radio", name });
        field.value = choice;
        field.addEventListener("change", () => answered(choice));
        return element("label", {}, field, choice);
      }),
    );
    if (all.length === 0) choices.append(element("p", { class: "cm-form__hint" }, "No choices yet."));
    drawn = all;
  };
  return rowOf(element("fieldset", { class: "cm-form__question" }, legend, choices), (question) => {
    legend.textContent = nameOf(question.label);
    if (drawn?.join("\n") !== question.choices.join("\n")) draw(question.choices);
    for (const field of choices.querySelectorAll("input")) field.checked = field.value === question.answer;
  });
}

function tickRow(answered: Answered): FormRow {
  const field = element("input", { type: "checkbox" });
  const name = element("span");
  field.addEventListener("change", () => answered(field.checked ? TICKED : ""));
  return rowOf(element("div", { class: "cm-form__question" }, element("label", { class: "cm-form__tick" }, field, name)), (question) => {
    name.textContent = nameOf(question.label);
    field.checked = question.answer !== "";
  });
}

function textRow(): FormRow {
  const dom = element("p", { class: "cm-form__question cm-form__text" });
  return rowOf(dom, ({ label }) => void (dom.textContent = label));
}

export function answerRow(kind: QuestionKind, answered: Answered): FormRow {
  switch (kind) {
    case "short answer":
    case "number":
    case "date":
      return lineRow(kind, answered);
    case "long answer":
      return longRow(answered);
    case "choose one":
      return choiceRow(answered);
    case "tick box":
      return tickRow(answered);
    case "text":
      return textRow();
  }
}
