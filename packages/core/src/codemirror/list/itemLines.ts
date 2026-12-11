/**
 * The further lines of a list item, moved with it. CommonMark reads an
 * item's paragraphs, code and nested items by their column against the
 * item's text, so a marker that moves takes them all the same way.
 */

import { type ChangeSpec, countColumn, type EditorState, type Line } from "@codemirror/state";

import { treeAt } from "../core/treeAt";

/** Tab stops every four columns, as CommonMark reads them. */
export const TAB = 4;

/**
 * The column an item's text starts at, on a line whose marker ends at
 * `markEnd`: past the spaces after the marker, or one past the marker
 * when they reach five columns or nothing follows them.
 */
export function textColumn(text: string, markEnd: number): number {
  const mark = countColumn(text, TAB, markEnd);
  const spaces = /^[ \t]*/.exec(text.slice(markEnd))![0];
  if (spaces === "" || markEnd + spaces.length === text.length) return mark + 1;
  const column = countColumn(text, TAB, markEnd + spaces.length);
  return column - mark > 4 ? mark + 1 : column;
}

type LineText = { readonly from: number; readonly text: string };
type LineChange = { from: number; to?: number; insert?: string };

/** The line's text, and where its marker ends in it, once `change` is
 *  made in front of the marker. */
function changedLine(line: LineText, markEnd: number, change: LineChange): { text: string; end: number } {
  const from = change.from - line.from;
  const to = (change.to ?? change.from) - line.from;
  const insert = change.insert ?? "";
  return { text: line.text.slice(0, from) + insert + line.text.slice(to), end: markEnd - line.from + insert.length - (to - from) };
}

/** The columns `length` characters of space from `end` span. */
const spanAt = (text: string, end: number, length: number): number => countColumn(text, TAB, end + length) - countColumn(text, TAB, end);

/**
 * How an item's text moves when `change`, in front of its marker, is made
 * to its line. A tab after the marker reaches the next stop, so the text
 * moves by what the marker's move does to that stop. Where that would
 * take the space after the marker to five columns or more, or back under
 * five, and so turn the text into code or code into text, `gap` writes
 * the space as the spaces it spanned and the text moves with the marker.
 */
export function textMove(line: LineText, markEnd: number, change: LineChange): { shift: number; gap: LineChange | null } {
  const end = markEnd - line.from;
  const moved = changedLine(line, markEnd, change);
  const space = /^[ \t]*/.exec(line.text.slice(end))![0];
  const before = spanAt(line.text, end, space.length);
  const after = spanAt(moved.text, moved.end, space.length);
  const onlySpace = end + space.length === line.text.length;
  if (!space.includes("\t") || onlySpace || before > 4 === after > 4) {
    return { shift: textColumn(moved.text, moved.end) - textColumn(line.text, end), gap: null };
  }
  const shift = countColumn(moved.text, TAB, moved.end) - countColumn(line.text, TAB, end);
  return { shift, gap: { from: markEnd, to: markEnd + space.length, insert: " ".repeat(before) } };
}

/** The slice of an item the move reads: its node's end, its first line,
 *  where its marker starts, and the column its text starts at. */
export interface MovedItem {
  readonly node: { readonly to: number };
  readonly line: { readonly from: number; readonly number: number };
  readonly markFrom: number;
  readonly textColumn: number;
}

/** Changes that move every further line of `item` by `shift` columns, as
 *  `shiftLines` moves them. */
export function shiftItemLines(state: EditorState, item: MovedItem, shift: number): ChangeSpec[] {
  const quotes = (state.sliceDoc(item.line.from, item.markFrom).match(/>/g) ?? []).length;
  const last = state.doc.lineAt(item.node.to).number;
  return shiftLines(state, { first: item.line.number + 1, last, quotes, textColumn: item.textColumn }, shift);
}

/** Lines `first` to `last` of a block's content, inside `quotes` quote
 *  marks, whose text starts at `textColumn`. */
export interface LineRun {
  readonly first: number;
  readonly last: number;
  readonly quotes: number;
  readonly textColumn: number;
}

/**
 * Changes that move the lines of `run` by `shift` columns, after the quote
 * marks they stand in. A lazy line, written without those marks or left of
 * the text, continues its paragraph wherever it stands, and stays. An
 * indent of spaces changes at its end, so a caret in it keeps its place;
 * one with a tab is written again as spaces. A code line's indent past the
 * text is the code's own, and stays as written.
 */
export function shiftLines(state: EditorState, run: LineRun, shift: number): ChangeSpec[] {
  if (shift === 0) return [];
  const prefix = new RegExp(`^(?:[ \\t]*>){${run.quotes}}`);
  const changes: ChangeSpec[] = [];
  for (let n = run.first; n <= run.last; n++) {
    const line = state.doc.line(n);
    const kept = prefix.exec(line.text)?.[0].length;
    if (kept === undefined || line.text.slice(kept).trim() === "") continue;
    const indent = containerIndent(state, line, kept, run.textColumn);
    const runFrom = line.from + kept;
    const runTo = runFrom + indent.length;
    const from = countColumn(line.text, TAB, kept);
    const now = countColumn(line.text, TAB, kept + indent.length);
    // Left of the text, a line is lazy text of the item. Moved in, it goes
    // to the item's text, or the list it moves into would take it.
    const lazy = now < run.textColumn;
    if (lazy && shift < 0) continue;
    const column = lazy ? run.textColumn + shift : now + shift;
    if (indent.includes("\t")) changes.push({ from: runFrom, to: runTo, insert: " ".repeat(column - from) });
    else if (column > now) changes.push({ from: runTo, insert: " ".repeat(column - now) });
    else changes.push({ from: runTo + column - now, to: runTo });
    const gap = tabAfterMarker(state, line, runTo - line.from, shift);
    if (gap) changes.push(gap);
  }
  return changes;
}

/** The indent of `line` after its first `kept` characters that moves:
 *  all of it, but on a code line only up to `textColumn`, where the code
 *  starts, when a character ends there. */
function containerIndent(state: EditorState, line: Line, kept: number, textColumn: number): string {
  const indent = /^[ \t]*/.exec(line.text.slice(kept))![0];
  if (!indent.includes("\t")) return indent;
  const node = treeAt(state, line.from + kept + indent.length).resolveInner(line.from + kept + indent.length, 1);
  if (node.name !== "CodeText") return indent;
  for (let i = 0; i <= indent.length; i++) {
    if (countColumn(line.text, TAB, kept + i) === textColumn) return indent.slice(0, i);
  }
  return indent;
}

/** A tab after the list marker of a line moved by `shift` columns reaches
 *  another stop, and with it the item's text column would move: it is
 *  written as the spaces it spanned. Code and text keep their tabs. */
function tabAfterMarker(state: EditorState, line: Line, markAt: number, shift: number): ChangeSpec | null {
  const node = treeAt(state, line.from + markAt).resolveInner(line.from + markAt, 1);
  if (node.name !== "ListMark" || node.from !== line.from + markAt) return null;
  const end = node.to - line.from;
  const space = /^[ \t]*/.exec(line.text.slice(end))![0];
  if (!space.includes("\t")) return null;
  const spanned = countColumn(line.text, TAB, end + space.length) - countColumn(line.text, TAB, end);
  const moved = " ".repeat(countColumn(line.text, TAB, end) + shift) + space;
  if (countColumn(moved, TAB, moved.length) - countColumn(line.text, TAB, end) - shift === spanned) return null;
  return { from: line.from + end, to: line.from + end + space.length, insert: " ".repeat(spanned) };
}
