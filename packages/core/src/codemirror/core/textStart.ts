/**
 * Where a line's text starts, behind the markers in front of it, or the end
 * of a link's address that began on the line above. Asked for
 * every caret move and letter, so the line's first characters are looked at
 * before its syntax tree: a caret in the text costs no tree work.
 */

import type { EditorState, Line } from "@codemirror/state";

import { containerEnds } from "./containerColumns";
import { linkTailEnd } from "./inlineSpan";
import { lineStructure, nestedMarkersEnd } from "./lineStructure";
import { markersHidden } from "./markersHidden";
import { treeAt } from "./treeAt";

/** The longest run at the start of a line that can be markers. */
const CAN_BE_MARKERS = /^[ \t]*(?:[>#*+-]|\d{1,9}[.)])[ \t>#*+\-\d.)[\]xX]*/;

/** Past every marker of `line`; the line's own start where it has none. In
 *  code only the quotes and items around it count: what looks like a marker
 *  there is code. Text put behind hashes
 *  with no space after them would turn them into text, so those are not
 *  passed. */
export function textStart(state: EditorState, line: Line): number {
  if (!CAN_BE_MARKERS.test(line.text)) return line.from;
  const structure = lineStructure(state, line);
  if (structure.inCode) return line.from + containerEnds(state, { parent: treeAt(state, line.to).resolveInner(line.to, -1) })(line).index;
  const end = nestedMarkersEnd(state, line, structure);
  return end - (/#+$/.exec(state.sliceDoc(line.from, end))?.[0].length ?? 0);
}

/** The start of the text of the line `pos` is on when `pos` is in front of
 *  it or at it, else null. Null too while the markers show. */
export function textStartFrom(state: EditorState, pos: number): number | null {
  if (!markersHidden(state)) return null;
  const line = state.doc.lineAt(pos);
  const firstParen = line.text.indexOf(")") + 1;
  const tail = pos - line.from < firstParen ? linkTailEnd(state, line) : null;
  if (tail !== null) return pos <= tail ? tail : null;
  const markers = CAN_BE_MARKERS.exec(line.text);
  if (!markers || pos - line.from > markers[0].length) return null;
  const start = textStart(state, line);
  return pos <= start ? start : null;
}
