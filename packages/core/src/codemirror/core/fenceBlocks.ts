/**
 * Closed fences of one kind drawn as a block (a diagram, a form) while the
 * caret is outside them. A caret or the end of a selection inside one shows
 * its text, and leaving draws it again.
 *
 * A StateField, not a ViewPlugin: the replacement spans line breaks, and CM6
 * only honours block-level multi-line replaces delivered via a field (same
 * constraint as tableField/mathPlugin).
 */

import { type EditorSelection, type EditorState, type Range, type RangeSet, RangeValue, StateField, type Transaction } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, type WidgetType } from "@codemirror/view";

import { drawnBlocks } from "./drawnBlocks";
import { type Span } from "./editedBlocks";
import { treeEdits } from "./treeEdits";
import { nodesNamed, readAll, readChanges, type Reader } from "./treeRanges";

// Structural stand-in for a Lezer node (see `paint.ts`).
type FenceNodeLike = {
  readonly from: number;
  readonly to: number;
  getChild(type: string): { readonly from: number; readonly to: number } | null;
  getChildren(type: string): readonly unknown[];
};

export interface Fence {
  from: number;
  to: number;
  source: string;
}

/** What fences to draw, and as what. */
export interface FenceDrawing {
  /** Whether a fence with this info string is one of them. */
  isDrawn(info: string): boolean;
  widget(state: EditorState, fence: Fence, isSelected: boolean): WidgetType;
  /** Where fences are drawn again for a reason that is not in the text or the
   *  selection. */
  redrawn?(tr: Transaction): Span[];
}

function drawnFenceAt(state: EditorState, node: FenceNodeLike, { isDrawn }: FenceDrawing): Fence | null {
  const info = node.getChild("CodeInfo");
  if (!info || !isDrawn(state.sliceDoc(info.from, info.to))) return null;
  // Closed fences only (opener AND closer CodeMark). An unclosed fence runs
  // to the end of the doc — rendering it while the user is still typing
  // lines would yank the block out from under the caret.
  if (node.getChildren("CodeMark").length < 2) return null;
  // A block replace must cover whole lines. In a list item or a quote a fence
  // stands behind a prefix that each of its lines has, which goes with it.
  // Behind the marker of an item it stays as text: the block would take the
  // marker's line.
  const opener = state.doc.lineAt(node.from);
  const closer = state.doc.lineAt(node.to);
  const prefix = state.sliceDoc(opener.from, node.from);
  if (linePrefix(opener.text) !== prefix || node.to !== closer.to) return null;
  return { from: opener.from, to: node.to, source: fencedText(state, opener.to, closer.from, prefix) };
}

/** What a line of a fence has in front in a list item or a quote: spaces and
 *  the marks of the quote. */
export const linePrefix = (text: string): string => /^[\s>]*/.exec(text)![0];

/** The lines between two of a block, without its prefix. */
export function fencedText(state: EditorState, openerEnd: number, closerStart: number, prefix: string): string {
  const text = state.doc.sliceString(openerEnd + 1, closerStart - 1);
  return prefix === "" ? text : text.split("\n").map((line) => withoutPrefix(line, prefix)).join("\n");
}

/** An empty line can have less of the prefix than the others. A space behind
 *  the mark of a quote is part of the mark. */
export function withoutPrefix(line: string, prefix: string): string {
  if (!line.startsWith(prefix)) return line.slice(linePrefix(line).length);
  const text = line.slice(prefix.length);
  return prefix.endsWith(">") ? text.replace(/^ /, "") : text;
}

/** `line` behind `prefix`, for `withoutPrefix` to read back. */
export function withPrefix(line: string, prefix: string): string {
  if (line === "") return prefix.trimEnd();
  return `${prefix}${prefix.endsWith(">") && line.startsWith(" ") ? " " : ""}${line}`;
}

/** A fence as the field keeps it: where it stands is the range it
 *  is stored at, which moves with the text. */
class FenceSource extends RangeValue {
  constructor(readonly source: string) {
    super();
  }

  override eq(other: FenceSource): boolean {
    return other.source === this.source;
  }
}

const fencesOf = (drawing: FenceDrawing): Reader<FenceSource> =>
  nodesNamed("FencedCode", (state, node) => {
    const fence = drawnFenceAt(state, node, drawing);
    return fence ? [new FenceSource(fence.source).range(fence.from, fence.to)] : [];
  });

/** A fence reveals its source only when a selection ENDPOINT sits strictly
 *  inside it — click-to-edit places the caret there, and selecting within the
 *  revealed source keeps it revealed. A selection merely SPANNING the fence
 *  (drag-across, select-all, copying a region) keeps the block rendered:
 *  flipping to source mid-drag read as "copying turns it back into code",
 *  and the height jump made the drag jumpy. */
function selectionReveals(state: EditorState, fence: Fence): boolean {
  const inside = (pos: number) => pos > fence.from && pos < fence.to;
  return state.selection.ranges.some((range) => inside(range.anchor) || inside(range.head));
}

export interface FenceBlocks {
  fences: RangeSet<FenceSource>;
  decorations: DecorationSet;
}

/** A selection fully covering the fence — the click-to-select state. The
 *  widget paints it (native selection can't draw over a block widget). */
function selectionCovers(state: EditorState, fence: Fence): boolean {
  return state.selection.ranges.some(
    (range) => !range.empty && range.from <= fence.from && range.to >= fence.to,
  );
}

/** The block drawn for the fence at `from`-`to`, unless the selection
 *  reveals its source. */
function blockAt(drawing: FenceDrawing, state: EditorState, from: number, to: number, source: string): Range<Decoration> | null {
  const fence: Fence = { from, to, source };
  if (selectionReveals(state, fence)) return null;
  return Decoration.replace({ widget: drawing.widget(state, fence, selectionCovers(state, fence)), block: true }).range(from, to);
}

function build(drawing: FenceDrawing, state: EditorState, fences: RangeSet<FenceSource>): FenceBlocks {
  const ranges: Range<Decoration>[] = [];
  for (const cursor = fences.iter(); cursor.value; cursor.next()) {
    const block = blockAt(drawing, state, cursor.from, cursor.to, cursor.value.source);
    if (block) ranges.push(block);
  }
  return { fences, decorations: Decoration.set(ranges, true) };
}

/** `decorations` with the blocks of the fences touching `span` drawn
 *  again: what was drawn there goes, whatever fence it stood for. */
function redrawIn(drawing: FenceDrawing, decorations: DecorationSet, state: EditorState, fences: RangeSet<FenceSource>, { from, to }: Span): DecorationSet {
  const add: Range<Decoration>[] = [];
  fences.between(from, to, (fenceFrom, fenceTo, value) => {
    const block = blockAt(drawing, state, fenceFrom, fenceTo, value.source);
    if (block) add.push(block);
  });
  return decorations.update({ filterFrom: from, filterTo: to, filter: (drawnFrom, drawnTo) => drawnTo < from || drawnFrom > to, add });
}

/** The text a selection's ranges hold, as sorted spans that do not
 *  overlap. A caret holds none: its span is empty. */
function held(selection: EditorSelection): Span[] {
  const spans: Span[] = [];
  for (const { from, to } of selection.ranges) {
    const last = spans[spans.length - 1];
    if (last && from <= last.to) last.to = Math.max(last.to, to);
    else spans.push({ from, to });
  }
  return spans;
}

/** Where exactly one of `a` and `b` holds the text, both being `held`
 *  spans: cut at every edge of either, each piece is in or out of each. */
function heldByOne(a: Span[], b: Span[]): Span[] {
  const cuts = [...a, ...b].flatMap(({ from, to }) => [from, to]).sort((x, y) => x - y);
  const differ: Span[] = [];
  let i = 0;
  let j = 0;
  for (let k = 0; k + 1 < cuts.length; k++) {
    const from = cuts[k];
    while (i < a.length && a[i].to <= from) i++;
    while (j < b.length && b[j].to <= from) j++;
    const inA = i < a.length && a[i].from <= from;
    const inB = j < b.length && b[j].from <= from;
    if (inA !== inB) differ.push({ from, to: cuts[k + 1] });
  }
  return differ;
}

/** The ends of a selection's ranges in document order: ranges are sorted
 *  and do not overlap, so their `from`s and `to`s are too. */
const endsOf = (selection: EditorSelection): number[] => selection.ranges.flatMap(({ from, to }) => [from, to]);

/** The ends one selection has and the other does not, as points: walking
 *  both in order, an end the other also has at the same place cancels. */
function endsMoved(before: EditorSelection, after: EditorSelection): Span[] {
  const a = endsOf(before);
  const b = endsOf(after);
  const moved: Span[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (j === b.length || a[i] < b[j]) moved.push({ from: a[i], to: a[i++] });
    else if (i === a.length || b[j] < a[i]) moved.push({ from: b[j], to: b[j++] });
    else {
      i++;
      j++;
    }
  }
  return moved;
}

/** Where a selection going from `before` to `after` can flip a fence between
 *  text, block and covered block. Source shows where an end of a range
 *  stands, so where an end left or arrived. A covered fence lies inside one
 *  non-empty range, so a fence gains or loses its cover only where one
 *  selection holds text the other does not, or across an end where two
 *  ranges touch, which merging or parting them moves. */
function selectionMoved(before: EditorSelection, after: EditorSelection): Span[] {
  return [...endsMoved(before, after), ...heldByOne(held(before), held(after))];
}

/** Where `tr` can change what is drawn for fences it leaves in place: the
 *  text it replaced, and where the selection moved. */
function touchedBy(tr: Transaction): Span[] {
  const spans: Span[] = [];
  tr.changes.iterChangedRanges((_fromA, _toA, from, to) => spans.push({ from, to }));
  if (tr.selection || tr.docChanged) spans.push(...selectionMoved(tr.startState.selection.map(tr.changes), tr.state.selection));
  return spans;
}

export function fenceBlocksField(drawing: FenceDrawing): StateField<FenceBlocks> {
  const fencesIn = fencesOf(drawing);
  return StateField.define<FenceBlocks>({
    create: (state) => build(drawing, state, readAll(state, fencesIn)),
    update(value, tr) {
      // The fences are kept up to date by the blocks around each edit, and as
      // the parser moves on (`treeRanges.ts`). What is drawn moves with the
      // text, and is drawn again only where a fence was read again or the
      // edit or the selection can have flipped one between text and block.
      const { ranges: fences, read } = readChanges(value.fences, tr, fencesIn);
      const asked = drawing.redrawn?.(tr) ?? [];
      if (fences === value.fences && !tr.selection && asked.length === 0) return value;
      if (!read) return build(drawing, tr.state, fences);
      let decorations = tr.docChanged ? value.decorations.map(tr.changes) : value.decorations;
      for (const span of [...read, ...touchedBy(tr), ...asked]) decorations = redrawIn(drawing, decorations, tr.state, fences, span);
      return { fences, decorations };
    },
    provide: (field) => [
      treeEdits,
      EditorView.decorations.from(field, (value) => value.decorations),
      // The replaced span is atomic: the caret skips over the widget instead
      // of stepping through hidden fence source. Revealed fences carry no
      // replace decoration, so caret motion inside them stays free.
      EditorView.atomicRanges.of((view) => view.state.field(field, false)?.decorations ?? Decoration.none),
      drawnBlocks.of((state) => state.field(field, false)?.decorations ?? Decoration.none),
    ],
  });
}
