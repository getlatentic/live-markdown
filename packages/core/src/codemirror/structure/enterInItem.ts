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
import { settle } from "./settle";
import { splitItem } from "./splitItem";

export interface Edited {
  changes: ChangeSet;
  caret: number;
}

/** Null where no item is marked on the line at `from`, or where the split
 *  would change how another line reads. */
export function enterInItem(state: EditorState, from: number, to: number, task: boolean): Edited | null {
  const first = state.doc.lineAt(from).number;
  const last = state.doc.lineAt(to).number;
  const region = readSpan(state, first, last);
  const index = first - region.firstLine;
  const offset = offsetIn(state, region, from);
  deleteSelection(region, index, last - region.firstLine, Math.max(0, offset), offsetIn(state, region, to));
  const after = splitItem(region, index, Math.max(0, offset), task);
  if (after === null) return null;
  // A caret in the spaces after the marker leaves the spaces past it to
  // the text it moves, which starts the new item as typed.
  if (offset < 0) for (const added of region.lines[index + 1].marks) added.padding = Math.max(1, added.padding + offset);
  const printed = printRegion(state, region);
  const edit = state.changes(printed.changes);
  const settled = settle(state, edit, { first, last });
  if (!settled) return null;
  const caret = printed.lineStarts[index + 1] + printed.texts[index + 1].length - after.length;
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
