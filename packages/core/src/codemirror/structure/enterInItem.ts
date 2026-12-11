/**
 * Enter on an item's line, on the model of its lines as they were read:
 * the selection goes, the item splits where it started, and the result
 * settles. Lines after the selection keep their containers, so they keep
 * their columns; only the split item's own lines go with the new item.
 */

import type { ChangeSet, EditorState } from "@codemirror/state";

import type { Region } from "./model";
import { printRegion } from "./print";
import { readSpan } from "./read";
import { type Deletion, settle } from "./settle";
import { splitItem } from "./splitItem";
import { type Grow, inGrowingWindow, isGrow, type Lines } from "./window";

export interface Edited {
  changes: ChangeSet;
  caret: number;
}

/** Null where no item is marked on the line at `from`, or where the split
 *  would change how another line reads. */
export function enterInItem(state: EditorState, from: number, to: number, task: boolean): Edited | null {
  const own = { first: state.doc.lineAt(from).number, last: state.doc.lineAt(to).number };
  return inGrowingWindow(state, own, (window) => enterIn(state, from, to, task, own, window));
}

/** The selection from `from` to `to` deleted as text, where there is one. */
function deletionOf(state: EditorState, from: number, to: number, own: Lines): Deletion | undefined {
  if (from === to) return undefined;
  const deleted = state.changes({ from, to });
  return { state: state.update({ changes: deleted }).state, undo: deleted.invert(state.doc), joined: own.last - own.first };
}

function enterIn(state: EditorState, from: number, to: number, task: boolean, own: Lines, window: Lines): Edited | Grow | null {
  const region = readSpan(state, window.first, window.last);
  const index = own.first - region.firstLine;
  const offset = offsetIn(state, region, from);
  deleteSelection(region, index, own.last - region.firstLine, Math.max(0, offset), offsetIn(state, region, to));
  const split = splitItem(region, index, Math.max(0, offset), task);
  if (split === null) return null;
  const { after, made } = split;
  // A caret in the spaces after the marker leaves the spaces past it to
  // the text it moves, which starts the new item as typed.
  if (offset < 0) for (const added of region.lines[made].marks) added.padding = Math.max(1, added.padding + offset);
  const printed = printRegion(state, region);
  const settled = settle(state, state.changes(printed.changes), own, window, deletionOf(state, from, to, own));
  if (settled === null || isGrow(settled)) return settled;
  const caret = printed.lineStarts[made] + printed.texts[made].length - after.length;
  return { changes: settled.changes, caret: settled.then.mapPos(caret, 1) };
}

/** Join the text before `fromAt` on line `fromIndex` to the text after
 *  `toAt` on line `toIndex`, and drop the lines between. */
function deleteSelection(region: Region, fromIndex: number, toIndex: number, fromAt: number, toAt: number): void {
  const start = region.lines[fromIndex];
  const end = region.lines[toIndex];
  const text = start.text.slice(0, fromAt) + end.text.slice(Math.max(0, toAt));
  if (fromIndex === toIndex && text === start.text) return;
  region.lines.splice(fromIndex + 1, toIndex - fromIndex);
  region.lines[fromIndex] = { ...start, text };
}

/** The offset of `pos` into its line's text in the region, negative in the
 *  prefix before the text. The text ends as the line does; tabs in front
 *  of it are spaces in it. */
function offsetIn(state: EditorState, region: Region, pos: number): number {
  const line = state.doc.lineAt(pos);
  const model = region.lines[line.number - region.firstLine];
  return model.text.length - (line.to - pos);
}
