/**
 * The hashes a heading can end in, as in `# Title #`, are hidden, and a letter
 * typed behind them makes them text. So a caret that any edit or key leaves
 * there rests in front of them. Hashes the user is typing are not: a letter
 * behind them makes a tag, as in `# Title #tag`.
 */

import { EditorSelection, EditorState, type Transaction } from "@codemirror/state";

import { closingAt } from "../core/closingHashes";

const STARTS_WITH_HASH = /^[\s>*+\-\d.)]*#/;
const ENDS_IN_HASH = /#[ \t]*$/;

/** Whether `tr` puts in hashes alone, as typing them does. */
function putsHashes(tr: Transaction): boolean {
  let isHashes = false;
  tr.changes.iterChanges((_fromA, _toA, _fromB, _toB, inserted) => void (isHashes ||= /^#+$/.test(inserted.toString())));
  return isHashes;
}

/** Whether the hashes at `pos` were text the user saw before `tr`. */
function wereSeen({ startState, changes }: Transaction, pos: number): boolean {
  let isNew = false;
  changes.iterChangedRanges((_fromA, _toA, fromB, toB) => void (isNew ||= fromB <= pos && pos < toB));
  return !isNew && closingAt(startState, changes.invertedDesc.mapPos(pos, 1)) === null;
}

export const closingHashCaret = EditorState.transactionFilter.of((tr: Transaction) => {
  if ((!tr.docChanged && !tr.selection) || tr.isUserEvent("input.type")) return tr;
  const { main, ranges } = tr.newSelection;
  if (ranges.length > 1 || !main.empty) return tr;
  // The note as `tr` leaves it is parsed for a line that can be such a heading alone.
  const { text } = tr.newDoc.lineAt(main.head);
  if (!STARTS_WITH_HASH.test(text) || !ENDS_IN_HASH.test(text)) return tr;
  const closing = closingAt(tr.state, main.head);
  if (!closing || closing.from === main.head) return tr;
  const inFront = { selection: EditorSelection.cursor(closing.from), sequential: true };
  if (!tr.docChanged) return [tr, inFront];
  if (putsHashes(tr)) return tr;
  const hashes = closing.from + /^[ \t]*/.exec(tr.newDoc.sliceString(closing.from, closing.to))![0].length;
  if (main.head > hashes) return wereSeen(tr, hashes) ? tr : [tr, inFront];
  // The space in front of the caret is the user's. One behind it keeps the
  // hashes apart from what is typed next.
  return main.head < hashes ? tr : [tr, { changes: { from: hashes, insert: " " }, selection: EditorSelection.cursor(hashes), sequential: true }];
});
