/**
 * What was cut, for as long as the note around it stays as the cut left it.
 * Pasted back where it was, it undoes the cut: no rule about the text could bring back
 * all the cut changed, such as the way a list was numbered.
 */

import { type ChangeSet, type EditorState, StateField, type Text, type TransactionSpec } from "@codemirror/state";

import { closingAt } from "../core/closingHashes";
import { excerpt } from "../inline/excerpt";

interface Cut {
  /** The text the cut put on the clipboard. */
  text: string;
  /** The note as the cut left it, and where the caret was. */
  left: Text;
  caret: number;
  undo: ChangeSet;
  /** Where the caret goes: the end of what was selected. */
  end: number;
}

/** The last cut. An edit elsewhere moves it. One beside it leaves it as it is,
 *  for the note to come back to by undo. */
export const lastCut = StateField.define<Cut | null>({
  create: () => null,
  update(cut, tr) {
    const { doc, selection } = tr.startState;
    if (tr.isUserEvent("delete.cut") && selection.ranges.length === 1 && !selection.main.empty) {
      const { from, to } = selection.main;
      return { text: excerpt(tr.startState, from, to), left: tr.newDoc, caret: tr.newSelection.main.head, undo: tr.changes.invert(doc), end: closingAt(tr.startState, to)?.from ?? to };
    }
    if (!tr.docChanged) return cut;
    return cut && doc.eq(cut.left) && !editsBeside(cut, tr.changes) ? moved(cut, tr.changes, tr.newDoc) : cut;
  },
});

/** Whether `changes` touch the lines the cut did, or the ones beside them. */
function editsBeside({ left, undo, caret }: Cut, changes: ChangeSet): boolean {
  let first = caret;
  let last = caret;
  undo.iterChangedRanges((from, to) => {
    first = Math.min(first, from);
    last = Math.max(last, to);
  });
  const from = left.line(Math.max(1, left.lineAt(first).number - 1)).from;
  const to = left.line(Math.min(left.lines, left.lineAt(last).number + 1)).to;
  return changes.touchesRange(from, to) !== false;
}

function moved(cut: Cut, changes: ChangeSet, left: Text): Cut {
  return { ...cut, left, caret: changes.mapPos(cut.caret, -1), undo: cut.undo.map(changes), end: changes.map(cut.undo, true).mapPos(cut.end, -1) };
}

/** The paste of `text` that undoes the last cut; null for any other paste. */
export function undoneCut(state: EditorState, text: string): TransactionSpec | null {
  const cut = state.field(lastCut, false);
  const { main, ranges } = state.selection;
  const isBack = cut && ranges.length === 1 && main.empty && main.head === cut.caret && text === cut.text && state.doc.eq(cut.left);
  return isBack ? { changes: cut.undo, selection: { anchor: cut.end } } : null;
}
