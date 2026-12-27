/** The hashes a heading can end in, as in `# Title #`. They are hidden, with
 *  no text behind them, so in front of them and behind them look the same. */

import type { EditorState, Line } from "@codemirror/state";

import { headingTextEnd, lineStructure } from "./lineStructure";
import { markersHidden } from "./markersHidden";

/** Where the closing hashes of the heading on `line` start, with the space in
 *  front of them; null where it has none. */
export function closingFrom(state: EditorState, line: Line): number | null {
  if (!/#[ \t]*$/.test(line.text)) return null;
  const { heading, headingInItem } = lineStructure(state, line);
  const own = heading ?? headingInItem;
  const from = own ? headingTextEnd(state, line, own.markTo) : line.to;
  return from === line.to ? null : from;
}

/** The hidden end of the heading that `pos` is in front of, in or behind;
 *  null anywhere else. */
export function closingAt(state: EditorState, pos: number): { from: number; to: number } | null {
  if (!markersHidden(state)) return null;
  const line = state.doc.lineAt(pos);
  const from = closingFrom(state, line);
  return from !== null && from <= pos ? { from, to: line.to } : null;
}
