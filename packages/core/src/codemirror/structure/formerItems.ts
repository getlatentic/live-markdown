/**
 * Items an edit left reading as text, made items again where a small
 * change to their marker line does it (spec §8.2e): an ordered item under
 * paragraph text takes 1, the only number that starts a list there, and a
 * marker four columns past where an item can start comes back to three.
 */

import type { ChangeSet, ChangeSpec, EditorState } from "@codemirror/state";

import { treeAt } from "../core/treeAt";
import { MAX_PADDING, ORDERED_MARKER } from "./markers";

/** Restore the items whose markers stood at `markers` in `state`, in
 *  document order, by their number alone unless `movesMarkers`. The
 *  changes it makes, in `state`'s coordinates. */
export function restoreFormerItems(state: EditorState, markers: readonly number[], movesMarkers = true): ChangeSet {
  let changes = state.changes([]);
  let current = state;
  for (const original of [...markers].sort((a, b) => a - b)) {
    const at = changes.mapPos(original, 1);
    if (isItemAt(current, at)) continue;
    const fixes = fixesAt(current, at, movesMarkers);
    const fix = fixes.find((candidate) => isItemAt(current.update({ changes: candidate }).state, current.changes(candidate).mapPos(at, 1))) ?? emptyNumbered(current, at, fixes);
    if (!fix) continue;
    const step = current.changes(fix);
    changes = changes.compose(step);
    current = current.update({ changes: step }).state;
  }
  return changes;
}

/** The changes that might make the marker at `at` an item again, smallest
 *  first: the number 1, then, where it `moves`, the marker three columns
 *  in, then both. */
function fixesAt(state: EditorState, at: number, moves: boolean): ChangeSpec[][] {
  const line = state.doc.lineAt(at);
  const digits = ORDERED_MARKER.exec(state.sliceDoc(at, line.to))?.[1];
  const one = digits !== undefined && digits !== "1" ? numberOne(state, at, digits.length) : [];
  const before = state.sliceDoc(line.from, at);
  const run = / *$/.exec(before)![0].length;
  // After a `>`, one space is the quote's.
  const indent = run - (before.endsWith(`>${" ".repeat(run)}`) && run > 0 ? 1 : 0);
  const inward = moves && indent > 3 ? [{ from: at - indent, to: at - 3 }] : [];
  return [one, inward, [...inward, ...one]].filter((fix) => fix.length > 0);
}

/** The number at `at` made 1. Where a further line of the item stands at
 *  its text's column, spaces after the marker keep the text there. */
function numberOne(state: EditorState, at: number, digits: number): ChangeSpec[] {
  const one = { from: at, to: at + digits, insert: "1" };
  const line = state.doc.lineAt(at);
  const padding = /^[.)]( *)/.exec(state.sliceDoc(at + digits, line.to))![1];
  const afterPadding = at + digits + 1 + padding.length;
  if (digits === 1 || state.sliceDoc(afterPadding, afterPadding + 1) === "\t") return [one];
  const next = nextTextIndent(state, line.number);
  const keep = next !== null && next >= afterPadding - line.from && padding.length + digits - 1 <= MAX_PADDING;
  return keep ? [one, { from: at + digits + 1, insert: " ".repeat(digits - 1) }] : [one];
}

/** The indent of the first line with text after line `number`. */
function nextTextIndent(state: EditorState, number: number): number | null {
  for (let n = number + 1; n <= state.doc.lines; n++) {
    const text = state.doc.line(n).text;
    if (text.trim() !== "") return text.length - text.trimStart().length;
  }
  return null;
}

/** An empty item stays text under paragraph text whatever its number,
 *  but takes 1, so that the text typed into it makes it an item there. */
function emptyNumbered(state: EditorState, at: number, fixes: ChangeSpec[][]): ChangeSpec[] | undefined {
  const line = state.doc.lineAt(at);
  const empty = state.sliceDoc(at, line.to).replace(ORDERED_MARKER, "").trim() === "";
  return empty ? fixes.find((fix) => fix.every((change) => "insert" in change)) : undefined;
}

/** A list marker starts at `at`. */
function isItemAt(state: EditorState, at: number): boolean {
  const node = treeAt(state, at).resolveInner(at, 1);
  return node.name === "ListMark" && node.from === at;
}
