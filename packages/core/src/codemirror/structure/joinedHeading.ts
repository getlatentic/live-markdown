/** The hashes a heading can end in are hidden as a part of it. They go with it
 *  where an edit makes its text a part of the line above, or plain text. */

import type { ChangeSet, EditorState, Line, Text } from "@codemirror/state";

import { headingTextEnd, lineStructure } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { treeAt } from "../core/treeAt";
import type { Edited } from "./settle";

/** Where the closing hashes of the heading on `line` start, with the space in
 *  front of them; null where it has none. */
function closingFrom(state: EditorState, line: Line): number | null {
  if (!/#[ \t]*$/.test(line.text)) return null;
  const { heading, headingInItem } = lineStructure(state, line);
  const own = heading ?? headingInItem;
  const from = own ? headingTextEnd(state, line, own.markTo) : line.to;
  return from === line.to ? null : from;
}

/** An item has no longer number. */
const MOST_DIGITS = 9;

/** What takes off the closing hashes that `changes` leaves as text in the note
 *  it has `made`, null where it leaves none. */
export function hashesOff(state: EditorState, changes: ChangeSet, made: () => EditorState): ChangeSet | null {
  const closings = new Map<number, { from: number; to: number }>();
  changes.iterChanges((_fromA, toA, _fromB, _toB, inserted) => {
    // An item's new number: an edit can change thousands of them.
    if (inserted.length <= MOST_DIGITS && /^\d+$/.test(inserted.toString())) return;
    const line = state.doc.lineAt(toA);
    const from = closingFrom(state, line);
    // Text put in behind the hashes goes on from them, as in `# a #tag`.
    if (from !== null && (toA <= from || inserted.length === 0)) closings.set(line.from, { from, to: line.to });
  });
  if (closings.size === 0) return null;
  const after = made();
  const shown = [...closings.values()].filter(({ from, to }) => {
    const [start, end] = [changes.mapPos(from, 1), changes.mapPos(to, 1)];
    const mark = start + after.sliceDoc(start, end).trimEnd().length;
    return mark > start && treeAt(after, mark).resolveInner(mark, -1).name !== "HeaderMark" && !lineStructure(after, after.doc.lineAt(end)).inCode;
  });
  return shown.length === 0 ? null : state.changes(shown).map(changes);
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
