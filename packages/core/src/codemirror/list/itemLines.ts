/**
 * The further lines of a list item, moved with it. CommonMark reads an
 * item's paragraphs, code and nested items by their column against the
 * item's text, so a marker that moves takes them all the same way.
 */

import { language } from "@codemirror/language";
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
export type LineChange = { from: number; to?: number; insert?: string };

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

/** 1 where the last `>` in front of `end` is followed by a space or tab
 *  that is the mark's own, before the marker. */
function markSpace(text: string, end: number): number {
  const mark = text.slice(0, end).lastIndexOf(">");
  return mark >= 0 && mark + 1 < end && /[ \t]/.test(text[mark + 1]) ? 1 : 0;
}

/** How a marker's change moves its text: see `textMove`. */
export interface TextMove {
  readonly shift: number;
  readonly markShift: number;
  /** How the optional space after the quote's `>`, which is the mark's
   *  and not content, changes: 1 where the marker's move makes the line
   *  write it, -1 where it takes it away. */
  readonly quoteSpace: number;
  readonly gap: LineChange | null;
}

/**
 * How an item's text moves when `change`, in front of its marker, is made
 * to its line. A tab after the marker reaches the next stop, so the text
 * moves by what the marker's move does to that stop. Where the space
 * spans five columns or more, before or after, the text is code read from
 * one past the marker, or would become code: `gap` writes the space as the
 * spaces it spanned, past which code keeps its own text (`spacesFor`), and
 * the text moves with the marker.
 * How far the marker moves, too.
 */
export function textMove(line: LineText, markEnd: number, change: LineChange): TextMove {
  const end = markEnd - line.from;
  const moved = changedLine(line, markEnd, change);
  const markShift = countColumn(moved.text, TAB, moved.end) - countColumn(line.text, TAB, end);
  const quoteSpace = markSpace(moved.text, moved.end) - markSpace(line.text, end);
  const space = /^[ \t]*/.exec(line.text.slice(end))![0];
  const before = spanAt(line.text, end, space.length);
  const after = spanAt(moved.text, moved.end, space.length);
  const onlySpace = end + space.length === line.text.length;
  if (!space.includes("\t") || onlySpace || (before <= 4 && after <= 4)) {
    return { shift: textColumn(moved.text, moved.end) - textColumn(line.text, end), markShift, quoteSpace, gap: null };
  }
  // Code after the marker starts five columns past its end.
  const code = before > 4 ? countColumn(line.text, TAB, end) + 5 : null;
  return { shift: markShift, markShift, quoteSpace, gap: { from: markEnd, to: markEnd + space.length, insert: spacesFor(line.text, end, end + space.length, code) } };
}

/**
 * The whitespace of `text` from `from` to `to` written as the spaces it
 * spans, with `shift` more, up to `code`, the column a code's own text
 * starts at: past it, a tab across that column leaves its spaces to the
 * code, and the rest stays as written, so the code reads the same.
 */
export function spacesFor(text: string, from: number, to: number, code: number | null, shift = 0): string {
  const column = (i: number) => countColumn(text, TAB, i);
  if (code === null || column(to) <= code) return " ".repeat(column(to) - column(from) + shift);
  let i = from;
  while (column(i + 1) <= code) i++;
  const across = column(i) < code ? column(i + 1) - code : 0;
  return " ".repeat(code - column(from) + shift + across) + text.slice(across > 0 ? i + 1 : i, to);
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
export function shiftItemLines(state: EditorState, item: MovedItem, shift: number, markShift = shift, into = false, quoteSpace = 0): ChangeSpec[] {
  const quotes = (state.sliceDoc(item.line.from, item.markFrom).match(/>/g) ?? []).length;
  const last = state.doc.lineAt(item.node.to).number;
  const line = state.doc.line(item.line.number);
  const markEnd = item.markFrom - line.from + (MARKER.exec(line.text.slice(item.markFrom - line.from))?.[0].length ?? 0);
  const markerOffset = item.textColumn - textColumn(line.text, markEnd);
  return shiftLines(state, { first: item.line.number + 1, last, quotes, markerLine: item.line.number, markerOffset, textColumn: item.textColumn }, shift, markShift, into, quoteSpace);
}

const MARKER = /^(?:[-+*]|\d{1,9}[.)])/;

/** Lines `first` to `last` of a block's content, inside `quotes` quote
 *  marks, whose text starts at `textColumn`. */
export interface LineRun {
  readonly first: number;
  readonly last: number;
  readonly quotes: number;
  /** How far its item's text stood before the move from where its marker
   *  line, the line before the run, shows it: a paragraph that line opens
   *  is measured with it. */
  /** The line of the marker its item's text column is measured on. */
  readonly markerLine: number;
  readonly markerOffset: number;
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
 * code's text (`codeLineMoved`). A marker that comes to write the space
 * after its quote's `>`, or stops, moves the text `quoteSpace` columns
 * more than the quote's content moves: that space is the mark's.
 */
export function shiftLines(state: EditorState, run: LineRun, shift: number, markShift = shift, into = false, quoteSpace = 0): ChangeSpec[] {
  if (shift === 0 && markShift === 0 && !into) return [];
  const prefix = new RegExp(`^(?:[ \\t]*>){${run.quotes}}`);
  const changes: ChangeSpec[] = [];
  for (let n = run.first; n <= run.last; n++) {
    const line = state.doc.line(n);
    const kept = prefix.exec(line.text)?.[0].length;
    if (kept === undefined || line.text.slice(kept).trim() === "") continue;
    changes.push(...lineMoved(state, line, kept, run, { shift, markShift, into, quoteSpace }));
  }
  if (shift < 0 || markShift < 0) changes.push(...fenceClosed(state, run, shift, null, changes));
  return changes;
}

/** The closing fence for a fence of `item`'s own that ends it without one,
 *  which its end closes: items indented in under it would otherwise join
 *  the code. A sub-item's fence its own end closes. */
export function fenceEndingItem(state: EditorState, item: { from: number; to: number; getChild(name: string): { from: number; to: number } | null }): ChangeSpec[] {
  const mark = item.getChild("ListMark");
  if (!mark) return [];
  const line = state.doc.lineAt(mark.from);
  const quotes = (line.text.slice(0, mark.from - line.from).match(/>/g) ?? []).length;
  const run = { first: line.number + 1, last: state.doc.lineAt(item.to).number, quotes, markerLine: line.number, markerOffset: 0, textColumn: textColumn(line.text, mark.to - line.from) };
  return fenceClosed(state, run, 0, item.from);
}

/** A fence that ends the run without its closing fence, which the run's
 *  end closed: moved left, the lines after it would join it, so it is
 *  closed where it ends, at its opening fence's new column. It may open on
 *  the line before the run, the item's marker line, as the item's text.
 *  With an `owner` item, only a fence directly in it. */
function fenceClosed(state: EditorState, run: LineRun, shift: number, owner: number | null = null, moved: readonly ChangeSpec[] = []): ChangeSpec[] {
  if (run.last >= state.doc.lines) return [];
  const last = state.doc.line(run.last);
  let fence: CodeNode | null = treeAt(state, last.to).resolveInner(last.to, -1);
  while (fence && fence.name !== "FencedCode") fence = fence.parent;
  const open = fence?.firstChild;
  const close = fence?.lastChild;
  const opened = open && state.doc.lineAt(open.from);
  const closed = close?.name === "CodeMark" && close.from !== open?.from;
  if (!fence || !open || !opened || closed || opened.number < run.first - 1 || state.doc.lineAt(fence.to).number !== run.last) return [];
  if (owner !== null && fence.parent?.from !== owner) return [];
  // In a quote of its own, the quote's end closes it, wherever it moves.
  if ((opened.text.slice(0, open.from - opened.from).match(/>/g) ?? []).length > run.quotes) return [];
  const prefix = new RegExp(`^(?:[ \\t]*>){${run.quotes}}`).exec(opened.text)?.[0] ?? "";
  // Written with the optional space after `>` the opener's line may omit,
  // so the fence stands as far into the quote's content as the opener.
  // On the marker line, right after the marker, the fence is the item's text,
  // wherever that line now stands.
  const itemText = opened.number < run.first && ITEM_START.test(opened.text.slice(0, open.from - opened.from));
  const column = itemText ? run.textColumn + shift : openedColumn(state, opened, open.from, moved, shift, run.first);
  const inside = column - contentStart(opened.text, run.quotes);
  const indent = `${run.quotes > 0 ? " " : ""}${" ".repeat(Math.max(0, inside))}`;
  return [{ from: last.to, insert: `\n${prefix}${indent}${state.sliceDoc(open.from, open.to)}` }];
}

/** Everything before a fence that is its own item's text: quote marks, then one marker. */
const ITEM_START = /^(?:[ \t]*>)*[ \t]*(?:[-+*]|\d{1,9}[.)])[ \t]*$/;

/** The column the fence mark at `at` on `opened` stands at once the lines
 *  of the run are moved: where they changed its line, the line as written
 *  again; a line the run leaves where it stands keeps its column. */
function openedColumn(state: EditorState, opened: Line, at: number, moved: readonly ChangeSpec[], shift: number, first: number): number {
  const column = countColumn(opened.text, TAB, at - opened.from);
  if (opened.number < first) return column + shift;
  const set = state.changes(moved);
  const line = set.apply(state.doc).lineAt(set.mapPos(at, 1));
  return countColumn(line.text, TAB, set.mapPos(at, 1) - line.from);
}

const LIST_MARKER = /^(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)/;

/** One line of `run`, moved past its first `kept` characters: see
 *  `shiftLines`. */
/** How far a run moves: its text `shift`, its marker `markShift`, and
 *  whether the item moves `into` an item before it. */
interface RunMove {
  readonly shift: number;
  readonly markShift: number;
  readonly into: boolean;
  readonly quoteSpace: number;
}

function lineMoved(state: EditorState, line: Line, kept: number, run: LineRun, move: RunMove): ChangeSpec[] {
  const { shift } = move;
  const contentShift = shift - move.quoteSpace;
  const indent = /^[ \t]*/.exec(line.text.slice(kept))![0];
  const code = contentShift === 0 ? null : codeLineMoved(state, line, kept, indent, contentShift);
  if (code) return [code];
  const runFrom = line.from + kept;
  const runTo = runFrom + indent.length;
  const from = countColumn(line.text, TAB, kept);
  const now = countColumn(line.text, TAB, kept + indent.length);
  // Relative to where the quote's content starts, which a line may write
  // one column nearer by omitting the space after `>`.
  const lazy = now - contentStart(line.text, run.quotes) < run.textColumn - contentStart(state.doc.line(run.markerLine).text, run.quotes);
  if (!lazy && contentShift === 0) return [];
  const wanted = lazy ? lazyColumn(state, line.text.slice(kept + indent.length), now, run, paragraphColumn(state, runTo, run), move) : now + contentShift;
  if (wanted === null) return [];
  // No line moves past its own start, where its container's prefix ends.
  const column = Math.max(wanted, from);
  if (column === now) return [];
  let change: LineChange;
  if (indent.includes("\t")) change = { from: runFrom, to: runTo, insert: " ".repeat(column - from) };
  else if (column > now) change = { from: runTo, insert: " ".repeat(column - now) };
  else change = { from: runTo + column - now, to: runTo };
  const gap = markerGap(state, line, runTo, change, column - now);
  return [change, ...(gap ? [gap] : []), ...tabsAfterQuote(line, runTo - line.from)];
}

/** The tabs in the whitespace after the quote marks of the text past
 *  `from` are written again as the spaces they span, since a line that
 *  moves puts them at other columns where they span other widths. */
function tabsAfterQuote(line: Line, from: number): ChangeSpec[] {
  const found = /^[ \t]*(?:>[ \t]*)+/.exec(line.text.slice(from));
  if (!found) return [];
  const changes: ChangeSpec[] = [];
  for (let at = from; at < from + found[0].length; at++) {
    if (line.text[at] !== "\t") continue;
    const width = TAB - (countColumn(line.text, TAB, at) % TAB);
    changes.push({ from: line.from + at, to: line.from + at + 1, insert: " ".repeat(width) });
  }
  return changes;
}

/** The column where the content of the quotes `run` stands in starts on
 *  `text`: past the optional space or tab after the last `>`, which a line
 *  may omit. */
function contentStart(text: string, quotes: number): number {
  if (quotes === 0) return 0;
  const marks = new RegExp(`^(?:[ \\t]*>){${quotes}}`).exec(text)?.[0] ?? "";
  return countColumn(marks, TAB, marks.length) + (/[ \t]/.test(text[marks.length] ?? "") ? 1 : 0);
}

/** The column the paragraph the lazy line at `pos` continues starts at,
 *  before the move: the item's own, or a sub-item's above it. */
function paragraphColumn(state: EditorState, pos: number, run: LineRun): number {
  let node: CodeNode | null = treeAt(state, pos).resolveInner(pos, 1);
  while (node && node.name !== "Paragraph") node = node.parent;
  if (!node) return run.textColumn;
  const start = state.doc.lineAt(node.from);
  const offset = start.number === run.first - 1 ? run.markerOffset : 0;
  return countColumn(start.text, TAB, node.from - start.from) + offset;
}

/**
 * Where a lazy line of a moving item goes: left of the item's text it
 * continues a paragraph that starts above it. Text that could start a
 * block, such as a list marker or a fence, goes four past that paragraph's
 * text, where only the paragraph takes it, wherever the item moves in, or
 * the text comes to stand at it moving out. Other text stays moving out
 * (null); moving in it goes to the item's text, or the list the item
 * moves into would take it; where a tab keeps the text in place, as far
 * right as the marker.
 */
function lazyColumn(state: EditorState, text: string, now: number, run: LineRun, paragraph: number, { shift, markShift, into }: RunMove): number | null {
  const movesIn = into || Math.max(shift, markShift) > 0;
  const column = !movesIn ? now : shift === 0 ? now + Math.max(0, markShift) : run.textColumn + shift;
  if (startsBlock(state, text) && (movesIn || now >= run.textColumn + shift)) return Math.max(column, paragraph + shift + 4);
  return movesIn ? column : null;
}

/** `text` could start a block of its own: a list marker, which a list
 *  the line falls in takes as an item whatever its number, or anything
 *  that would end a paragraph above it. */
export function startsBlock(state: EditorState, text: string): boolean {
  const parser = state.facet(language)?.parser;
  if (!parser || LIST_MARKER.test(text)) return true;
  const doc = `p\n${text}`;
  const first = parser.parse(doc).topNode.firstChild;
  return !(first?.name === "Paragraph" && first.to === doc.length && first.nextSibling === null);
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
  return { from: line.from + kept, to: at, insert: spacesFor(line.text, kept, kept + indent.length, start, shift) };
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

/** A marker at `markFrom` of a line whose indent `change` moves by
 *  `shift` columns: the space after it rewritten where a tab in it would
 *  take its text another way than its lines go, as `textMove` writes it,
 *  or as the spaces it spans. Null for a line with no marker there. */
function markerGap(state: EditorState, line: Line, markFrom: number, change: LineChange, shift: number): ChangeSpec | null {
  const node = treeAt(state, markFrom).resolveInner(markFrom, 1);
  if (node.name !== "ListMark" || node.from !== markFrom) return null;
  const moved = textMove(line, node.to, change);
  if (moved.gap || moved.shift === shift) return moved.gap;
  const end = node.to - line.from;
  const space = /^[ \t]*/.exec(line.text.slice(end))![0];
  return { from: node.to, to: node.to + space.length, insert: spacesFor(line.text, end, end + space.length, null) };
}
