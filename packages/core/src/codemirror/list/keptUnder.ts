/**
 * What an outdented item takes under its text: the items after it in its
 * list, and its parent's later content.
 */

import { type ChangeSpec, countColumn, type EditorState, type Line } from "@codemirror/state";

import { treeAt } from "../core/treeAt";

import { type ItemNode, itemAfter, lastPart, markOf } from "./itemNumbers";
import { type LineRun, shiftItemLines, shiftLines, TAB, textColumn, textMove } from "./itemLines";
import { markColumn, type NodeLike, parentItem, quoteSpace } from "./listNodes";
import { lazyBlockColumn, lineAfter } from "./keptOutside";
import { endsBefore } from "./outdentNumbers";

/** The items after an outdented `item` in its list, moved to its text at
 *  `column` where they stand left of it, or four or more past it, where
 *  they would be its paragraph's text: they stay a level under it, as
 *  under a parent of any width. None move where it had no
 *  parent, whose level then stays, where the next item opens empty right
 *  after a paragraph, where
 *  `item` is empty and ends at an empty line before it, or where it is
 *  selected up to `selectedTo` and moves itself. How far they move, the
 *  changes, and whether they are `taken` under it; the shift is the last
 *  one's; `blocked` where one that
 *  stays has a lazy line that would start a block there. */
export function restKeptNested(state: EditorState, item: NodeLike, column: number, selectedTo: number): { changes: ChangeSpec[]; shift: number; taken: boolean } | "blocked" {
  const first = itemAfter(item);
  // An item that opens empty cannot interrupt the moved item's paragraph.
  const content = first?.firstChild?.nextSibling;
  const opensList = first !== null && ((content != null && state.doc.lineAt(content.from).number === state.doc.lineAt(markOf(first)).number) || !afterParagraph(state, markOf(first)));
  if (!first || !parentItem(item) || !opensList || markOf(first) <= selectedTo || endsBefore(state, item, markOf(first))) return { changes: [], shift: 0, taken: false };
  const changes: ChangeSpec[] = [];
  // Items after one that moves move to its column: left where they stand,
  // one 3 columns past it would nest under it.
  // One that stands at the text of the item's closing sub-list would be
  // that sub-item's child.
  const subText = subTextOf(state, item as ItemNode, column);
  let moving = false;
  let lastShift = 0;
  for (let next: ItemNode | null = first; next; next = itemAfter(next)) {
    const shift = column - markColumn(state, next);
    lastShift = moving || !(shift <= 0 && shift > -4 && markColumn(state, next) < subText) ? shift : 0;
    if (shift <= 0 && shift > -4 && markColumn(state, next) < subText && !moving) {
      // Staying, its lazy lines would sit nearer the item's text.
      if (lazyBlockColumn(state, markOf(next), next.to) < column + 4) return "blocked";
      continue;
    }
    moving = true;
    if (shift === 0) continue;
    const markFrom = markOf(next);
    const line = state.doc.lineAt(markFrom);
    const markEnd = next.getChild("ListMark")!.to;
    const change = shift > 0 ? { from: markFrom, insert: " ".repeat(shift) } : indentTo(line, markFrom, column);
    const moved = textMove({ from: line.from, text: line.text }, markEnd, change);
    const lines = { node: next, line, markFrom, textColumn: textColumn(line.text, markEnd - line.from) };
    changes.push(change, ...(moved.gap ? [moved.gap] : []), ...shiftItemLines(state, lines, moved.shift, moved.markShift, false, moved.quoteSpace));
  }
  return { changes, shift: lastShift, taken: true };
}

/** The line before the one `pos` is on ends a paragraph. */
function afterParagraph(state: EditorState, pos: number): boolean {
  const line = state.doc.lineAt(pos);
  if (line.number === 1) return false;
  const before = state.doc.line(line.number - 1);
  for (let node: NodeLike | null = treeAt(state, before.to).resolveInner(before.to, -1); node; node = node.parent) {
    if (node.name === "Paragraph") return true;
  }
  return false;
}

/** The indent in front of the marker at `markFrom` written as spaces up to
 *  `column`, which is left of the marker. */
function indentTo(line: Line, markFrom: number, column: number): { from: number; to: number; insert: string } {
  const before = line.text.slice(0, markFrom - line.from);
  const from = line.from + before.length - /[ \t]*$/.exec(before)![0].length;
  return { from, to: markFrom, insert: " ".repeat(column - countColumn(line.text, TAB, from - line.from)) };
}

/** The lines after an outdented `item`'s list in its parent, moved in by
 *  as far as its marker takes its text, now at `column`, past the
 *  parent's: they become the moved item's, as under a parent of any width.
 *  None move where they start with a list in the selection up to
 *  `selectedTo`, whose items move themselves, or
 *  after items after it that it did not `gain`, which keep them, or past
 *  the empty line that ends an empty `item`, unless it gained the items
 *  after it, which carry it past that line. They stop short of the text
 *  of a sub-list the item ends with. The changes, and how far the lines
 *  move. */
export function parentRestKeptUnder(state: EditorState, item: NodeLike, column: number, gained: boolean, selectedTo: number, restShift: number, moves: (markFrom: number) => boolean): { changes: ChangeSpec[]; shift: number } | "blocked" {
  const parent = parentItem(item);
  let block = item.parent?.nextSibling ?? null;
  while (block?.name === "QuoteMark") block = block.nextSibling;
  // Items after it that stay where they stand keep the content after them.
  // Selected items move themselves where they do; other selected lines stay
  // unless moved.
  const selectedList = block !== null && block.from <= selectedTo && (block.name === "BulletList" || block.name === "OrderedList") && block.firstChild !== null && moves(markOf(block.firstChild as unknown as ItemNode));
  if (!parent || !block || selectedList || (!gained && itemAfter(item as ItemNode))) return { changes: [], shift: 0 };
  const markEnd = parent.getChild("ListMark")!.to;
  const line = state.doc.lineAt(markEnd);
  const parentText = textColumn(line.text, markEnd - line.from);
  const quotes = (line.text.slice(0, markEnd - line.from).match(/>/g) ?? []).length;
  const run = { first: state.doc.lineAt(block.from).number, last: state.doc.lineAt(parent.to).number, quotes, markerLine: line.number, markerOffset: 0, textColumn: parentText };
  if (!gained && endsBefore(state, item, block.from)) {
    const left = leftOutside(state, run, containerColumn(state, parent), block);
    return left === "blocked" ? left : { changes: left, shift: 0 };
  }
  // In content columns: a quote line may write no space after its `>`.
  const wanted = column - quoteSpace(state, markOf(item as ItemNode)) - (parentText - quoteSpace(state, markEnd));
  const shift = Math.min(wanted, subTextAfter(state, item as ItemNode, column, gained ? restShift : null) - 1 - textStart(state, block.from, quotes));
  // Short of the move, code in the content would read from another column.
  if (shift < wanted && hasCode(state, run)) return "blocked";
  return { changes: shiftLines(state, run, shift), shift };
}

/** A line of `run` is a code block's or a fence's. */
function hasCode(state: EditorState, run: LineRun): boolean {
  for (let n = run.first; n <= run.last; n++) {
    const line = state.doc.line(n);
    const start = line.from + /^[ \t>]*/.exec(line.text)![0].length;
    for (let node: NodeLike | null = treeAt(state, start).resolveInner(start, 1); node; node = node.parent) {
      if (node.name === "CodeBlock" || node.name === "FencedCode") return true;
    }
  }
  return false;
}

/** The column the text of the last item `item` ends with starts at once
 *  its text moves to `column`: content after it left of that column stays
 *  out of that item. That item is the last of the items taken under it,
 *  moved by `restShift`, or of its closing sub-list. Infinity without one. */
function subTextAfter(state: EditorState, item: ItemNode, column: number, restShift: number | null): number {
  let last: ItemNode | null = null;
  for (let next = itemAfter(item); restShift !== null && next; next = itemAfter(next)) last = next;
  if (last) return Math.min(textAfterMove(state, last, restShift!), subTextOf(state, item, column));
  return subTextOf(state, item, column);
}

/** The column `item`'s text starts at once its marker moves `by` columns
 *  right: a tab after the marker reaches the next tab stop from there. */
function textAfterMove(state: EditorState, item: ItemNode, by: number): number {
  const mark = markOf(item);
  const line = state.doc.lineAt(mark);
  const markEnd = item.getChild("ListMark")!.to;
  const moved = " ".repeat(markColumn(state, item) + by) + line.text.slice(mark - line.from);
  return textColumn(moved, markEnd - mark + markColumn(state, item) + by);
}

function subTextOf(state: EditorState, item: ItemNode, column: number): number {
  const list = lastPart(item);
  const sub = list?.name === "BulletList" || list?.name === "OrderedList" ? lastPart(list) : null;
  if (sub?.name !== "ListItem") return Infinity;
  return column + itemText(state, sub) - itemText(state, item);
}

/** The column an item's text starts at, past its marker. */
function itemText(state: EditorState, item: ItemNode): number {
  const markEnd = item.getChild("ListMark")!.to;
  const line = state.doc.lineAt(markEnd);
  return textColumn(line.text, markEnd - line.from);
}

/** The column the text of the line at `pos` starts at, past the `quotes`
 *  quotes its container stands in: a quote of its own is its text. */
function textStart(state: EditorState, pos: number, quotes: number): number {
  const line = state.doc.lineAt(pos);
  const prefix = new RegExp(`^(?:[ \\t]*>[ \\t]?){${quotes}}[ \\t]*`).exec(line.text)?.[0] ?? "";
  return countColumn(line.text, TAB, prefix.length);
}

/** The parent's later content an empty item ends before, which falls out
 *  of the parent into its container, whose content starts at `outer`:
 *  moved left as far, where a line of it would otherwise be code there or
 *  code read from another column. */
function leftOutside(state: EditorState, run: LineRun, outer: number, block: NodeLike): ChangeSpec[] | "blocked" {
  for (let n = run.first; n <= run.last; n++) {
    const text = state.doc.line(n).text;
    if (text.trim() !== "" && countColumn(text, TAB, /^[ \t>]*/.exec(text)![0].length) >= outer + 4) {
      const shift = outer - run.textColumn;
      return reachesLineAfter(state, run, block, shift) ? "blocked" : shiftLines(state, run, shift);
    }
  }
  return [];
}

/** The line after the run, which stood outside its last item, would be that
 *  item's content once the run moves `shift` columns. */
function reachesLineAfter(state: EditorState, run: LineRun, block: NodeLike, shift: number): boolean {
  const after = lineAfter(state, state.doc.line(run.last).to, run.quotes);
  const last = block.lastChild?.getChild("ListMark");
  if (!after || !last) return false;
  const line = state.doc.lineAt(last.to);
  return after.text >= textColumn(line.text, last.to - line.from) + shift;
}

/** The column where the content of the container `item` stands in starts:
 *  the text of the item it is in, past a quote's marks, or the margin. */
function containerColumn(state: EditorState, item: NodeLike): number {
  const outer = parentItem(item);
  if (outer) {
    const mark = outer.getChild("ListMark")!;
    const line = state.doc.lineAt(mark.to);
    return textColumn(line.text, mark.to - line.from);
  }
  const line = state.doc.lineAt(markOf(item as ItemNode));
  const quotes = /^(?:[ \t]*>[ \t]?)*/.exec(line.text.slice(0, markOf(item as ItemNode) - line.from))![0];
  return countColumn(quotes, TAB, quotes.length);
}

/** The parent's content right after `item`'s list opens a quote, and
 *  `item` ends that list inside a quote of its own text: under the
 *  outdented item's text the two would read as one quote. A quote of a
 *  sibling, or of a sub-item, stays a level deeper. */
export function quoteMeetsParentQuote(state: EditorState, item: NodeLike): boolean {
  const list = item.parent;
  let block = list?.nextSibling ?? null;
  while (block?.name === "QuoteMark") block = block.nextSibling;
  if (!list || !parentItem(item) || block?.name !== "Blockquote" || itemAfter(item as ItemNode)) return false;
  const end = state.doc.lineAt(list.to);
  if (state.doc.lineAt(block.from).number !== end.number + 1) return false;
  let node: NodeLike | null = treeAt(state, end.to).resolveInner(end.to, -1);
  while (node && node.parent && node.parent.from !== item.from) node = node.parent;
  return node?.name === "Blockquote" && node.parent?.name === "ListItem";
}
