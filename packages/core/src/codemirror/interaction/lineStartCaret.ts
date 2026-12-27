/**
 * A caret the user sends to the start of a line rests at the line's text. In
 * front of the hidden marker (`# `, `- `, `> `) it looks the same, but a
 * letter typed there turns the marker into text. Keys, clicks and moves
 * between lines all come through here; a selection that reaches the text keeps
 * its ends, which `linePrefixGuard` answers for.
 *
 * A caret sent behind the hidden hashes a heading ends in rests in front of
 * them, for the same reason.
 */

import { EditorSelection, EditorState, Prec, type SelectionRange, type Transaction, type TransactionSpec } from "@codemirror/state";
import { type Command, keymap } from "@codemirror/view";

import { closingAt } from "../core/closingHashes";
import { textStartFrom } from "../core/textStart";
import { inOpenNumber, openNumberRange, opensNumber } from "../list/numberEditing";

export const lineStartCaret = EditorState.transactionFilter.of((tr: Transaction) => {
  if (tr.docChanged || !tr.selection || !tr.isUserEvent("select")) return tr;
  if (tr.selection.ranges.length > 1) return tr;
  if (!tr.selection.main.empty) return tr.isUserEvent("select.pointer") ? withoutMarkerAlone(tr, tr.selection.main) : tr;
  const caret = tr.selection.main;
  if (opensNumber(tr) || inOpenNumber(tr.startState, caret.head)) return tr;
  const target = restingPlace(tr, caret);
  if (target === caret.head) return tr;
  const moved = EditorSelection.cursor(target, 1, caret.bidiLevel ?? undefined, caret.goalColumn);
  return [tr, { selection: EditorSelection.create([moved]), sequential: true }];
});

/** The pointer cannot select a marker the reader does not see: a press that
 *  moves a little beside the text is a click. An ordered number is seen, so a
 *  drag over it selects it. */
function withoutMarkerAlone(tr: Transaction, { from, to }: SelectionRange): Transaction | readonly TransactionSpec[] {
  const start = textStartFrom(tr.startState, to);
  if (start === null || from < tr.startState.doc.lineAt(to).from || /\d/.test(tr.startState.sliceDoc(from, to))) return tr;
  return [tr, { selection: EditorSelection.cursor(start), sequential: true }];
}

function restingPlace(tr: Transaction, caret: SelectionRange): number {
  const { startState } = tr;
  const start = textStartFrom(startState, caret.head);
  if (start === null) return closingAt(startState, caret.head)?.from ?? caret.head;
  const { empty, head } = startState.selection.main;
  const line = startState.doc.lineAt(caret.head);
  // A step back from the text would end where it began: it leaves the line.
  const stepsBack = empty && head > caret.head && head <= start && !tr.isUserEvent("select.pointer");
  return stepsBack && line.from > 0 ? line.from - 1 : start;
}

/** The keys that go to the start of a line end at its text, and stay there;
 *  in an ordered number open for editing, at the number's first digit.
 *  They run before the stock ones, which would step in front of the marker. */
const toTextStart: Command = (view) => {
  const { empty, head } = view.state.selection.main;
  const start = empty ? (openNumberRange(view.state)?.from ?? textStartFrom(view.state, head)) : null;
  if (start === null) return false;
  if (start !== head) view.dispatch({ selection: EditorSelection.cursor(start), userEvent: "select", scrollIntoView: true });
  return true;
};

export const lineStartKeymap = Prec.high(
  keymap.of([
    { key: "Home", run: toTextStart },
    { mac: "Cmd-ArrowLeft", run: toTextStart },
    { mac: "Ctrl-a", run: toTextStart },
  ]),
);
