/** What can be done to a form, each as the new text of its block. Only the
 *  lines of the question it is about change. */

import { type PlacedQuestion, type Question, type QuestionKind, readForm, writeQuestion } from "./formText";

function withLines(source: string, start: number, end: number, lines: readonly string[]): string {
  const all = source === "" ? [] : source.split("\n");
  all.splice(start, end - start, ...lines);
  return all.join("\n");
}

const change = (source: string, at: number, by: (placed: PlacedQuestion) => string): string => {
  const placed = readForm(source)[at];
  return placed ? by(placed) : source;
};

export const setQuestion = (source: string, at: number, to: Partial<Question>): string =>
  change(source, at, ({ question, start, end }) => withLines(source, start, end, writeQuestion({ ...question, ...to })));

export function setKind(source: string, at: number, kind: QuestionKind): string {
  return change(source, at, ({ question }) => {
    if (kind === question.kind) return source;
    const keepsAnswer = question.kind !== "tick box" && kind !== "tick box" && kind !== "text" && kind !== "choose one";
    return setQuestion(source, at, { kind, answer: keepsAnswer ? question.answer : "" });
  });
}

/** New choices. One that was renamed stays chosen, and so does `renamed`; one
 *  that is gone does not. */
export function setChoices(source: string, at: number, choices: readonly string[], renamed?: string): string {
  return change(source, at, ({ question }) => {
    const chosen = question.choices.indexOf(question.answer);
    const isSameLength = choices.length === question.choices.length && chosen !== -1;
    const kept = choices.includes(question.answer) ? question.answer : isSameLength ? choices[chosen] : "";
    return setQuestion(source, at, { choices, answer: renamed ?? kept });
  });
}

export function addQuestion(source: string): string {
  const last = readForm(source).pop();
  const at = last ? last.end : 0;
  return withLines(source, at, source.trim() === "" ? Infinity : at, writeQuestion({ kind: "short answer", label: "", answer: "", choices: [] }));
}

export const removeQuestion = (source: string, at: number): string => change(source, at, ({ start, end }) => withLines(source, start, end, []));

/** The question at `at` in the place of the one after it. */
export function swapWithNext(source: string, at: number): string {
  const [upper, lower] = readForm(source).slice(at, at + 2);
  if (!upper || !lower) return source;
  const lines = source.split("\n");
  const between = lines.slice(upper.end, lower.start);
  return withLines(source, upper.start, lower.end, [...lines.slice(lower.start, lower.end), ...between, ...lines.slice(upper.start, upper.end)]);
}

export const clearAnswers = (source: string): string => readForm(source).reduce((text, _placed, at) => setQuestion(text, at, { answer: "" }), source);

export const hasAnswers = (source: string): boolean => readForm(source).some(({ question }) => question.answer !== "");
