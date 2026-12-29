/**
 * A form as the text of its block. The text is made to be read, and to be
 * written by hand:
 *
 *     Project name: Reading aloud
 *     What will you do? (long answer, max 200 words):
 *         We record twelve classes.
 *
 *         Teachers told us why.
 *     Kind of grant (one of Small, Medium, Large): Small
 *     Pupils (number): 12
 *     Start date (date): 2027-03-01
 *     [x] I have read the rules
 *
 * Its grammar, with a backslash in front of a sign that is not to be read as
 * one:
 *
 *     form     = { empty line | question }
 *     question = tick | field | text
 *     tick     = "[" [ " " | "x" | "X" ] "]" [ blank label ]
 *     field    = label [ "(" kind ")" ] ":" [ " " ] answer { answer line }
 *     text     = any other line
 *
 * Answer lines are indented, and only a short or a long answer takes them.
 * `model/FormText.lean` proves that what is written is read back, for every
 * form, and `formModel.test.ts` holds this code to it.
 */

import { type FieldKind, type Kind, type Limit, readKind, writeKind } from "./formKind";
import { escaped, indexOfPlain, isBlank, isPlain, rawOf, type Sign, signsOf, textOf, trimmed } from "./formSigns";

export type QuestionKind = FieldKind | "tick box" | "text";

export interface Question {
  readonly kind: QuestionKind;
  readonly label: string;
  /** What was answered: the choice itself, `yes` for a ticked box. */
  readonly answer: string;
  /** What there is to choose from. */
  readonly choices: readonly string[];
  /** The most a short or a long answer should have. It can have more. */
  readonly limit: Limit | null;
}

/** A question and the lines of the block it is on, the last not included. */
export interface PlacedQuestion {
  readonly question: Question;
  readonly start: number;
  readonly end: number;
}

export const TICKED = "yes";

/** A line of text that has none yet. */
const NO_LABEL = "\\";
const INDENT = /^(?: {4}|\t| {2,3})/;
/** Four: with less, a line of backticks in an answer would end the block. */
const ANSWER_INDENT = "    ";

const oneLine = (text: string): string => text.replace(/\s*[\r\n]+\s*/g, " ");
export const asLabel = (text: string): string => oneLine(text).trim();

/** What the lines `typed` one under the other are as choices. */
export const asChoices = (typed: string): string[] => typed.split("\n").map((choice) => choice.trim()).filter((choice) => choice !== "");

export const linesOf = (source: string): string[] => (source === "" ? [] : source.split("\n"));

const isEmpty = (line: string): boolean => line.trim() === "";
const isIndented = (line: string): boolean => INDENT.test(line);

const question = (kind: QuestionKind, label: string, answer = ""): Question => ({ kind, label, answer, choices: [], limit: null });

export const takesLines = (kind: QuestionKind): kind is "short answer" | "long answer" => kind === "short answer" || kind === "long answer";

function readTick(signs: readonly Sign[]): Question | null {
  const close = indexOfPlain(signs, "]");
  const mark = textOf(signs.slice(1, close));
  if (!isPlain(signs[0], "[") || !["", " ", "x", "X"].includes(mark)) return null;
  const label = signs.slice(close + 1);
  return close === -1 || (label.length > 0 && !isBlank(label[0])) ? null : question("tick box", textOf(trimmed(label)), mark.trim() === "" ? "" : TICKED);
}

/** The kind in the brackets `signs` ends with, and the label in front of them. */
function readLabel(signs: readonly Sign[]): Kind & { readonly label: string } {
  const all = trimmed(signs);
  const open = isPlain(all[all.length - 1], ")") ? all.map((sign) => isPlain(sign, "(")).lastIndexOf(true) : -1;
  const kind = open === -1 ? null : readKind(all.slice(open + 1, -1));
  if (kind) return { ...kind, label: textOf(trimmed(all.slice(0, open))) };
  return { kind: "short answer", choices: [], limit: null, label: textOf(all) };
}

/** The question on `line` alone, before any lines of its answer. */
function readLine(line: string): Question {
  const signs = signsOf(line);
  const tick = readTick(trimmed(signs));
  if (tick) return tick;
  const colon = indexOfPlain(signs, ":");
  if (colon === -1) return question("text", line.trim() === NO_LABEL ? "" : textOf(trimmed(signs)));
  const field = readLabel(signs.slice(0, colon));
  const answer = rawOf(signs.slice(colon + 1)).replace(/^ /, "");
  return { ...field, answer: field.kind === "choose one" ? answer.trim() : answer };
}

/** Where the lines of an answer that starts at `start` end. Empty lines
 *  belong to it only in front of an indented one. */
function answerEnd(lines: readonly string[], start: number): number {
  let end = start;
  for (let at = start; at < lines.length; at++) {
    if (isIndented(lines[at])) end = at + 1;
    else if (!isEmpty(lines[at])) break;
  }
  return end;
}

/** `read` with the lines `under` it as a further part of its answer. */
function withLines(read: Question, under: readonly string[]): Question {
  if (under.length === 0) return read;
  const further = under.slice(under.findIndex(isIndented)).map((line) => line.replace(INDENT, ""));
  return { ...read, kind: "long answer", answer: [...(read.answer === "" ? [] : [read.answer]), ...further].join("\n") };
}

function readQuestion(lines: readonly string[], start: number): PlacedQuestion {
  const read = readLine(lines[start]);
  const end = takesLines(read.kind) ? answerEnd(lines, start + 1) : start + 1;
  return { question: withLines(read, lines.slice(start + 1, end)), start, end };
}

export function readForm(source: string): PlacedQuestion[] {
  const lines = linesOf(source);
  const form: PlacedQuestion[] = [];
  for (let start = 0; start < lines.length; ) {
    if (isEmpty(lines[start])) {
      start += 1;
      continue;
    }
    const placed = readQuestion(lines, start);
    form.push(placed);
    start = placed.end;
  }
  return form;
}

/** A label that cannot be read as a tick box or as the end of the block. */
const writeLabel = (label: string): string => (/^[[`~]/.test(label) ? "\\" : "") + escaped(label, "\\:");

/** An empty line stays empty in front of one with text. At an end only its
 *  indent keeps it. */
function writeAnswerLines(answer: string): string[] {
  const lines = linesOf(answer);
  const last = lines.map((line) => line !== "").lastIndexOf(true);
  return lines.map((line, at) => (line === "" && at > 0 && at < last ? "" : ANSWER_INDENT + line));
}

function writeField(label: string, kind: Kind): string {
  const name = writeLabel(label);
  if (kind.kind === "short answer" && !kind.limit) {
    const bare = readLabel(signsOf(name));
    if (bare.kind === "short answer" && !bare.limit && bare.label === label) return `${name}:`;
  }
  return `${name}${name && " "}(${writeKind(kind)}):`;
}

export function writeQuestion({ kind, label: typed, answer, choices, limit }: Question): string[] {
  const label = asLabel(typed);
  if (kind === "text") return [writeLabel(label) || NO_LABEL];
  if (kind === "tick box") return [`[${answer === "" ? " " : "x"}]${label && " "}${escaped(label, "\\")}`];
  const head = writeField(label, { kind, choices, limit });
  if (kind === "long answer") return [head, ...writeAnswerLines(answer)];
  return [answer === "" ? head : `${head} ${oneLine(answer)}`];
}

/** `lines`, with the first question not indented. */
function freed(lines: readonly string[]): string[] {
  const start = lines.findIndex((line) => !isEmpty(line));
  if (start === -1) return lines.map(() => "");
  const { question: first, end } = readQuestion(lines, start);
  return [...lines.slice(0, start).map(() => ""), ...writeQuestion(first), ...lines.slice(end)];
}

/** Two parts of a form, one under the other, each read as it is alone: the
 *  first line of `below` is not taken for an answer to the last of `above`. */
export const joined = (above: readonly string[], below: readonly string[]): string[] => [...above, ...(answerEnd(below, 0) === 0 ? below : freed(below))];
