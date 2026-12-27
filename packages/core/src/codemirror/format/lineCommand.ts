/**
 * A button that changes the marker of the selected lines. The button says
 * which markers go in; here is what holds for all of them. The parser reads
 * a line by the ones around it, so a style that goes over the end of a
 * selected line ends there, a marker put on an empty line stands apart from
 * the text beside it, and the lists are numbered after it.
 */

import { type ChangeSpec, EditorSelection, type EditorState, type Line } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";

import { isDrawnLine } from "../core/drawnWholeLine";
import { lineStructure, type LineStructure } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { textStartFrom } from "../core/textStart";
import { stylesEndedAfter } from "../inline/break";
import { settledKeyEdit } from "../structure/listNumbersAfter";

export interface SelectedLine {
  readonly line: Line;
  /** What the grammar says the line is. */
  readonly info: LineStructure;
}

/** The lines selected. One the selection only ends at the start of, as after
 *  a triple click, is not. */
function linesSelected(state: EditorState): Line[] {
  const numbers = new Set<number>();
  for (const { from, to } of state.selection.ranges) {
    const first = state.doc.lineAt(from).number;
    const end = state.doc.lineAt(to);
    const last = end.number > first && end.from === to ? end.number - 1 : end.number;
    for (let number = first; number <= last; number++) numbers.add(number);
  }
  return [...numbers].map((number) => state.doc.line(number));
}

/** The lines a button may change. Code stays as it is, and so do the empty
 *  lines around selected text. */
function structuredLines(state: EditorState): SelectedLine[] {
  const lines = linesSelected(state)
    .map((line) => ({ line, info: lineStructure(state, line) }))
    .filter(({ line, info }) => !info.inCode && !isDrawnLine(state, line));
  const withText = lines.filter(({ line }) => line.text.trim() !== "");
  return withText.length > 0 ? withText : lines;
}

/** The quote marks a line starts with. */
const quoteMarks = (text: string): string => /^[\s>]*/.exec(text)![0].trim();
const quoteDepth = (text: string): number => quoteMarks(text).replace(/\s/g, "").length;

/** Whether the line `number` is text in as many quotes as `beside`. */
const isTextBeside = (state: EditorState, number: number, beside: Line): boolean => {
  if (number < 1 || number > state.doc.lines) return false;
  const line = state.doc.line(number);
  const { list, heading, inCode } = lineStructure(state, line);
  return !/^[\s>]*$/.test(line.text) && quoteDepth(line.text) === quoteDepth(beside.text) && !list && !heading && !inCode;
};

/** The line breaks that part a marker put on the empty line `line`, which is
 *  then `marked`, from the text beside it. A list with no text can not start
 *  under text, and text under it would be the item's. A quote under the line
 *  starts by itself. */
function breaksAround(state: EditorState, line: Line, marked: string): { above: string; below: string } {
  const marks = quoteMarks(line.text);
  const isParted = (number: number) => markersHidden(state) && /^[\s>]*$/.test(line.text) && isTextBeside(state, number, line);
  return { above: isParted(line.number - 1) ? marks + state.lineBreak : "", below: quoteDepth(marked) >= quoteDepth(line.text) && isParted(line.number + 1) ? state.lineBreak + marks : "" };
}

/** Move a caret that a command left in front of its line's marker to the text.
 *  Asked of the tree after the edit, which says what is a marker now. */
export function caretToText(view: EditorView): void {
  const { empty, head } = view.state.selection.main;
  const start = empty ? textStartFrom(view.state, head) : null;
  if (start !== null && start !== head) view.dispatch({ selection: EditorSelection.cursor(start), userEvent: "select" });
}

/** The command that makes the changes `markers` gives for the lines selected.
 *  `isContainer` when what it puts in can hold the text beside it. */
export function lineCommand(userEvent: string, markers: (state: EditorState, lines: readonly SelectedLine[]) => ChangeSpec[], { isContainer = true } = {}): Command {
  return (view) => {
    const { state } = view;
    const lines = structuredLines(state);
    if (markers(state, lines).length === 0) return true;
    const ended = stylesEndedAfter(state, lines.flatMap(({ line }) => [line.number - 1, line.number]));
    const { state: ready } = state.update({ changes: ended, filter: false });
    const own = structuredLines(ready);
    const [{ line }] = own;
    const changed = ready.changes(markers(ready, own));
    const { above, below } = isContainer && own.length === 1 ? breaksAround(ready, line, changed.apply(ready.doc).lineAt(changed.mapPos(line.from, -1)).text) : { above: "", below: "" };
    const edit = ready.changes([{ from: line.from, insert: above }, ...markers(ready, own), { from: line.to, insert: below }]);
    const whole = ended.compose(edit);
    const changes = settledKeyEdit(state, whole) ?? whole;
    // The caret goes on with its text, past a marker put in front of it, and
    // stays in front of an empty line put under it.
    const selection = below === "" ? state.selection.map(changes, 1) : EditorSelection.cursor(changes.mapPos(state.selection.main.head, 1) - below.length);
    view.dispatch({ changes, selection, userEvent });
    caretToText(view);
    return true;
  };
}
