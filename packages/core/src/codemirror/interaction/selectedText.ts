/** The text a reader sees selected, and the note without it. */

import type { EditorState } from "@codemirror/state";

import { isDrawnLine } from "../core/drawnWholeLine";
import { blockPrefixEnd, lineStructure, nestedMarkersEnd } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { treeAt } from "../core/treeAt";
import { replaceStyled } from "../inline/edit";
import { type Edited, settle } from "../structure/settle";
import { inGrowingWindow } from "../structure/window";

/** Where the visible text of the selection `from`–`to` starts: past the
 *  marker of the line it starts on, when it starts in front of the marker and
 *  reaches past it. A selection of the marker alone is left as it is, and so
 *  is one that deletes whole lines, line break included: nothing remains for
 *  the marker to style. `typed` says text takes the selection's place, which
 *  goes behind the marker of an empty item or heading too. */
export function selectedTextFrom(state: EditorState, from: number, to: number, typed = false): number {
  if (!markersHidden(state)) return from;
  if (!typed && state.doc.lineAt(to).from === to) return from;
  const line = state.doc.lineAt(from);
  const prefixEnd = blockPrefixEnd(state, line);
  // A marker with no space after it is one only while nothing follows: text
  // put behind it would make it text (`#z`, `-z`).
  const bareMarker = typed ? /(?:#+|[-*+]|\d+[.)])$/ : /#+$/;
  const textFrom = prefixEnd - (bareMarker.exec(state.sliceDoc(line.from, prefixEnd))?.[0].length ?? 0);
  const reachesText = to > prefixEnd || (typed && to === line.to);
  return from < textFrom && reachesText ? textFrom : from;
}

/** The selection of whole lines without the break it ends in, and without the
 *  empty lines there, unless the line below is plain text: that goes on behind
 *  text put in, and nothing else can. Null for any other selection, and within
 *  one block of code. */
export function withoutLastBreak(state: EditorState, joinsText = true): { anchor: number; head: number } | null {
  const { from, to } = state.selection.main;
  if (from === to || state.doc.lineAt(to).from !== to || isWithinCode(state, from, to)) return null;
  const below = state.doc.lineAt(to);
  const isText = below.text.trim() !== "" && nestedMarkersEnd(state, below) === below.from && !lineStructure(state, below).inCode && !isDrawnLine(state, below);
  if (joinsText && isText) return null;
  let end = to;
  while (end > from && state.doc.lineAt(end).from === end) end -= 1;
  return end === to ? null : { anchor: from, head: end };
}

/** Whether the lines of `from` and of `to` are in one block of code. */
export function isWithinCode(state: EditorState, from: number, to: number): boolean {
  const [first, last] = [state.doc.lineAt(from), state.doc.lineAt(to)];
  if (!lineStructure(state, first).inCode) return false;
  for (let node: { name: string; to: number; parent: unknown } | null = treeAt(state, last.to).resolveInner(first.to, -1); node; node = node.parent as typeof node) {
    if (node.name === "FencedCode" || node.name === "CodeBlock") return node.to >= last.from && node.to > first.to;
  }
  return false;
}

/** Where a selection of whole lines ends for Enter: in front of the break of
 *  its last line. Any other ends where it ends. */
export function wholeLinesEnd(state: EditorState): number {
  const { from, to } = state.selection.main;
  return (state.doc.lineAt(from).from === from ? withoutLastBreak(state)?.head : undefined) ?? to;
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
