/**
 * The further lines of a list item, moved with it. CommonMark reads an
 * item's paragraphs, code and nested items by their column against the
 * item's text, so a marker that moves takes them all the same way.
 */

import { type ChangeSpec, countColumn, type EditorState } from "@codemirror/state";

/** Tab stops every four columns, as CommonMark reads them. */
export const TAB = 4;

/** The slice of an item the move reads: its node's end, its first line,
 *  where its marker starts, and the column its text starts at. */
export interface MovedItem {
  readonly node: { readonly to: number };
  readonly line: { readonly from: number; readonly number: number };
  readonly markFrom: number;
  readonly textColumn: number;
}

/**
 * Changes that move every further line of `item` by `shift` columns, after
 * the quote marks the item stands in. A lazy line, written without those
 * marks or left of the item's text, continues its paragraph wherever it
 * stands, and stays. An indent of spaces changes at its end, so a caret in
 * it keeps its place; one with a tab is written again as spaces.
 */
export function shiftItemLines(state: EditorState, item: MovedItem, shift: number): ChangeSpec[] {
  if (shift === 0) return [];
  const quotes = (state.sliceDoc(item.line.from, item.markFrom).match(/>/g) ?? []).length;
  const prefix = new RegExp(`^(?:[ \\t]*>){${quotes}}`);
  const changes: ChangeSpec[] = [];
  const last = state.doc.lineAt(item.node.to).number;
  for (let n = item.line.number + 1; n <= last; n++) {
    const line = state.doc.line(n);
    const kept = prefix.exec(line.text)?.[0].length;
    if (kept === undefined || line.text.slice(kept).trim() === "") continue;
    const indent = /^[ \t]*/.exec(line.text.slice(kept))![0];
    const runFrom = line.from + kept;
    const runTo = runFrom + indent.length;
    const from = countColumn(line.text, TAB, kept);
    const now = countColumn(line.text, TAB, kept + indent.length);
    if (now < item.textColumn) continue;
    const column = now + shift;
    if (indent.includes("\t")) changes.push({ from: runFrom, to: runTo, insert: " ".repeat(column - from) });
    else if (shift > 0) changes.push({ from: runTo, insert: " ".repeat(shift) });
    else changes.push({ from: runTo + shift, to: runTo });
  }
  return changes;
}
