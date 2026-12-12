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
 * How far the marker moves, too.
 */
export function textMove(line: LineText, markEnd: number, change: LineChange): { shift: number; markShift: number; gap: LineChange | null } {
  const end = markEnd - line.from;
  const moved = changedLine(line, markEnd, change);
  const markShift = countColumn(moved.text, TAB, moved.end) - countColumn(line.text, TAB, end);
  const space = /^[ \t]*/.exec(line.text.slice(end))![0];
  const before = spanAt(line.text, end, space.length);
  const after = spanAt(moved.text, moved.end, space.length);
  const onlySpace = end + space.length === line.text.length;
  if (!space.includes("\t") || onlySpace || before > 4 === after > 4) {
    return { shift: textColumn(moved.text, moved.end) - textColumn(line.text, end), markShift, gap: null };
  }
  return { shift: markShift, markShift, gap: { from: markEnd, to: markEnd + space.length, insert: " ".repeat(before) } };
}

/** The slice of an item the move reads: its node's end, its first line,
 *  where its marker starts, and the column its text starts at. */
export interface MovedItem {
  readonly node: { readonly to: number };
  readonly line: { readonly from: number; readonly number: number };
  readonly markFrom: number;
  readonly textColumn: number;
}

/** Changes that move every further line of `item` by `shift` columns, its
 *  marker having moved `markShift`, as `shiftLines` moves them. */
export function shiftItemLines(state: EditorState, item: MovedItem, shift: number, markShift = shift): ChangeSpec[] {
  const quotes = (state.sliceDoc(item.line.from, item.markFrom).match(/>/g) ?? []).length;
  const last = state.doc.lineAt(item.node.to).number;
  return shiftLines(state, { first: item.line.number + 1, last, quotes, textColumn: item.textColumn }, shift, markShift);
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
 * marks they stand in, its item's marker having moved `markShift`. A lazy
 * line, written without those marks or left of the text, continues its
 * paragraph: it stays as the item moves out, and moves in with the item.
 * Moving out, a
 * fence the run's end closed is closed where it ends (`fenceClosed`). An
 * indent of spaces changes at its end, so a caret in it keeps its place;
 * one with a tab is written again as spaces, and a code line keeps its
 * code's text (`codeLineMoved`).
 */
export function shiftLines(state: EditorState, run: LineRun, shift: number, markShift = shift): ChangeSpec[] {
  if (shift === 0 && markShift === 0) return [];
  const prefix = new RegExp(`^(?:[ \\t]*>){${run.quotes}}`);
  const changes: ChangeSpec[] = [];
  for (let n = run.first; n <= run.last; n++) {
    const line = state.doc.line(n);
    const kept = prefix.exec(line.text)?.[0].length;
    if (kept === undefined || line.text.slice(kept).trim() === "") continue;
    const indent = /^[ \t]*/.exec(line.text.slice(kept))![0];
    const code = shift === 0 ? null : codeLineMoved(state, line, kept, indent, shift);
    if (code) {
      changes.push(code);
      continue;
    }
    const runFrom = line.from + kept;
    const runTo = runFrom + indent.length;
    const from = countColumn(line.text, TAB, kept);
    const now = countColumn(line.text, TAB, kept + indent.length);
    // Left of the text, a line is lazy text of the item. Moved in, it goes
    // to the item's text, or the list it moves into would take it. Where a
    // tab keeps the text in place, it moves as far as the marker, so it
    // stands to the containers around it as it did and stays lazy text.
    const lazy = now < run.textColumn;
    if (lazy ? Math.max(shift, markShift) <= 0 : shift === 0) continue;
    const column = !lazy ? now + shift : shift === 0 ? now + markShift : run.textColumn + shift;
    if (indent.includes("\t")) changes.push({ from: runFrom, to: runTo, insert: " ".repeat(column - from) });
    else if (column > now) changes.push({ from: runTo, insert: " ".repeat(column - now) });
    else changes.push({ from: runTo + column - now, to: runTo });
    const gap = tabAfterMarker(state, line, runTo - line.from, shift);
    if (gap) changes.push(gap);
  }
  if (shift < 0 || markShift < 0) changes.push(...fenceClosed(state, run, shift));
  return changes;
}

/** A fence that ends the run without its closing fence, which the run's
 *  end closed: moved left, the lines after it would join it, so it is
 *  closed where it ends, at its opening fence's new column. It may open on
 *  the line before the run, the item's marker line, which moves as far. */
function fenceClosed(state: EditorState, run: LineRun, shift: number): ChangeSpec[] {
  if (run.last >= state.doc.lines) return [];
  const last = state.doc.line(run.last);
  let fence: CodeNode | null = treeAt(state, last.to).resolveInner(last.to, -1);
  while (fence && fence.name !== "FencedCode") fence = fence.parent;
  const open = fence?.firstChild;
  const close = fence?.lastChild;
  const opened = open && state.doc.lineAt(open.from);
  const closed = close?.name === "CodeMark" && close.from !== open?.from;
  if (!fence || !open || !opened || closed || opened.number < run.first - 1 || state.doc.lineAt(fence.to).number !== run.last) return [];
  // In a quote of its own, the quote's end closes it, wherever it moves.
  if ((opened.text.slice(0, open.from - opened.from).match(/>/g) ?? []).length > run.quotes) return [];
  const prefix = new RegExp(`^(?:[ \\t]*>){${run.quotes}}`).exec(opened.text)?.[0] ?? "";
  const column = countColumn(opened.text, TAB, open.from - opened.from) + shift;
  const indent = " ".repeat(Math.max(0, column - countColumn(prefix, TAB, prefix.length)));
  return [{ from: last.to, insert: `\n${prefix}${indent}${state.sliceDoc(open.from, open.to)}` }];
}

/**
 * A code line whose indent holds a tab, moved by `shift` columns: the
 * indent up to where its code starts is written as spaces, a tab across
 * that column gives the code the spaces past it, and the code's own text
 * stays as written, so it reads the same. Null for any other line.
 */
function codeLineMoved(state: EditorState, line: Line, kept: number, indent: string, shift: number): ChangeSpec | null {
  const at = line.from + kept + indent.length;
  const text = indent.includes("\t") ? treeAt(state, at).resolveInner(at, 1) : null;
  const start = text?.name === "CodeText" && text.parent ? codeColumn(state, text.parent) : null;
  if (start === null || countColumn(line.text, TAB, kept + indent.length) <= start) return null;
  const column = (i: number) => countColumn(line.text, TAB, kept + i);
  let i = 0;
  while (column(i + 1) <= start) i++;
  const across = column(i) < start ? column(i + 1) - start : 0;
  const own = " ".repeat(across) + indent.slice(across > 0 ? i + 1 : i);
  return { from: line.from + kept, to: at, insert: " ".repeat(start + shift - column(0)) + own };
}

/** The slice of a code block's node the move reads. */
type CodeNode = {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly parent: CodeNode | null;
  readonly firstChild: { readonly name: string; readonly from: number; readonly to: number } | null;
  readonly lastChild: { readonly name: string; readonly from: number; readonly to: number } | null;
  getChild(name: string): { from: number; to: number } | null;
};

/** The column `code`'s lines start at: its fence's, or four past the text
 *  of the item an indented block stands in. Null for one in no item. */
function codeColumn(state: EditorState, code: CodeNode): number | null {
  if (code.name === "FencedCode") {
    const fence = state.doc.lineAt(code.from);
    return countColumn(fence.text, TAB, code.from - fence.from);
  }
  let item = code.parent;
  while (item && item.name !== "ListItem") item = item.parent;
  const mark = item?.getChild("ListMark");
  if (code.name !== "CodeBlock" || !mark) return null;
  const marked = state.doc.lineAt(mark.from);
  return textColumn(marked.text, mark.to - marked.from) + 4;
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
