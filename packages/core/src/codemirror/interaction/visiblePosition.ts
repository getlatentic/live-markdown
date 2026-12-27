/**
 * Visible-position navigation across hidden, atomic ranges.
 *
 * In Rich Edit Mode the caret may never land *inside* an atomic range — a
 * hidden inline marker (`**`, `[`, `` ` ``, …) or a whole table's `| … |` block
 * source. These helpers return the next / previous position that sits outside
 * every atomic range, so the arrow keys and the delete normalizer step *over* a
 * table the same way they step over an inline marker instead of walking into
 * its hidden source.
 *
 * The ranges come from CM6's `EditorView.atomicRanges` facet, where every
 * source registers them: the decoration plugin's inline markers, list
 * continuation indents, tables, and each extension module (`[[`, `==`, `$`,
 * footnotes, diagrams). The facet alone governs CM6's *default* commands; our
 * `Prec.high` arrow/delete handlers run instead, so they read it here.
 *
 * A range that draws content (a formula, an image: see `contentWidget`) is
 * stepped over like a marker, but deleted whole: it is the visible character
 * beside the caret.
 *
 * "Inside" is strict: a position at a range's `from` or `to` is a boundary the
 * caret may rest on, not inside it.
 */

import { findClusterBreak, type EditorState, type Line } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import { closingAt } from "../core/closingHashes";
import { isContentWidget } from "../core/contentWidget";
import { drawnBlocks } from "../core/drawnBlocks";
import { blockPrefixEnd, lineStructure, nestedMarkersEnd } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { tableField } from "../table/tableField";

type RangeQueryable = {
  between(from: number, to: number, f: (from: number, to: number, value: unknown) => void | false): void;
};

/** An atomic range, and whether it draws content (a formula, an image) rather
 *  than hiding a marker. */
interface Atom {
  from: number;
  to: number;
  content: boolean;
}

/** Every set of ranges the caret may not stop inside: the painter's hidden
 *  markers, list indents, tables and each extension module register them all
 *  on CodeMirror's `atomicRanges` facet. */
function atomicSets(view: EditorView): RangeQueryable[] {
  return view.state.facet(EditorView.atomicRanges).map((ranges) => ranges(view));
}

/** Drawn content is one visible character: a content widget, or a block
 *  (a formula, a diagram) whose hidden source spans lines. Skipping a block
 *  as markup would land on the line break past it, and a delete there would
 *  join lines inside the block. Tables have their own steps (`tableEdgeAt`). */
function isContent(view: EditorView, from: number, to: number, value: unknown): boolean {
  return isContentWidget(value) || (isBlock(view.state, from, to) && !isTable(view, from, to));
}

/** Drawn over lines, not over part of one. */
const isBlock = (state: EditorState, from: number, to: number): boolean => state.doc.lineAt(from).to < to;

function isTable(view: EditorView, from: number, to: number): boolean {
  let found = false;
  view.state.field(tableField, false)?.between(from, from, (f, t) => {
    if (f !== from || t !== to) return;
    found = true;
    return false;
  });
  return found;
}

/** The first atomic range at `p` that `match` accepts, or null. */
function findAtom(view: EditorView, p: number, match: (from: number, to: number) => boolean): Atom | null {
  let found: Atom | null = null;
  for (const set of atomicSets(view)) {
    if (found) break;
    set.between(p, p, (from, to, value) => {
      if (!match(from, to)) return;
      found = { from, to, content: isContent(view, from, to, value) };
      return false;
    });
  }
  return found;
}

/** Past the line's own marker and the spaces it is indented by. */
export function pastPrefix(state: EditorState, line: Line): number {
  return Math.max(blockPrefixEnd(state, line), line.from + /^[ \t]*/.exec(line.text)![0].length);
}

/** A drawn block (a formula, a diagram, a table) with an edge at `pos` that
 *  is also the edge of its line's text: where the caret rests beside it. */
export function drawnBlockEdgeAt(state: EditorState, pos: number): { from: number; to: number } | null {
  const line = state.doc.lineAt(pos);
  const textFrom = pastPrefix(state, line);
  const atEdge = (from: number, to: number) => (line.from <= from && from <= pos && pos <= textFrom) || (to === pos && pos === line.to);
  let found: { from: number; to: number } | null = null;
  for (const blocks of state.facet(drawnBlocks)) {
    blocks(state).between(pos, pos, (from, to) => {
      if (!atEdge(from, to) || !isBlock(state, from, to)) return;
      found = { from, to };
      return false;
    });
    if (found) break;
  }
  return found;
}

/** The atomic range strictly containing `p` (inline marker or table), or null. */
function containingAtomic(view: EditorView, p: number): Atom | null {
  return findAtom(view, p, (from, to) => from < p && p < to);
}

/**
 * A table whose far edge sits exactly at `p` in the direction of travel — its
 * `to` when stepping backward, its `from` when stepping forward. Block widgets
 * paint position `to` on the blank line just past the table (and `from` on the
 * line just before), so resting the caret there looks identical to the adjacent
 * line — a press that seems to do nothing. Treat the edge like the inside of the
 * table and step over the whole grid, so the caret moves through it in one key.
 */
function tableEdgeAt(
  view: EditorView,
  p: number,
  dir: "backward" | "forward",
): { from: number; to: number } | null {
  let found: { from: number; to: number } | null = null;
  view.state.field(tableField, false)?.between(p, p, (from, to) => {
    if (dir === "backward" ? to === p : from === p) {
      found = { from, to };
      return false;
    }
  });
  return found;
}

/** The atomic range whose far edge sits exactly at `p` on the given side —
 *  the trailing edge when looking backward, the leading edge when forward.
 *  Zero-length ranges aren't skippable content. */
function atomicTouching(view: EditorView, p: number, side: "before" | "after"): Atom | null {
  return findAtom(view, p, (from, to) => from !== to && (side === "before" ? to === p : from === p));
}

/**
 * The visible grapheme immediately before/after `pos` as a deletable source
 * range, skipping any hidden markers between it and the caret — or null at the
 * document edge. Unlike {@link previousVisiblePosition} (a caret MOTION stop),
 * this never folds a marker into the range: deleting it removes exactly one
 * visible character, so `**Compose**` backspaced from either side of its
 * hidden closing `**` becomes `**Compos**`, never raw `**Compos`. A newline
 * counts as the adjacent char — callers treat that as a line-join.
 */
export function visibleCharBefore(
  view: EditorView,
  pos: number,
): { from: number; to: number } | null {
  let e = pos;
  for (;;) {
    const range = containingAtomic(view, e) ?? atomicTouching(view, e, "before");
    if (!range) break;
    if (range.content) return { from: range.from, to: range.to };
    e = range.from;
  }
  if (e <= 0) return null;
  const line = view.state.doc.lineAt(e);
  if (e === line.from) return { from: e - 1, to: e };
  return { from: line.from + findClusterBreak(line.text, e - line.from, false), to: e };
}

export function visibleCharAfter(
  view: EditorView,
  pos: number,
): { from: number; to: number } | null {
  const docLen = view.state.doc.length;
  let s = pos;
  for (;;) {
    const range = containingAtomic(view, s) ?? atomicTouching(view, s, "after");
    if (!range) break;
    if (range.content) return { from: range.from, to: range.to };
    s = range.to;
  }
  if (s >= docLen) return null;
  const line = view.state.doc.lineAt(s);
  if (s === line.to) return { from: s, to: s + 1 };
  return { from: s, to: line.from + findClusterBreak(line.text, s - line.from, true) };
}

/** The hidden end of a heading is one place, in front of it: a step that
 *  comes to it from below stops there, and one from there passes it. */
export function previousVisiblePosition(view: EditorView, pos: number): number {
  const stood = closingAt(view.state, pos)?.from ?? pos;
  const p = stepBack(view, stood);
  return closingAt(view.state, p)?.from ?? p;
}

export function nextVisiblePosition(view: EditorView, pos: number): number {
  const closing = closingAt(view.state, pos);
  if (closing?.to === view.state.doc.length) return pos;
  const p = stepForward(view, closing?.to ?? pos);
  return closingAt(view.state, p)?.from ?? p;
}

function stepBack(view: EditorView, pos: number): number {
  if (pos <= 0) return 0;
  // `stood` is where the walk stands once past the hidden ranges it has met.
  // A caret where one arriving at the line lands is past its markers and the
  // drawn spaces between them: the step goes to the line above.
  const line = view.state.doc.lineAt(pos);
  const atTextStart = pos > line.from && pos === afterLineMarker(view, line.from);
  let stood = atTextStart ? line.from : pos;
  // From the text no step ends among the markers; from their indent it may.
  const fromText = !amongMarkers(view, pos);
  if (stood === 0) return afterLineMarker(view, 0);
  let p = stood - 1;
  while (p > 0) {
    const inside = containingAtomic(view, p);
    // Drawn content is the one character this step passes.
    if (inside?.content && inside.to === stood) return inside.from;
    const range = inside ?? tableEdgeAt(view, p, "backward");
    if (!range && !(fromText && amongMarkers(view, p))) return p;
    stood = range ? beforeIndent(view, range.from) : view.state.doc.lineAt(p).from;
    p = stood - 1;
  }
  // In front of the first line's marker is no place to rest; in front of a
  // table that starts the document is.
  if (tableEdgeAt(view, 0, "forward")) return 0;
  return fromText && line.from === 0 && amongMarkers(view, 0) ? nestedMarkersEnd(view.state, line) : afterLineMarker(view, 0);
}

/** `pos` is in front of a hidden marker its line starts with, where a letter would
 *  turn the marker into text. In code, what looks like one is code. */
function amongMarkers(view: EditorView, pos: number): boolean {
  if (!markersHidden(view.state)) return false;
  const line = view.state.doc.lineAt(pos);
  return pos < nestedMarkersEnd(view.state, line) && !lineStructure(view.state, line).inCode;
}

/** The start of the line `pos` is on, when only the line's indent stands
 *  before `pos`: a nested item's marker and its indent are passed as one. */
function beforeIndent(view: EditorView, pos: number): number {
  const line = view.state.doc.lineAt(pos);
  return line.text.slice(0, pos - line.from).trim() === "" ? line.from : pos;
}

function stepForward(view: EditorView, pos: number): number {
  const docLen = view.state.doc.length;
  if (pos >= docLen) return docLen;
  let stood = pos;
  let p = pos + 1;
  while (p < docLen) {
    const inside = containingAtomic(view, p);
    // Drawn content is the one character this step passes.
    if (inside?.content && inside.from === stood) return inside.to;
    const range = inside ?? tableEdgeAt(view, p, "forward");
    if (!range) return afterLineMarker(view, p);
    stood = range.to;
    p = stood + 1;
  }
  return docLen;
}

/** A caret arriving in front of a line's marker (bullet, number, checkbox,
 *  hashes, quote) lands after it: in front of it is no place to type, and
 *  the next step from there would pass over the line's first character.
 *  Only the markers the parser says start the line are passed: drawn
 *  content there (a formula, an image, a block) is the first character. */
function afterLineMarker(view: EditorView, pos: number): number {
  const line = view.state.doc.lineAt(pos);
  if (line.text.slice(0, pos - line.from).trim() !== "") return pos;
  const indentEnd = line.from + (line.text.length - line.text.trimStart().length);
  const prefixEnd = Math.max(nestedMarkersEnd(view.state, line), indentEnd);
  const markerAt = (p: number): Atom | null => {
    const atom = atomicTouching(view, p, "after");
    return atom && atom.to <= prefixEnd ? atom : null;
  };
  // A nested item's marker stands after its indent.
  // The spaces between a line's quote marks, and after the last, are drawn,
  // yet still the marks'.
  const pastSpaces = (q: number) => q + /^[ \t]*/.exec(view.state.sliceDoc(q, prefixEnd))![0].length;
  let p = markerAt(indentEnd) ? indentEnd : pos;
  for (let marker = markerAt(p); marker; marker = markerAt(pastSpaces(p))) p = marker.to;
  return p > pos ? pastSpaces(p) : p;
}
