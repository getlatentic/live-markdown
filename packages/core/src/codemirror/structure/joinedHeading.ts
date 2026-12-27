/** The hashes a heading can end in are hidden as a part of it. They go with it
 *  where an edit makes its text a part of the line above, or plain text. */

import type { ChangeSet, Transaction } from "@codemirror/state";

import { headingTextEnd, lineStructure } from "../core/lineStructure";
import { treeAt } from "../core/treeAt";

/** What takes off the closing hashes that `tr` leaves as text, null where it
 *  leaves none. */
export function hashesOff({ startState: state, changes, state: after }: { startState: Transaction["startState"]; changes: ChangeSet; state: Transaction["state"] }): ChangeSet | null {
  let end = -1;
  changes.iterChangedRanges((_from, to) => void (end = to));
  if (end < 0) return null;
  const line = state.doc.lineAt(end);
  const { heading, headingInItem } = lineStructure(state, line);
  const own = heading ?? headingInItem;
  if (!own) return null;
  const textEnd = headingTextEnd(state, line, own.markTo);
  if (textEnd === line.to || end > textEnd) return null;
  const [from, to] = [changes.mapPos(textEnd, 1), changes.mapPos(line.to, 1)];
  const isHidden = treeAt(after, to).resolveInner(after.sliceDoc(from, to).trimEnd().length + from, -1).name === "HeaderMark";
  return isHidden || lineStructure(after, after.doc.lineAt(to)).inCode ? null : after.changes({ from, to });
}
