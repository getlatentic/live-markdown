/**
 * Mermaid fences (#125) — a CLOSED ```mermaid fence renders as a diagram
 * block while the caret is outside it; a caret or selection touching the
 * fence reveals the source (the code-block contract), and leaving re-renders.
 *
 * A StateField, not a ViewPlugin: the replacement spans line breaks, and CM6
 * only honours block-level multi-line replaces delivered via a field (same
 * constraint as tableField/mathPlugin).
 */

import { isMermaidFenceInfo } from "./mermaidRender";
import { type EditorSelection, type EditorState, type Range, type RangeSet, RangeValue, StateField, type Transaction } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";

import { drawnBlocks } from "../core/drawnBlocks";
import { type Span } from "../core/editedBlocks";
import { treeEdits } from "../core/treeEdits";
import { nodesNamed, readAll, readChanges } from "../core/treeRanges";
import { MermaidWidget } from "./mermaidWidget";

// Structural stand-in for a Lezer node (see `paint.ts`).
type FenceNodeLike = {
  readonly from: number;
  readonly to: number;
  getChild(type: string): { readonly from: number; readonly to: number } | null;
  getChildren(type: string): readonly unknown[];
};

export interface MermaidFence {
  from: number;
  to: number;
  source: string;
}


function mermaidFenceAt(state: EditorState, node: FenceNodeLike): MermaidFence | null {
  const info = node.getChild("CodeInfo");
  if (!info || !isMermaidFenceInfo(state.sliceDoc(info.from, info.to))) return null;
  // Closed fences only (opener AND closer CodeMark). An unclosed fence runs
  // to the end of the doc — rendering it while the user is still typing
  // lines would yank the block out from under the caret.
  if (node.getChildren("CodeMark").length < 2) return null;
  // A block replace must cover whole lines. A fence indented inside a list
  // item starts mid-line, so it stays as source instead.
  const opener = state.doc.lineAt(node.from);
  const closer = state.doc.lineAt(node.to);
  if (node.from !== opener.from || node.to !== closer.to) return null;
  const text = node.getChild("CodeText");
  return {
    from: node.from,
    to: node.to,
    source: text ? state.sliceDoc(text.from, text.to) : "",
  };
}

/** A diagram fence as the field keeps it: where it stands is the range it
 *  is stored at, which moves with the text. */
class FenceSource extends RangeValue {
  constructor(readonly source: string) {
    super();
  }

  override eq(other: FenceSource): boolean {
    return other.source === this.source;
  }
}

const diagramFences = nodesNamed<FenceSource>("FencedCode", (state, node) => {
  const fence = mermaidFenceAt(state, node);
  return fence ? [new FenceSource(fence.source).range(fence.from, fence.to)] : [];
});

/** A fence reveals its source only when a selection ENDPOINT sits strictly
 *  inside it — click-to-edit places the caret there, and selecting within the
 *  revealed source keeps it revealed. A selection merely SPANNING the fence
 *  (drag-across, select-all, copying a region) keeps the diagram rendered:
 *  flipping to source mid-drag read as "copying turns it back into code",
 *  and the height jump made the drag jumpy. */
function selectionReveals(state: EditorState, fence: MermaidFence): boolean {
  const inside = (pos: number) => pos > fence.from && pos < fence.to;
  return state.selection.ranges.some((range) => inside(range.anchor) || inside(range.head));
}

interface MermaidFieldValue {
  fences: RangeSet<FenceSource>;
  decorations: DecorationSet;
}

/** A selection fully covering the fence — the click-to-select state. The
 *  widget paints it (native selection can't draw over a block widget). */
function selectionCovers(state: EditorState, fence: MermaidFence): boolean {
  return state.selection.ranges.some(
    (range) => !range.empty && range.from <= fence.from && range.to >= fence.to,
  );
}

/** The diagram drawn for the fence at `from`-`to`, unless the selection
 *  reveals its source. */
function diagramAt(state: EditorState, from: number, to: number, source: string): Range<Decoration> | null {
  const fence: MermaidFence = { from, to, source };
  if (selectionReveals(state, fence)) return null;
  return Decoration.replace({ widget: new MermaidWidget(source, selectionCovers(state, fence)), block: true }).range(from, to);
}

function build(state: EditorState, fences: RangeSet<FenceSource>): MermaidFieldValue {
  const ranges: Range<Decoration>[] = [];
  for (const cursor = fences.iter(); cursor.value; cursor.next()) {
    const diagram = diagramAt(state, cursor.from, cursor.to, cursor.value.source);
    if (diagram) ranges.push(diagram);
  }
  return { fences, decorations: Decoration.set(ranges, true) };
}

/** `decorations` with the diagrams of the fences touching `span` drawn
 *  again: what was drawn there goes, whatever fence it stood for. */
function redrawIn(decorations: DecorationSet, state: EditorState, fences: RangeSet<FenceSource>, { from, to }: Span): DecorationSet {
  const add: Range<Decoration>[] = [];
  fences.between(from, to, (fenceFrom, fenceTo, value) => {
    const diagram = diagramAt(state, fenceFrom, fenceTo, value.source);
    if (diagram) add.push(diagram);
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
 *  source, diagram and covered diagram. Source shows where an end of a range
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

export const mermaidField = StateField.define<MermaidFieldValue>({
  create: (state) => build(state, readAll(state, diagramFences)),
  update(value, tr) {
    // The fences are kept up to date by the blocks around each edit, and as
    // the parser moves on (`treeRanges.ts`). What is drawn moves with the
    // text, and is drawn again only where a fence was read again or the
    // edit or the selection can have flipped one between diagram and source.
    const { ranges: fences, read } = readChanges(value.fences, tr, diagramFences);
    if (fences === value.fences && !tr.selection) return value;
    if (!read) return build(tr.state, fences);
    let decorations = tr.docChanged ? value.decorations.map(tr.changes) : value.decorations;
    for (const span of [...read, ...touchedBy(tr)]) decorations = redrawIn(decorations, tr.state, fences, span);
    return { fences, decorations };
  },
  provide: (field) => [
    treeEdits,
    EditorView.decorations.from(field, (value) => value.decorations),
    // The replaced span is atomic: the caret skips over the widget instead
    // of stepping through hidden fence source. Revealed fences carry no
    // replace decoration, so caret motion inside them stays free.
    EditorView.atomicRanges.of(
      (view) => view.state.field(field, false)?.decorations ?? Decoration.none,
    ),
    drawnBlocks.of((state) => state.field(field, false)?.decorations ?? Decoration.none),
  ],
});
