/**
 * A button that changes the marker of the selected lines. The button says
 * which markers go in; here is what holds for all of them. The parser reads
 * a line by the ones around it, so a style that goes over the end of a
 * selected line ends there, a marker put on an empty line stands apart from
 * the text beside it, and the lists are numbered after it.
 */

import { type ChangeSet, countColumn, EditorSelection, type EditorState, type Line } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";

import { containerEnds, TAB } from "../core/containerColumns";
import { drawnHtmlOn, isDrawnLine } from "../core/drawnWholeLine";
import { lineStructure, type LineStructure } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { textStartFrom } from "../core/textStart";
import { treeAt } from "../core/treeAt";
import { stylesEndedAfter } from "../inline/break";
import { withContentsKept } from "../structure/contentsKept";
import { indentsAfter } from "../structure/itemLines";
import { hashesOff } from "../structure/joinedHeading";
import { numbered, settledKeyEdit } from "../structure/listNumbersAfter";
import { fenceOpenedOn } from "../structure/openerText";
import type { Replacement } from "../structure/print";
import { tableStartingOn } from "../table/tableJoinGuard";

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

interface Passed {
  /** What a line the button passes over looks like. */
  empty: RegExp;
  /** The marker holds text alone: HTML stays, and an item that is a code block. */
  needsText: boolean;
}

/** The lines a button may change. Code stays as it is, and so do the empty
 *  lines around selected text or code. Of empty lines alone, the first. */
function structuredLines(state: EditorState, { empty, needsText }: Passed): SelectedLine[] {
  const lines = linesSelected(state);
  const withText = lines.filter((line) => !empty.test(line.text));
  return (withText.length > 0 ? withText : lines.slice(0, 1))
    .map((line) => ({ line, info: lineStructure(state, line) }))
    .filter(({ line, info }) => !info.inCode && (needsText ? !isDrawnLine(state, line) && !fenceOpenedOn(state, line.from) : !isDrawnLine(state, line) || drawnHtmlOn(state, line) !== null));
}

/** A marker is read as text further than this from where its line starts in
 *  the items and quotes around it. */
const WIDEST_INDENT = 3;

/** `marker` put in front of the text of a line, which can be indented further
 *  than a marker may. */
export function markerPut(state: EditorState, { line, info }: SelectedLine, marker: string): Replacement {
  const to = info.contentFrom;
  const start = containerEnds(state, { parent: treeAt(state, to).resolveInner(to, 1) })(line);
  if (countColumn(line.text, TAB, to - line.from) - start.column <= WIDEST_INDENT) return { from: to, to, insert: marker };
  // The start can be inside a tab.
  const kept = start.column - countColumn(line.text, TAB, start.index);
  return { from: line.from + start.index, to, insert: " ".repeat(kept) + marker };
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
  const marks = /^[\s>]*/.exec(line.text)![0].trimEnd();
  const isParted = (number: number) => markersHidden(state) && /^[\s>]*$/.test(line.text) && isTextBeside(state, number, line);
  return { above: isParted(line.number - 1) ? marks + state.lineBreak : "", below: quoteDepth(marked) >= quoteDepth(line.text) && isParted(line.number + 1) ? state.lineBreak + marks : "" };
}

/** The break that keeps a table right under `line` one: `edit` can make the
 *  line an item or a quote, and the header would go on in its text. */
function breakAboveTable(state: EditorState, line: Line, edit: ChangeSet): string {
  if (!markersHidden(state) || line.number === state.doc.lines) return "";
  const below = state.doc.line(line.number + 1);
  if (!tableStartingOn(state, below)) return "";
  const after = state.update({ changes: edit, filter: false }).state;
  const end = edit.mapPos(below.to, 1);
  for (let node = treeAt(after, end).resolveInner(end, -1); node.parent; node = node.parent) if (node.name === "Table") return "";
  return state.lineBreak + /^[\s>]*/.exec(line.text)![0].trimEnd();
}

/** Move a caret that a command left in front of its line's marker to the text,
 *  and one behind the backslash it put in to the front of that. Asked of the
 *  tree after the edit, which says what is a marker now. */
export function caretToText(view: EditorView): void {
  const { empty, head } = view.state.selection.main;
  const escape = treeAt(view.state, head).resolveInner(head, 0);
  const isInEscape = escape.name === "Escape" && escape.from === head - 1;
  const start = !empty ? null : isInEscape ? escape.from : textStartFrom(view.state, head);
  if (start !== null && start !== head) view.dispatch({ selection: EditorSelection.cursor(start), userEvent: "select" });
}

/** `markers`, and the indents of the lines in the items whose markers they
 *  write over. */
function withIndents(state: EditorState, own: readonly SelectedLine[], markers: readonly Replacement[]): Replacement[] {
  const starts = new Set(own.map(({ info }) => info.list?.markFrom));
  const written = new Map(markers.filter(({ from, to }) => to > from && starts.has(from)).map((marker) => [marker.from, marker]));
  const indents = indentsAfter(state, { first: own[0].line.number, last: own[own.length - 1].line.number }, written);
  // An indent goes in front of a marker put at its end.
  return [...indents, ...markers].sort((a, b) => a.from - b.from);
}

/** `edit`, which puts markers in, with what is under them kept in its items, and
 *  then the lists numbered: the numbers go by the item each line ends up in. */
function countedOn(state: EditorState, edit: ChangeSet): ChangeSet {
  const kept = markersHidden(state) ? (withContentsKept(state, edit) ?? edit) : edit;
  return numbered(state, kept, true)?.changes ?? kept;
}

/** The command that makes the changes `markers` gives for the lines selected.
 *  `isContainer` when what it puts in can hold the text beside it. `empty` and
 *  `needsText` say which lines it passes over. */
export function lineCommand(userEvent: string, markers: (state: EditorState, lines: readonly SelectedLine[]) => Replacement[], { isContainer = true, empty = /^[\s>]*$/, needsText = false } = {}): Command {
  return (view) => {
    const { state } = view;
    const lines = structuredLines(state, { empty, needsText });
    if (markers(state, lines).length === 0) return true;
    const ended = stylesEndedAfter(state, lines.flatMap(({ line }) => [line.number - 1, line.number]));
    const { state: ready } = state.update({ changes: ended, filter: false });
    const own = structuredLines(ready, { empty, needsText });
    const [{ line }] = own;
    const put = withIndents(ready, own, markers(ready, own));
    const changed = ready.changes(put);
    const around = isContainer && own.length === 1 ? breaksAround(ready, line, changed.apply(ready.doc).lineAt(changed.mapPos(line.from, -1)).text) : { above: "", below: "" };
    const { line: last } = own[own.length - 1];
    const { above } = around;
    const below = around.below || (isContainer ? breakAboveTable(ready, last, changed) : "");
    const edit = ready.changes([{ from: line.from, insert: above }, ...put, { from: last.to, insert: below }]);
    const whole = ended.compose(edit);
    // The lines in an item that move with its marker keep their reading, but
    // where they go into another item or a quote. A button always does its
    // part: with no reading to keep, only the lists are numbered.
    const selected = { first: lines[0].line.number, last: lines[lines.length - 1].line.number };
    const settled = settledKeyEdit(state, whole, selected) ?? settledKeyEdit(state, whole) ?? countedOn(state, whole);
    const hashes = hashesOff(state, settled, () => state.update({ changes: settled, filter: false }).state);
    const changes = hashes ? settled.compose(hashes) : settled;
    // The caret goes on with its text, past a marker put in front of it, and
    // stays in front of an empty line put under it.
    const lastEnd = lines[lines.length - 1].line.to;
    const moved = (pos: number) => changes.mapPos(pos, 1) - (pos === lastEnd ? below.length : 0);
    const selection = below === "" ? state.selection.map(changes, 1) : EditorSelection.create(state.selection.ranges.map(({ anchor, head }) => EditorSelection.range(moved(anchor), moved(head))), state.selection.mainIndex);
    view.dispatch({ changes, selection, userEvent });
    caretToText(view);
    return true;
  };
}
