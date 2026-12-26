/** The text a reader sees selected, and the note without it. */

import type { EditorState } from "@codemirror/state";

import { blockPrefixEnd } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { replaceStyled } from "../inline/edit";
import { type Edited, settle } from "../structure/settle";
import { inGrowingWindow } from "../structure/window";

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

/** The document without the selected text, its lists numbered as after a
 *  Delete, for what comes in its place to count on from. */
export function withoutText(state: EditorState, from: number, to: number, typed: boolean): Edited {
  const removed = replaceStyled(state, selectedTextFrom(state, from, to, typed), to);
  const changes = state.changes({ from: removed.from, to: removed.to, insert: removed.insert });
  const caret = removed.from + removed.caret;
  const own = { first: state.doc.lineAt(from).number, last: state.doc.lineAt(to).number };
  if (own.first === own.last) return { changes, caret };
  const settled = inGrowingWindow(state, own, (window) => settle(state, changes, own, window));
  return settled ? { changes: settled.changes, caret: settled.then.mapPos(caret, 1) } : { changes, caret };
}
