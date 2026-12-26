/**
 * Enter on an item's line, on the model of its lines as they were read:
 * the selection goes, the item splits where it started, and the result
 * settles. Lines after the selection keep their containers, so they keep
 * their columns; only the split item's own lines go with the new item.
 */

import type { EditorState } from "@codemirror/state";

import { headingTextEnd } from "../core/lineStructure";
import { breakStyled } from "../inline/break";
import type { Region } from "./model";
import { printRegion } from "./print";
import { readSpan } from "./read";
import { type Baseline, type Edited, settle } from "./settle";
import { type Cut, splitItem } from "./splitItem";
import { splitQuote } from "./splitQuote";
import { type Grow, inGrowingWindow, isGrow, type Lines } from "./window";

/** Null where no item is marked on the line at `from`, or where the split
 *  would change how another line reads. */
export function enterInItem(state: EditorState, from: number, to: number, task: boolean): Edited | null {
  const own = { first: state.doc.lineAt(from).number, last: state.doc.lineAt(to).number };
  return inGrowingWindow(state, own, (window) => enterIn(state, from, to, task, own, window));
}

/** The selection from `from` to `to` deleted as text, where there is one. */
function deletionOf(state: EditorState, from: number, to: number, own: Lines): Baseline | undefined {
  if (from === to) return undefined;
  const deleted = state.changes({ from, to });
  return { state: state.update({ changes: deleted }).state, undo: deleted.invert(state.doc), joined: own.last - own.first };
}

function enterIn(state: EditorState, from: number, to: number, task: boolean, own: Lines, window: Lines): Edited | Grow | null {
  const region = readSpan(state, window.first, window.last);
  const index = own.first - region.firstLine;
  const offset = offsetIn(state, region, from);
  // A heading is one line, so the text after it is a block of its own. Its
  // closing hashes stay with neither half.
  const heading = region.lines[index].leaf.startsWith("ATXHeading");
  const cutsHeading = heading && region.lines[index].text.slice(0, Math.max(0, offset)).trim() !== "";
  const rest = restAfter(state, region, to, own);
  const last = state.doc.lineAt(to);
  const closing = cutsHeading ? last.to - headingTextEnd(state, last, to) : 0;
  deleteSelection(region, index, own.last - region.firstLine, Math.max(0, offset), rest.slice(0, rest.length - closing));
  const split = splitQuote(region, index, offset, cutAt(state, from, to, heading)) ?? splitItem(region, index, Math.max(0, offset), task, cutAt(state, from, to, true));
  if (split === null) return null;
  const { after, made } = split;
  // A caret inside the spaces after the marker splits them: the new item
  // keeps those before the caret.
  if (offset < 0) for (const added of region.lines[made].marks) added.padding = Math.max(1, added.padding + offset);
  const printed = printRegion(state, region);
  const settled = settle(state, state.changes(printed.changes), own, window, { baseline: deletionOf(state, from, to, own) });
  if (settled === null || isGrow(settled)) return settled;
  const caret = printed.lineStarts[made] + printed.texts[made].length - after.length;
  return { changes: settled.changes, caret: settled.then.mapPos(caret, 1) };
}

export function cutAt(state: EditorState, from: number, to: number, newBlock: boolean): Cut {
  const cut = breakStyled(state, from, to, newBlock);
  const [after] = cut.after.split("\n");
  return {
    first: (text) => text.slice(0, Math.max(0, text.length - (from - cut.from))) + cut.before,
    second: (text) => after + text.slice(cut.to - to),
    caret: cut.caret,
  };
}

/** What follows the selection's end `to` on its line: the line's text past
 *  it, or, where the selection ends a line below in its prefix, the line as
 *  written from there, a quote mark in it too. */
function restAfter(state: EditorState, region: Region, to: number, own: Lines): string {
  const at = offsetIn(state, region, to);
  const end = region.lines[own.last - region.firstLine];
  if (at >= 0) return end.text.slice(at);
  return own.last > own.first ? state.sliceDoc(to, state.doc.lineAt(to).to) : end.text;
}

/** Join the text before `fromAt` on line `fromIndex` to `rest`, and drop
 *  the lines between. */
function deleteSelection(region: Region, fromIndex: number, toIndex: number, fromAt: number, rest: string): void {
  const start = region.lines[fromIndex];
  const text = start.text.slice(0, fromAt) + rest;
  if (fromIndex === toIndex && text === start.text) return;
  region.lines.splice(fromIndex + 1, toIndex - fromIndex);
  region.lines[fromIndex] = { ...start, text };
}

/** The offset of `pos` into its line's text in the region, negative in the
 *  prefix before the text. The text ends as the line does; tabs in front
 *  of it are spaces in it. */
export function offsetIn(state: EditorState, region: Region, pos: number): number {
  const line = state.doc.lineAt(pos);
  const model = region.lines[line.number - region.firstLine];
  return model.text.length - (line.to - pos);
}
