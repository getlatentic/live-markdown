/**
 * A deletion of selected text across lines of a list, settled as the
 * core's own edits are: the items after it are numbered as it leaves them,
 * and items it leaves as text come back where they can. What the deletion
 * itself does to the lines after it stays; the guard judges only what
 * settling adds.
 */

import type { ChangeSet, EditorState } from "@codemirror/state";

import { treeAt } from "../core/treeAt";
import { settle } from "./settle";
import { inGrowingWindow } from "./window";

/** `deletion` with the lists it touches settled, or as it is where it
 *  stays on one line, touches no list, or settling would change another
 *  line's reading. */
export function settleDeletion(state: EditorState, deletion: ChangeSet): ChangeSet {
  const own = linesOf(state, deletion);
  if (own === null || own.first === own.last || !inList(state, own)) return deletion;
  const deleted = { state: state.update({ changes: deletion }).state, undo: deletion.invert(state.doc), joined: own.last - own.first };
  const settled = inGrowingWindow(state, own, (window) => settle(state, deletion, own, window, deleted));
  return settled?.changes ?? deletion;
}

/** The lines from the first change's start to the last change's end. */
function linesOf(state: EditorState, changes: ChangeSet): { first: number; last: number } | null {
  let from = -1;
  let to = -1;
  changes.iterChangedRanges((fromA, toA) => {
    if (from < 0) from = fromA;
    to = toA;
  });
  return from < 0 ? null : { first: state.doc.lineAt(from).number, last: state.doc.lineAt(to).number };
}

function inList(state: EditorState, own: { first: number; last: number }): boolean {
  return [own.first, own.last].some((number) => {
    const line = state.doc.line(number);
    for (let node = treeAt(state, line.to).resolveInner(line.to, -1); ; node = node.parent!) {
      if (node.name === "ListItem") return true;
      if (!node.parent) return false;
    }
  });
}
