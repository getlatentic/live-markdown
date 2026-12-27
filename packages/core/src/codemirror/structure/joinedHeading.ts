/** The hashes a heading can end in are hidden as a part of it. They go with it
 *  where an edit makes its text a part of the line above, or plain text, and
 *  where it takes that text. */

import type { ChangeSet, EditorState, Text, Transaction } from "@codemirror/state";

import { closingFrom } from "../core/closingHashes";
import { lineStructure } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { treeAt } from "../core/treeAt";
import type { Edited } from "./settle";

/** An item has no longer number. */
const MOST_DIGITS = 9;

/** What takes off the closing hashes that `changes` leaves as text in the note
 *  it has `made`, null where it leaves none. */
export function hashesOff(state: EditorState, changes: ChangeSet, made: () => EditorState): ChangeSet | null {
  const closings = new Map<number, { from: number; to: number }>();
  changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    // An item's new number: an edit can change thousands of them.
    if (inserted.length <= MOST_DIGITS && /^\d+$/.test(inserted.toString())) return;
    const first = state.doc.lineAt(fromA);
    const line = toA <= first.to ? first : state.doc.lineAt(toA);
    if (line !== first) {
      // Behind the hashes on, over the end of their line.
      const start = closingFrom(state, first);
      if (start !== null && start < fromA) closings.set(first.from, { from: start, to: fromA });
    }
    const from = closingFrom(state, line);
    // Text put in behind the hashes goes on from them, as in `# a #tag`.
    const isInFront = from !== null && state.sliceDoc(from, toA).trim() === "";
    if (from !== null && (isInFront || inserted.length === 0)) closings.set(line.from, { from, to: line.to });
  });
  if (closings.size === 0) return null;
  const after = made();
  const shown = [...closings.values()].filter(({ from, to }) => {
    const [start, end] = [changes.mapPos(from, 1), changes.mapPos(to, 1)];
    const mark = start + after.sliceDoc(start, end).trimEnd().length;
    if (mark === start) return false;
    const line = after.doc.lineAt(end);
    const { heading, headingInItem, inCode } = lineStructure(after, line);
    // With no text left, what is typed next would come behind them.
    const own = heading ?? headingInItem;
    if (own && after.sliceDoc(own.markTo, start).trim() === "") return true;
    return treeAt(after, mark).resolveInner(mark, -1).name !== "HeaderMark" && !inCode;
  });
  return shown.length === 0 ? null : state.changes(shown).map(changes);
}

/** Takes off the hashes of the heading that a selection from a line above it
 *  ends in the text of: the edit leaves it no heading. */
export function hashesUnder(state: EditorState, from: number, to: number): ChangeSet {
  const line = state.doc.lineAt(to);
  const { heading, headingInItem } = lineStructure(state, line);
  const own = heading ?? headingInItem;
  // One that ends in front of the heading's marker leaves it a heading.
  const closing = own && markersHidden(state) && from < line.from && own.markFrom < to ? closingFrom(state, line) : null;
  return state.changes(closing !== null && to <= closing ? { from: closing, to: line.to } : []);
}

/** What takes off the hashes that end the last of the headings `inserted`, which
 *  `tr` pasted in front of other text; null for any other paste. */
export function pastedHashesOff(tr: Transaction, inserted: Text): ChangeSet | null {
  const { head } = tr.newSelection.main;
  const line = tr.newDoc.lineAt(head);
  const hashes = /[ \t]+#+[ \t]*$/.exec(tr.newDoc.sliceString(line.from, head));
  if (!hashes || !/^[\s>*+-]*#{1,6}[ \t]/.test(inserted.line(inserted.lines).text) || tr.newDoc.sliceString(head, line.to).trim() === "") return null;
  const { heading, headingInItem } = lineStructure(tr.state, line);
  return heading ?? headingInItem ? tr.state.changes({ from: line.from + hashes.index, to: head }) : null;
}

/** Lines pasted with `paste` in a heading, which leaves its closing hashes
 *  behind: the last of the lines is no heading. */
export function pastedInHeading(state: EditorState, pos: number, inserted: Text, paste: (left: EditorState) => Edited | { text: string } | null): Edited | null {
  const line = state.doc.lineAt(pos);
  const from = inserted.lines > 1 && markersHidden(state) ? closingFrom(state, line) : null;
  if (from === null || pos > from) return null;
  const off = state.changes({ from, to: line.to });
  const { state: left } = state.update({ changes: off, filter: false });
  const pasted = paste(left);
  if (pasted && "changes" in pasted) return { changes: off.compose(pasted.changes), caret: pasted.caret };
  return { changes: off.compose(left.changes({ from: pos, insert: inserted })), caret: pos + inserted.length };
}
