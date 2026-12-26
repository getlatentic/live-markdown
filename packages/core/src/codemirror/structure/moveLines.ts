/**
 * Lines moved past the ones beside them, or copied. The lists are numbered as
 * after any edit, and the parser then reads the result: every line reads as
 * it did, in its new place, or nothing moves.
 */

import type { ChangeSet, EditorState } from "@codemirror/state";

import { inlineOnLine } from "./inlineOnLine";
import { type Way, unitToCopy, unitToMove } from "./blockUnit";
import type { ModelLine } from "./model";
import { readSpan } from "./read";
import { settle } from "./settle";
import { inGrowingWindow, type Lines } from "./window";

const linesIn = ({ first, last }: Lines): number => last - first + 1;

/** What a reader sees of a line, whatever number its item has. */
const seen = (line: ModelLine): string => `${line.containers.map((each) => (each.kind === "item" ? (each.list.ordered ? "1" : "-") : ">")).join("")}|${line.marks.size}|${line.leaf}|${line.text.trim()}`;

const readLines = (state: EditorState, { first, last }: Lines): string[] =>
  readSpan(state, first, last).lines.map((line, i) => `${seen(line)}|${inlineOnLine(state, first + i, line)}`);

/** `edit` of the lines `own` with the lists numbered, where its lines then
 *  read as `expected`. `gap` lines of it are new empty ones. */
function settled(state: EditorState, edit: ChangeSet, own: Lines, expected: readonly string[]): ChangeSet | null {
  const done = inGrowingWindow(state, own, (window) => settle(state, edit, own, window, { addsCode: true, escapes: false, keepsCounted: true }));
  if (!done) return null;
  const after = state.update({ changes: done.changes }).state;
  const read = readLines(after, { first: own.first, last: own.first + expected.length - 1 });
  return expected.every((line, i) => line === read[i] || (line === BLANK && isEmpty(after, own.first + i))) ? done.changes : null;
}

const BLANK = "";
const isEmpty = (state: EditorState, number: number): boolean => /^[ \t>]*$/.test(state.doc.line(number).text);

/** The quote marks an empty line beside the line `number` needs to stay in its quote. */
const emptyBeside = (state: EditorState, number: number): string => /^(?:[ \t]*>)*/.exec(state.doc.line(number).text)![0];

const source = (state: EditorState, { first, last }: Lines): string => (last < first ? "" : state.sliceDoc(state.doc.line(first).from, state.doc.line(last).to));

/** The lines selected in `state`: a selection to the start of a line, as a
 *  triple click makes, does not take that line. */
export function selectedLines(state: EditorState): Lines {
  const { from, to } = state.selection.main;
  const first = state.doc.lineAt(from).number;
  const end = state.doc.lineAt(to);
  return { first, last: end.number > first && end.from === to ? end.number - 1 : end.number };
}

/** Where a place in the lines `selected` is after `changes`. The end of a
 *  selection of whole lines stands on the line below them, and goes with them. */
export function carried(state: EditorState, changes: ChangeSet, selected: Lines, pos: number, way: Way): number {
  const end = state.doc.line(selected.last).to;
  if (pos <= end) return changes.mapPos(pos, way === "down" ? 1 : -1);
  return Math.min(changes.mapPos(end, end === state.doc.line(selected.last).from && way === "down" ? 1 : -1) + 1, changes.newLength);
}

/** The unit selected moved past the lines beside it; null where it can not. */
export function moveLines(state: EditorState, way: Way): ChangeSet | null {
  const { lines, beside } = unitToMove(state, selectedLines(state), way);
  if (!beside) return null;
  const [upper, lower] = way === "down" ? [lines, beside] : [beside, lines];
  const gap = { first: upper.last + 1, last: lower.first - 1 };
  const own = { first: upper.first, last: lower.last };
  const read = readLines(state, own);
  const at = (part: Lines) => read.slice(part.first - own.first, part.last - own.first + 1);
  const swapped = (between: readonly string[]) => [...at(lower), ...between.map(() => BLANK), ...at(upper)];
  const gaps = linesIn(gap) > 0 ? [source(state, gap).split(state.lineBreak)] : [[], [emptyBeside(state, lower.first)]];
  for (const between of gaps) {
    const changes = settled(state, swap(state, lines, beside, between), own, swapped(between));
    if (changes) return changes;
  }
  return null;
}

/** The lines `beside` written on the other side of `lines`, which stay as
 *  they are for the caret in them, with `between` in the middle. */
function swap(state: EditorState, lines: Lines, beside: Lines, between: readonly string[]): ChangeSet {
  const text = source(state, beside);
  const start = state.doc.line(lines.first).from;
  const end = state.doc.line(lines.last).to;
  if (beside.first > lines.last) return state.changes([{ from: start, insert: `${[text, ...between].join("\n")}\n` }, { from: end, to: state.doc.line(beside.last).to }]);
  return state.changes([{ from: state.doc.line(beside.first).from, to: start }, { from: end, insert: `\n${[...between, text].join("\n")}` }]);
}

/** The unit selected written once more, the caret in the lower one for
 *  "down"; null where the copy would read in another way. */
export function copyLines(state: EditorState, way: Way): ChangeSet | null {
  const lines = unitToCopy(state, selectedLines(state));
  const text = source(state, lines);
  const read = readLines(state, lines);
  for (const between of [[], [emptyBeside(state, lines.first)]]) {
    const insert = way === "down" ? [text, ...between, ""] : ["", ...between, text];
    const from = way === "down" ? state.doc.line(lines.first).from : state.doc.line(lines.last).to;
    const changes = settled(state, state.changes({ from, insert: insert.join("\n") }), lines, [...read, ...between.map(() => BLANK), ...read]);
    if (changes) return changes;
  }
  return null;
}
