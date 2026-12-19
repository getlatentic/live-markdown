/**
 * Shift-Tab moves an item's text left, to the end of the list it lands in
 * at the margin or out of a parent that ends its list. The items after it
 * go under it; a line after that list, outside it wherever it stands, would
 * then fall under the text and join the item, so the space after the
 * marker widens to keep it out. An empty item has no space to widen. Tab
 * nesting a list's last item under an item of the list before brings the
 * line after its list under that item's text just as well.
 */

import { countColumn, type EditorState } from "@codemirror/state";

import { treeAt } from "../core/treeAt";
import { type LineChange, startsBlock, TAB } from "./itemLines";

/** What the move does to the item's first line: the column its marker
 *  ends at after it, and the space it leaves after the marker. */
export interface MarkerLine {
  readonly markEnd: number;
  readonly markEndColumn: number;
  readonly textColumn: number;
}

/**
 * The space after the marker of an item whose list ends at `listEnd`,
 * rewritten so its text starts past the first line after the list, where the move would take
 * the text to that line or past it: the change and how far the text moves.
 * Null where no line needs it; `blocked` where the space would have to
 * pass four columns, which would make the text code, or the text is code
 * already, so the item stays.
 */
export function spaceKeepingOut(state: EditorState, listEnd: number, line: MarkerLine, oldText: number): { change: LineChange; shift: number } | "blocked" | null {
  const marked = state.doc.lineAt(line.markEnd);
  const after = columnAfter(state, listEnd, quotesIn(marked.text.slice(0, line.markEnd - marked.from)));
  if (after === null || after < line.textColumn) return null;
  const end = line.markEnd - marked.from;
  const space = /^[ \t]*/.exec(marked.text.slice(end))![0];
  // Code on the marker line starts one past the marker, whatever the space.
  if (countColumn(marked.text, TAB, end + space.length) - countColumn(marked.text, TAB, end) > 4) return "blocked";
  const spaces = after + 1 - line.markEndColumn;
  if (spaces > 4) return "blocked";
  return { change: { from: line.markEnd, to: line.markEnd + space.length, insert: " ".repeat(spaces) }, shift: after + 1 - oldText };
}

/** The first line with text after a line, inside some quotes: the
 *  columns its quotes' content and its text start at, and where its text
 *  starts. */
export interface LineAfter {
  readonly content: number;
  readonly text: number;
  readonly from: number;
}

// Every item of a list asks about the same line after it: each answer is
// read once per state, as the empty lines before it may be many.
const linesAfter = new WeakMap<EditorState, Map<string, LineAfter | null>>();

/** The first line with text after `pos`'s line, inside `quotes` quotes.
 *  Null at the end of the document or past the end of those quotes, where
 *  no line joins an item in them. */
export function lineAfter(state: EditorState, pos: number, quotes: number): LineAfter | null {
  const number = state.doc.lineAt(pos).number;
  const key = `${number}:${quotes}`;
  let known = linesAfter.get(state);
  if (!known) linesAfter.set(state, (known = new Map()));
  if (!known.has(key)) known.set(key, readLineAfter(state, number, quotes));
  return known.get(key)!;
}

function readLineAfter(state: EditorState, number: number, quotes: number): LineAfter | null {
  for (let n = number + 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    const prefix = new RegExp(`^(?:[ \\t]*>[ \\t]?){${quotes}}`).exec(line.text)?.[0];
    if (prefix === undefined) return null;
    const indent = /^[ \t]*/.exec(line.text.slice(prefix.length))![0];
    if (prefix.length + indent.length === line.length) continue;
    const start = prefix.length + indent.length;
    return { content: countColumn(line.text, TAB, prefix.length), text: countColumn(line.text, TAB, start), from: line.from + start };
  }
  return null;
}

/** The column the text of the first line with text after `pos`'s line
 *  starts at, inside `quotes` quotes (`lineAfter`). */
const columnAfter = (state: EditorState, pos: number, quotes: number) => lineAfter(state, pos, quotes)?.text ?? null;

/** How many quote marks stand in `prefix`, the text before a marker. */
const quotesIn = (prefix: string) => (prefix.match(/>/g) ?? []).length;

/** Whether the first line with text after the list ending at `listEnd`,
 *  outside it, would join an empty item whose text moves to `newText`:
 *  past its marker alone, no space keeps it out. An empty line right
 *  after the item ends it where it is the list's `last` item. */
export function joinsEmptyItem(state: EditorState, listEnd: number, newText: number, last: boolean, quotes: number): boolean {
  const next = state.doc.lineAt(listEnd).number + 1;
  if (next > state.doc.lines || (last && /^[\s>]*$/.test(state.doc.line(next).text))) return false;
  const after = columnAfter(state, listEnd, quotes);
  return after !== null && after >= newText;
}

/** Whether the first line with text after the list ending at `listEnd`,
 *  inside its `quotes` quotes, stands at `column` or past it, counted from
 *  their content: under the text of an item it now follows, it would join
 *  that item. */
export function joinsAfterList(state: EditorState, listEnd: number, column: number, quotes: number): boolean {
  const after = lineAfter(state, listEnd, quotes);
  return after !== null && after.text - after.content >= column;
}

/** The leftmost column of a lazy line that could start a block among
 *  the lines from `from` to `listEnd`, items that come under a margin
 *  item's text where they stand: less than four past that text, it would
 *  start one there. Infinity where there is none. */
export function lazyBlockColumn(state: EditorState, from: number, listEnd: number): number {
  let leftmost = Infinity;
  if (from >= listEnd) return leftmost;
  for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(listEnd).number; n++) {
    const line = state.doc.line(n);
    const indent = /^[ \t>]*/.exec(line.text)![0];
    const column = countColumn(line.text, TAB, indent.length);
    if (indent.length === line.length || column >= leftmost) continue;
    let node: TreeNode | null = treeAt(state, line.from + indent.length).resolveInner(line.from + indent.length, 1);
    while (node && node.name !== "Paragraph") node = node.parent;
    if (node && node.from < line.from && startsBlock(state, line.text.slice(indent.length))) leftmost = column;
  }
  return leftmost;
}

type TreeNode = ReturnType<ReturnType<typeof treeAt>["resolveInner"]>;

