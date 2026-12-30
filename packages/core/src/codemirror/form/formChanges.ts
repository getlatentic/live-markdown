/** What can be done to a form, each as the new text of its block. Only the
 *  lines of the question it is about change, unless the next would then be
 *  read as its answer. */

import { joined, linesOf, type PlacedQuestion, type Question, type QuestionKind, readForm, takesLines, writeQuestion } from "./formText";

const change = (source: string, at: number, by: (placed: PlacedQuestion, lines: readonly string[]) => readonly string[]): string => {
  const placed = readForm(source)[at];
  return placed ? by(placed, linesOf(source)).join("\n") : source;
};

export const setQuestion = (source: string, at: number, to: Partial<Question>): string =>
  change(source, at, ({ question, start, end }, lines) => joined(lines.slice(0, start), joined(writeQuestion({ ...question, ...to }), lines.slice(end))));

export function setKind(source: string, at: number, kind: QuestionKind): string {
  const question = readForm(source)[at]?.question;
  if (!question || kind === question.kind) return source;
  const keepsAnswer = question.kind !== "tick box" && kind !== "tick box" && kind !== "text" && kind !== "choose one";
  return setQuestion(source, at, { kind, answer: keepsAnswer ? question.answer : "", limit: takesLines(kind) ? question.limit : null });
}

/** New choices. One that was renamed stays chosen, and so does `renamed`; one
 *  that is gone does not. */
export function setChoices(source: string, at: number, choices: readonly string[], renamed?: string): string {
  const question = readForm(source)[at]?.question;
  if (!question) return source;
  const chosen = question.choices.indexOf(question.answer);
  const isSameLength = choices.length === question.choices.length && chosen !== -1;
  const kept = choices.includes(question.answer) ? question.answer : isSameLength ? choices[chosen] : "";
  return setQuestion(source, at, { choices, answer: renamed ?? kept });
}

export function addQuestion(source: string): string {
  const last = readForm(source).pop();
  const lines = linesOf(source);
  const added = writeQuestion({ kind: "short answer", label: "", answer: "", choices: [], limit: null });
  return (last ? joined(lines.slice(0, last.end), joined(added, lines.slice(last.end))) : added).join("\n");
}

export const removeQuestion = (source: string, at: number): string =>
  change(source, at, ({ start, end }, lines) => joined(lines.slice(0, start), lines.slice(end)));

/** The question at `at` in the place of the one after it. */
export function swapWithNext(source: string, at: number): string {
  const lower = readForm(source)[at + 1];
  if (!lower) return source;
  return change(source, at, (upper, lines) => {
    const moved = [...lines.slice(lower.start, lower.end), ...lines.slice(upper.end, lower.start)];
    return joined(lines.slice(0, upper.start), joined(moved, joined(lines.slice(upper.start, upper.end), lines.slice(lower.end))));
  });
}

export const clearAnswers = (source: string): string => readForm(source).reduce((text, _placed, at) => setQuestion(text, at, { answer: "" }), source);

export const hasAnswers = (source: string): boolean => readForm(source).some(({ question }) => question.answer !== "");
