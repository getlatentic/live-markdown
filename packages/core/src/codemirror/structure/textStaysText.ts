/**
 * Lines an edit would turn from text into items stay text: a line that
 * read as more of a paragraph, written `3. y` or `- y`, reads as an item
 * once the paragraph it continued is no longer the one it would interrupt.
 * Its marker is escaped, which shows as the same text.
 */

import type { ChangeSet, EditorState } from "@codemirror/state";

import { treeAt } from "../core/treeAt";

/** Escape the markers at `markers` in `state` that start items. The
 *  changes, in `state`'s coordinates. */
export function textStaysText(state: EditorState, markers: readonly number[]): ChangeSet {
  const escapes: { from: number; insert: string }[] = [];
  for (const at of markers) {
    const node = treeAt(state, at).resolveInner(at, 1);
    if (node.name !== "ListMark" || node.from !== at) continue;
    // `3.` becomes `3\.`, `-` becomes `\-`.
    const delimiter = /\d/.test(state.sliceDoc(at, at + 1)) ? node.to - 1 : at;
    escapes.push({ from: delimiter, insert: "\\" });
  }
  return state.changes(escapes);
}
