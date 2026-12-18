/**
 * A line's own marker — `# `, `- `, `- [ ] `, `> ` — is hidden, yet a
 * selection can start in front of it: Shift-⌘-← and a triple click put the
 * selection's start at the line's start. Typing, pasting, cutting or deleting
 * over such a selection replaces only the text the reader saw selected, and
 * the line keeps its marker, as a word processor keeps a paragraph's style.
 * Pasted text joins the line it lands in ({@link placePaste}).
 */

import { EditorSelection, EditorState, Transaction, type ChangeSpec } from "@codemirror/state";

import { blockPrefixEnd } from "../core/lineStructure";
import { placePaste } from "./pasteIntoLine";

/** Where the visible text of the selection `from`–`to` starts: past the
 *  marker of the line it starts on, when it starts in front of the marker and
 *  reaches past it. A selection of the marker alone is left as it is. */
export function selectedTextFrom(state: EditorState, from: number, to: number): number {
  const prefixEnd = blockPrefixEnd(state, state.doc.lineAt(from));
  return from < prefixEnd && to > prefixEnd ? prefixEnd : from;
}

/** The edits CodeMirror makes from a selection the user replaces. An IME
 *  composition is left alone: its text is already in the page, and moving it
 *  would split the composition from the text it composes. */
const REPLACING = ["input.type", "input.paste", "input.drop", "delete.cut"];

function replacesSelection(tr: Transaction): boolean {
  return tr.docChanged && !tr.isUserEvent("input.type.compose") && REPLACING.some((event) => tr.isUserEvent(event));
}

export const linePrefixGuard = EditorState.transactionFilter.of((tr: Transaction) => {
  if (!replacesSelection(tr)) return tr;
  const { startState } = tr;
  const selected = startState.selection.ranges.filter((range) => !range.empty);
  const pasted = tr.isUserEvent("input.paste");
  if (selected.length === 0 && !pasted) return tr;

  const changes: ChangeSpec[] = [];
  const caretsAt: number[] = [];
  let reshaped = false;
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    const replaced = selected.some((range) => range.from === fromA && range.to === toA);
    const from = replaced ? selectedTextFrom(startState, fromA, toA) : fromA;
    if (replaced || pasted) caretsAt.push(toA);
    const placed = pasted ? placePaste(startState, from, toA, inserted.toString()) : null;
    reshaped ||= from !== fromA || placed !== null;
    changes.push(...(placed ?? [{ from, to: toA, insert: inserted }]));
  });
  if (!reshaped) return tr;

  const changeSet = startState.changes(changes);
  const carets = caretsAt.map((end) => EditorSelection.cursor(changeSet.mapPos(end, 1)));
  return {
    changes: changeSet,
    selection: EditorSelection.create(carets),
    effects: tr.effects,
    userEvent: tr.annotation(Transaction.userEvent),
    scrollIntoView: tr.scrollIntoView,
  };
});
