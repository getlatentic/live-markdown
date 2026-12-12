/**
 * What an outdented item takes under its text: the items after it in its
 * list, and its parent's later content.
 */

import type { ChangeSpec, EditorState } from "@codemirror/state";

import { paragraphContainerAbove } from "../core/lineStructure";
import { type ItemNode, itemAfter, markOf } from "./itemNumbers";
import { shiftItemLines, shiftLines, textColumn, textMove } from "./itemLines";
import { markColumn, type NodeLike, parentItem } from "./listNodes";
import { endsBefore, firstOfListAfter } from "./outdentNumbers";

/** The items after an outdented `item` in its list, which its marker,
 *  wider than its parent's, leaves left of its text at `column`, moved in
 *  to that column: they stay a level under it, as under a parent of any
 *  width, each as far as it stands left of it. None move where it had no
 *  parent, whose level then stays, where the next item opens empty, where
 *  `item` is empty and ends at an empty line before it, or where it is
 *  selected up to `selectedTo` and moves itself. How far they move, and the changes. */
export function restKeptNested(state: EditorState, item: NodeLike, column: number, selectedTo: number): { changes: ChangeSpec[]; shift: number } {
  const first = itemAfter(item);
  // An item that opens empty cannot start a list under the moved item's text.
  const content = first?.firstChild?.nextSibling;
  const opensList = first !== null && content != null && state.doc.lineAt(content.from).number === state.doc.lineAt(markOf(first)).number;
  if (!first || !parentItem(item) || !opensList || markOf(first) <= selectedTo || endsBefore(state, item, markOf(first))) return { changes: [], shift: 0 };
  const changes: ChangeSpec[] = [];
  for (let next: ItemNode | null = first; next; next = itemAfter(next)) {
    const shift = column - markColumn(state, next);
    if (shift <= 0) continue;
    const markFrom = markOf(next);
    const line = state.doc.lineAt(markFrom);
    const markEnd = next.getChild("ListMark")!.to;
    const change = { from: markFrom, insert: " ".repeat(shift) };
    const moved = textMove({ from: line.from, text: line.text }, markEnd, change);
    const lines = { node: next, line, markFrom, textColumn: textColumn(line.text, markEnd - line.from) };
    changes.push(change, ...(moved.gap ? [moved.gap] : []), ...shiftItemLines(state, lines, moved.shift, moved.markShift));
  }
  return { changes, shift: Math.max(0, column - markColumn(state, first)) };
}

/** The lines after an outdented `item`'s list in its parent, moved in by
 *  as far as its marker takes its text, now at `column`, past the
 *  parent's: they become the moved item's, as under a parent of any width.
 *  None move where they start in the selection up to `selectedTo`, or
 *  past the empty line that ends an empty `item`, unless it `gained` the
 *  items after it, which carry it past that line. An ordered list they
 *  bring right under its text is given too, to count from 1. */
export function parentRestKeptUnder(state: EditorState, item: NodeLike, column: number, gained: boolean, selectedTo: number): { changes: ChangeSpec[]; listUnderText: ItemNode | null } {
  const parent = parentItem(item);
  let block = item.parent?.nextSibling ?? null;
  while (block?.name === "QuoteMark") block = block.nextSibling;
  if (!parent || !block || block.from <= selectedTo || (!gained && endsBefore(state, item, block.from))) return { changes: [], listUnderText: null };
  const markEnd = parent.getChild("ListMark")!.to;
  const line = state.doc.lineAt(markEnd);
  const parentText = textColumn(line.text, markEnd - line.from);
  const quotes = (line.text.slice(0, markEnd - line.from).match(/>/g) ?? []).length;
  const run = { first: state.doc.lineAt(block.from).number, last: state.doc.lineAt(parent.to).number, quotes, markColumn: markColumn(state, parent), textColumn: parentText };
  if (column <= parentText) return { changes: [], listUnderText: null };
  const underText = block.name === "OrderedList" && paragraphContainerAbove(state, state.doc.lineAt(block.from))?.from === item.from;
  return { changes: shiftLines(state, run, column - parentText), listUnderText: underText ? firstOfListAfter(item.parent as ItemNode | null) : null };
}
