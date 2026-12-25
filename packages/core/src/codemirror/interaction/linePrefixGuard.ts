/**
 * A line's own marker — `# `, `- `, `- [ ] `, `> ` — is hidden, yet a
 * selection can start in front of it: Shift-⌘-← and a triple click put the
 * selection's start at the line's start. Typing, pasting, cutting or deleting
 * over such a selection replaces only the text the reader saw selected, and
 * the line keeps its marker, as a word processor keeps a paragraph's style.
 * Bold, a link or code cut through by the selection keeps its markers too
 * (removal.ts).
 */

import { EditorSelection, EditorState, Transaction, type ChangeSpec, type Text } from "@codemirror/state";

import { blockPrefixEnd } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { textStartFrom } from "../core/textStart";
import { inOpenNumber } from "../list/numberEditing";
import { removal } from "./removal";

/** Where the visible text of the selection `from`–`to` starts: past the
 *  marker of the line it starts on, when it starts in front of the marker and
 *  reaches past it. A selection of the marker alone is left as it is, and so
 *  is one that deletes whole lines, line break included: nothing remains for
 *  the marker to style. `typed` says text takes the selection's place. */
export function selectedTextFrom(state: EditorState, from: number, to: number, typed = false): number {
  if (!markersHidden(state)) return from;
  if (!typed && state.doc.lineAt(to).from === to) return from;
  const line = state.doc.lineAt(from);
  const prefixEnd = blockPrefixEnd(state, line);
  // Hashes with no space after them are a marker only while nothing follows:
  // text put behind them would make them text (`#z`).
  const bareHashes = /#+$/.exec(state.sliceDoc(line.from, prefixEnd))?.[0].length ?? 0;
  const textFrom = prefixEnd - bareHashes;
  return from < textFrom && to > prefixEnd ? textFrom : from;
}

/** An edit that leaves the markers: what it replaces, with what, and where the
 *  caret goes: an offset into `insert`, or a place in the text before the
 *  edit that it follows. */
interface Edit {
  from: number;
  to: number;
  insert: string | Text;
  caret: { inInsert: number } | { follows: number };
}

/** The edit that puts `inserted` over the selection `from`–`to`. A bare caret
 *  at a line's text, or in front of its marker as when a note opens, types
 *  into the text. Whole lines pasted there go above a line with text: put
 *  behind its marker, the first would take it and the text would lose it. */
function editOff(state: EditorState, from: number, to: number, inserted: Text): Edit {
  if (from !== to) {
    const { caret, ...edit } = removal(state, selectedTextFrom(state, from, to, inserted.length > 0), to, inserted.toString());
    return { ...edit, caret: { inInsert: caret } };
  }
  const start = inOpenNumber(state, from) ? null : textStartFrom(state, from);
  if (start === null) return { from, to, insert: inserted, caret: { follows: to } };
  const line = state.doc.lineAt(from);
  const hasText = state.sliceDoc(start, line.to).trim() !== "";
  if (inserted.lines === 1 || !hasText) return { from: start, to: start, insert: inserted, caret: { follows: start } };
  const wholeLines = inserted.line(inserted.lines).length === 0;
  if (!wholeLines) return { from, to, insert: inserted, caret: { follows: to } };
  return { from: line.from, to: line.from, insert: inserted, caret: { follows: start } };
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
  const selected = startState.selection.ranges;

  const changes: ChangeSpec[] = [];
  const edits: Edit[] = [];
  let moved = false;
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    const replaced = selected.some((range) => range.from === fromA && range.to === toA);
    if (!replaced) return void changes.push({ from: fromA, to: toA, insert: inserted });
    const edit = editOff(startState, fromA, toA, inserted);
    edits.push(edit);
    changes.push({ from: edit.from, to: edit.to, insert: edit.insert });
    moved ||= edit.from !== fromA || edit.to !== toA || edit.insert.length !== inserted.length || ("follows" in edit.caret && edit.caret.follows !== toA);
  });
  if (!moved) return tr;

  const changeSet = startState.changes(changes);
  const carets = edits.map(({ from, caret }) => EditorSelection.cursor("follows" in caret ? changeSet.mapPos(caret.follows, 1) : changeSet.mapPos(from, -1) + caret.inInsert));
  return {
    changes: changeSet,
    selection: EditorSelection.create(carets),
    effects: tr.effects,
    userEvent: tr.annotation(Transaction.userEvent),
    scrollIntoView: tr.scrollIntoView,
  };
});
