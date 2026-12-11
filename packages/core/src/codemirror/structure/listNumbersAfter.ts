/**
 * An edit made outside the structure core, such as a deletion or a line
 * put in, with the lists it touches numbered as the core numbers its own
 * edits, items it leaves as text among them. Text it makes an item stays
 * one: no backslash goes into what the user wrote. The guard judges only
 * what numbering adds, against the document the edit leaves.
 */

import type { ChangeSet, EditorState } from "@codemirror/state";

import { treeAt } from "../core/treeAt";
import { settle } from "./settle";
import type { Lines } from "./window";
import { inGrowingWindow } from "./window";

/** `edit` with the lists it touches numbered, or as it is where it stays
 *  inside one line, touches no list, or numbering would change another
 *  line's reading. */
export function withListNumbers(state: EditorState, edit: ChangeSet): ChangeSet {
  const own = linesOf(state, edit);
  if (own === null) return edit;
  const after = state.update({ changes: edit }).state;
  const joined = state.doc.lines - after.doc.lines;
  if ((own.first === own.last && joined === 0) || !inList(state, own)) return edit;
  const baseline = { state: after, undo: edit.invert(state.doc), joined };
  const settled = inGrowingWindow(state, own, (window) => settle(state, edit, own, window, baseline, false));
  return settled?.changes ?? edit;
}

/** The lines from the first change's start to the last change's end. */
function linesOf(state: EditorState, changes: ChangeSet): Lines | null {
  let from = -1;
  let to = -1;
  changes.iterChangedRanges((fromA, toA) => {
    if (from < 0) from = fromA;
    to = toA;
  });
  return from < 0 ? null : { first: state.doc.lineAt(from).number, last: state.doc.lineAt(to).number };
}

/** Whether the edit's first or last line, or the line after it, which
 *  the edit can leave under text, is in a list. */
function inList(state: EditorState, own: Lines): boolean {
  return [own.first, own.last, Math.min(own.last + 1, state.doc.lines)].some((number) => {
    const line = state.doc.line(number);
    for (let node = treeAt(state, line.to).resolveInner(line.to, -1); ; node = node.parent!) {
      if (node.name === "ListItem" || node.name === "OrderedList" || node.name === "BulletList") return true;
      if (!node.parent) return false;
    }
  });
}
