/**
 * A form as the text of its block. The text is made to be read, and to be
 * written by hand:
 *
 *     Project name: Reading aloud
 *     What will you do? (long answer):
 *         We record twelve classes.
 *
 *         Teachers told us why.
 *     Kind of grant (one of Small, Medium, Large): Small
 *     Pupils (number): 12
 *     Start date (date): 2027-03-01
 *     [x] I have read the rules
 *
 * A line that is none of these is text between the questions. A sign that
 * would be read as part of the form has a backslash in front.
 */

export type QuestionKind = "short answer" | "long answer" | "choose one" | "tick box" | "number" | "date" | "text";

export interface Question {
  readonly kind: QuestionKind;
  readonly label: string;
  /** What was answered: the choice itself, `yes` for a ticked box. */
  readonly answer: string;
  /** What there is to choose from. */
  readonly choices: readonly string[];
}

/** A question and the lines of the block it is on, the last not included. */
export interface PlacedQuestion {
  readonly question: Question;
  readonly start: number;
  readonly end: number;
}

export const TICKED = "yes";

// A line here ends at a line break only, not at the other separators that `.` stops at.
const TICK_LINE = /^\[([ xX]?)\](?:\s+(.*))?$/s;
/** The label, up to the first colon with no backslash in front, and the answer. */
const LABEL_AND_ANSWER = /^((?:[^\\:]|\\.)*):(.*)$/s;
/** The kind, in brackets at the end of a label. */
const KIND = /^(.*?)\s*\((short answer|long answer|number|date|one of((?:[^()\\]|\\.)*))\)$/is;
const INDENT = /^(?: {4}|\t| {2,3})/;
/** Four: with less, a line of backticks in an answer would end the block. */
const ANSWER_INDENT = "    ";

/** A line of text that has none yet. */
const NO_LABEL = "\\";

const unescape = (text: string): string => text.replace(/\\([!-/:-@[-`{-~])/g, "$1");
const oneLine = (text: string): string => text.replace(/\s*[\r\n]+\s*/g, " ");
export const asLabel = (text: string): string => oneLine(text).trim();

/** What the lines `typed` one under the other are as choices. */
export const asChoices = (typed: string): string[] => typed.split("\n").map((choice) => choice.trim()).filter((choice) => choice !== "");

function readChoices(list: string): string[] {
  const choices = list.match(/(?:[^\\,]|\\.)+/g) ?? [];
  return choices.map((choice) => unescape(choice.trim())).filter((choice) => choice !== "");
}

const question = (kind: QuestionKind, label: string, answer = "", choices: readonly string[] = []): Question => ({ kind, label, answer, choices });

/** The question on `line` alone, before any lines of its answer. */
function readLine(line: string): Question {
  const tick = TICK_LINE.exec(line.trim());
  if (tick) return question("tick box", unescape(tick[2] ?? "").trim(), /x/i.test(tick[1]) ? TICKED : "");
  const parts = LABEL_AND_ANSWER.exec(line);
  if (!parts) return question("text", line.trim() === NO_LABEL ? "" : unescape(line.trim()));
  const answer = parts[2].replace(/^ /, "");
  const kind = KIND.exec(parts[1].trim());
  if (!kind) return question("short answer", unescape(parts[1].trim()), answer);
  const label = unescape(kind[1].trim());
  if (kind[3] !== undefined) return question("choose one", label, answer.trim(), readChoices(kind[3]));
  return question(kind[2].toLowerCase() as QuestionKind, label, answer);
}

/** Where the lines of an answer that starts at `start` end. Empty lines
 *  belong to it only between two of its lines. */
function answerEnd(lines: readonly string[], start: number): number {
  let end = start;
  for (let at = start; at < lines.length; at++) {
    if (INDENT.test(lines[at])) end = at + 1;
    else if (lines[at].trim() !== "") break;
  }
  return end;
}

function readAnswer(lines: readonly string[]): string {
  const first = lines.findIndex((line) => INDENT.test(line));
  return lines.slice(first).map((line) => line.replace(INDENT, "")).join("\n");
}

const linesOf = (source: string): string[] => (source === "" ? [] : source.split("\n"));

export function readForm(source: string): PlacedQuestion[] {
  const lines = linesOf(source);
  const form: PlacedQuestion[] = [];
  for (let start = 0; start < lines.length; ) {
    if (lines[start].trim() === "") {
      start += 1;
      continue;
    }
    const read = readLine(lines[start]);
    const takesLines = read.kind === "short answer" || read.kind === "long answer";
    const end = takesLines ? answerEnd(lines, start + 1) : start + 1;
    const under = end > start + 1 ? readAnswer(lines.slice(start + 1, end)) : "";
    const answer = under && read.answer ? `${read.answer}\n${under}` : under || read.answer;
    form.push({ question: end > start + 1 ? { ...read, kind: "long answer", answer } : read, start, end });
    start = end;
  }
  return form;
}

const escapeSlashes = (text: string): string => text.replace(/\\/g, "\\\\");
/** `text` with a backslash in front of each of `signs`, and of a backslash. */
const escape = (text: string, signs: RegExp): string => escapeSlashes(text).replace(signs, "\\$&");

/** A label that cannot be read as a tick box or as the end of the block. */
const writeLabel = (label: string): string => escape(asLabel(label), /:/g).replace(/^(?=[[`~])/, "\\");

function writeAnswerLines(answer: string): string[] {
  if (answer === "") return [];
  const lines = answer.split("\n");
  const first = lines.findIndex((line) => line !== "");
  const last = lines.length - 1 - [...lines].reverse().findIndex((line) => line !== "");
  // An empty line between two others is one. At an end only its indent keeps it.
  return lines.map((line, at) => (line === "" && first !== -1 && at > first && at < last ? "" : ANSWER_INDENT + line));
}

export function writeQuestion({ kind, label, answer, choices }: Question): string[] {
  const name = writeLabel(label);
  const line = (inBrackets: string): string => `${name}${name && inBrackets && " "}${inBrackets}:${answer === "" ? "" : ` ${oneLine(answer)}`}`;
  switch (kind) {
    case "tick box":
      return [`[${answer === "" ? " " : "x"}] ${escapeSlashes(asLabel(label))}`.trimEnd()];
    case "text":
      return [name || NO_LABEL];
    case "short answer":
      return [line(KIND.test(name) ? "(short answer)" : "")];
    case "long answer":
      return [`${name}${name && " "}(long answer):`, ...writeAnswerLines(answer)];
    case "choose one":
      return [line(`(one of ${choices.map((choice) => escape(choice, /[,():]/g)).join(", ")})`)];
    case "number":
    case "date":
      return [line(`(${kind})`)];
  }
}
