/** The text a reader sees selected, and the note without it. */

import type { EditorState, Line } from "@codemirror/state";

import { isDrawnLine } from "../core/drawnWholeLine";
import { blockPrefixEnd, lineStructure, nestedMarkersEnd } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { treeAt } from "../core/treeAt";
import { replaceStyled } from "../inline/edit";
import { readSpan } from "../structure/read";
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

/** What deleting the selection `from`–`to` takes where it ends at the start of
 *  a line with a marker, a table, a formula or a line across the page. With
 *  all text of its first line it takes that line whole. With a part of it, the
 *  line below joins what stays, without its marker, which would be text there;
 *  one that is drawn keeps to its own line. An empty line it ends at stays
 *  where the text under it would go into the item or the quote. */
export function deletedRange(state: EditorState, from: number, to: number): { from: number; to: number } {
  const [first, below] = [state.doc.lineAt(from), state.doc.lineAt(to)];
  if (from > nestedMarkersEnd(state, first) && endsInMarkers(state, from, to)) return { from, to: nestedMarkersEnd(state, below) };
  if (!markersHidden(state) || first.number === below.number || below.from !== to || from === first.from || isWithinCode(state, from, to)) return { from, to };
  if (isBlank(below.text)) return keepsGap(state, first, below, isBlank(state.sliceDoc(from, to))) ? { from, to: to - 1 } : { from, to: below.to };
  const start = isPlainText(state, below) ? to : nestedMarkersEnd(state, below);
  if (from <= nestedMarkersEnd(state, first) && start > to) return { from: first.from, to };
  if (isDrawnLine(state, below)) return { from, to: to - 1 };
  return { from, to: start + /^[ \t]*/.exec(state.sliceDoc(start, below.to))![0].length };
}

/** Whether a selection of several lines ends between the markers of the last,
 *  as `- ` and `# `: the reader sees it end in front of its text. */
export function endsInMarkers(state: EditorState, from: number, to: number): boolean {
  const line = state.doc.lineAt(to);
  return markersHidden(state) && from < line.from && line.from < to && to < nestedMarkersEnd(state, line);
}

const isBlank = (text: string): boolean => /^[\s>]*$/.test(text);

/** Whether the empty line `gap` keeps what is under it from being read with
 *  `line`, right above: a table is none there, and text goes on from it, into
 *  its item. Taking `breaksAlone` joins the two, as the Delete key does. */
function keepsGap(state: EditorState, line: Line, gap: Line, breaksAlone: boolean): boolean {
  if (gap.number === state.doc.lines) return false;
  const under = state.doc.line(gap.number + 1);
  if (isBlank(under.text)) return false;
  const { lines } = readSpan(state, line.number, under.number);
  const [above, below] = [lines[0], lines[lines.length - 1]];
  const isTakenIn = below.leaf === "Table" || (/^(?:Paragraph|CodeBlock)$/.test(below.leaf ?? "") && !breaksAlone);
  return isTakenIn && below.marks.size === 0 && below.containers.length < above.containers.length;
}

/** Whether `below` is in fewer items and quotes than `line`. */
function isFurtherOut(state: EditorState, line: Line, below: Line): boolean {
  const { lines } = readSpan(state, line.number, below.number);
  return markersHidden(state) && lines[lines.length - 1].containers.length < lines[0].containers.length;
}

/** Whether `line` is text with no marker: it can go on behind other text. */
const isPlainText = (state: EditorState, line: Line): boolean => nestedMarkersEnd(state, line) === line.from && !lineStructure(state, line).inCode && !isDrawnLine(state, line);

/** The selection of whole lines without the break it ends in, and without the
 *  empty lines there, unless the line below is plain text: that goes on behind
 *  text put in, and nothing else can. Null for any other selection, and within
 *  one block of code. */
export function withoutLastBreak(state: EditorState, joinsText = true): { anchor: number; head: number } | null {
  const { from, to } = state.selection.main;
  if (from === to || state.doc.lineAt(to).from !== to || isWithinCode(state, from, to)) return null;
  const below = state.doc.lineAt(to);
  const isText = below.text.trim() !== "" && isPlainText(state, below);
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

/** Where a selection ends for Enter. One of whole lines ends in front of the
 *  break of its last line, and so does one up to a line that can not go on in
 *  the new one, as an item or a quote can in an item. */
export function wholeLinesEnd(state: EditorState): number {
  const { main } = state.selection;
  const { from } = main;
  if (endsInMarkers(state, from, main.to)) return wholeLinesEnd(state.update({ selection: { anchor: from, head: state.doc.lineAt(main.to).from }, filter: false }).state);
  const { to } = main;
  const [first, below] = [state.doc.lineAt(from), state.doc.lineAt(to)];
  if (first.from === from) return withoutLastBreak(state, !(below.from === to && isFurtherOut(state, first, below)))?.head ?? to;
  if (!markersHidden(state) || below.from !== to || from === to || isWithinCode(state, from, to)) return to;
  if (isBlank(below.text)) return keepsGap(state, first, below, false) ? to - 1 : below.to;
  // A task holds text alone, and in a quote in the item the new line is no item.
  const { list, marksAfterMarker } = lineStructure(state, first);
  const item = marksAfterMarker ? null : list;
  const next = lineStructure(state, below);
  const goesOn = isPlainText(state, below) || (item && (item.task ? next.list && !next.marksAfterMarker : next.list || !isDrawnLine(state, below)));
  if (goesOn) return to;
  const above = state.doc.lineAt(to - 1);
  const isGap = above.from === to - 1 && above.number > first.number && isBlank(above.text) && keepsGap(state, first, above, false);
  return isGap ? to - 2 : to - 1;
}

/** The document without the selected text, its lists numbered as after a
 *  Delete, for what comes in its place to count on from. */
export function withoutText(state: EditorState, from: number, to: number, typed: boolean): Edited {
  const taken = typed ? { from, to } : deletedRange(state, from, to);
  const removed = replaceStyled(state, selectedTextFrom(state, taken.from, taken.to, typed), taken.to);
  const changes = state.changes({ from: removed.from, to: removed.to, insert: removed.insert });
  const caret = removed.from + removed.caret;
  const own = { first: state.doc.lineAt(from).number, last: state.doc.lineAt(to).number };
  if (own.first === own.last) return { changes, caret };
  const settled = inGrowingWindow(state, own, (window) => settle(state, changes, own, window));
  return settled ? { changes: settled.changes, caret: settled.then.mapPos(caret, 1) } : { changes, caret };
}
