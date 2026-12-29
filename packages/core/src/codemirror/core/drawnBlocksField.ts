/**
 * Blocks of one kind drawn in place of their lines (a diagram, a form, HTML)
 * while the caret is outside them. A caret or the end of a selection inside one
 * shows its text, and leaving draws it again.
 *
 * A StateField, not a ViewPlugin: the replacement spans line breaks, and CM6
 * only honours block-level multi-line replaces delivered via a field (same
 * constraint as tableField/mathPlugin).
 */

import { type EditorSelection, type EditorState, type Range, type RangeSet, RangeValue, StateField, type Transaction } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, type WidgetType } from "@codemirror/view";

import { drawnBlocks } from "./drawnBlocks";
import { type Span } from "./editedBlocks";
import { linePrefix } from "./linePrefix";
import { treeEdits } from "./treeEdits";
import { nodesNamed, readAll, readChanges, type Reader } from "./treeRanges";

/** Whole lines, and the text on them that is drawn. */
export interface SourceBlock {
  from: number;
  to: number;
  source: string;
}

/** What blocks to draw, and as what. */
export interface BlockDrawing {
  /** The name of their nodes in the syntax tree. */
  readonly node: string;
  /** The block of such a node; null for one that stays as text. */
  blockAt(state: EditorState, node: Parameters<Parameters<typeof nodesNamed>[1]>[1]): SourceBlock | null;
  widget(state: EditorState, block: SourceBlock, isSelected: boolean): WidgetType;
  /** Where blocks are drawn again for a reason that is not in the text or the
   *  selection. */
  redrawn?(tr: Transaction): Span[];
}

/** A block as the field keeps it: where it stands is the range it
 *  is stored at, which moves with the text. */
class BlockSource extends RangeValue {
  constructor(readonly source: string) {
    super();
  }

  override eq(other: BlockSource): boolean {
    return other.source === this.source;
  }
}

const blocksOf = (drawing: BlockDrawing): Reader<BlockSource> =>
  nodesNamed(drawing.node, (state, node) => {
    const block = drawing.blockAt(state, node);
    return block ? [new BlockSource(block.source).range(block.from, block.to)] : [];
  });

/** A block reveals its source only when a selection ENDPOINT sits strictly
 *  inside it — click-to-edit places the caret there, and selecting within the
 *  revealed source keeps it revealed. A selection merely SPANNING the block
 *  (drag-across, select-all, copying a region) keeps the block rendered:
 *  flipping to source mid-drag read as "copying turns it back into code",
 *  and the height jump made the drag jumpy. */
function selectionReveals(state: EditorState, block: SourceBlock): boolean {
  // In a quote or an item the caret in front of it is behind the marks.
  const { from, text } = state.doc.lineAt(block.from);
  const start = from + linePrefix(text).length;
  const inside = (pos: number) => pos > start && pos < block.to;
  return state.selection.ranges.some((range) => inside(range.anchor) || inside(range.head));
}

export interface DrawnBlockSet {
  blocks: RangeSet<BlockSource>;
  decorations: DecorationSet;
}

/** A selection fully covering the block — the click-to-select state. The
 *  widget paints it (native selection can't draw over a block widget). */
function selectionCovers(state: EditorState, block: SourceBlock): boolean {
  return state.selection.ranges.some(
    (range) => !range.empty && range.from <= block.from && range.to >= block.to,
  );
}

/** What is drawn over `from` to `to`, unless the selection reveals the
 *  source. */
function blockAt(drawing: BlockDrawing, state: EditorState, from: number, to: number, source: string): Range<Decoration> | null {
  const block: SourceBlock = { from, to, source };
  if (selectionReveals(state, block)) return null;
  return Decoration.replace({ widget: drawing.widget(state, block, selectionCovers(state, block)), block: true }).range(from, to);
}

function build(drawing: BlockDrawing, state: EditorState, blocks: RangeSet<BlockSource>): DrawnBlockSet {
  const ranges: Range<Decoration>[] = [];
  for (const cursor = blocks.iter(); cursor.value; cursor.next()) {
    const block = blockAt(drawing, state, cursor.from, cursor.to, cursor.value.source);
    if (block) ranges.push(block);
  }
  return { blocks, decorations: Decoration.set(ranges, true) };
}

/** `decorations` with the blocks touching `span` drawn again: what was drawn
 *  there goes, whatever block it stood for. */
function redrawIn(drawing: BlockDrawing, decorations: DecorationSet, state: EditorState, blocks: RangeSet<BlockSource>, { from, to }: Span): DecorationSet {
  const add: Range<Decoration>[] = [];
  blocks.between(from, to, (blockFrom, blockTo, value) => {
    const block = blockAt(drawing, state, blockFrom, blockTo, value.source);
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

/** Where a selection going from `before` to `after` can flip a block between
 *  text, block and covered block. Source shows where an end of a range
 *  stands, so where an end left or arrived. A covered block lies inside one
 *  non-empty range, so a block gains or loses its cover only where one
 *  selection holds text the other does not, or across an end where two
 *  ranges touch, which merging or parting them moves. */
function selectionMoved(before: EditorSelection, after: EditorSelection): Span[] {
  return [...endsMoved(before, after), ...heldByOne(held(before), held(after))];
}

/** Where `tr` can change what is drawn for blocks it leaves in place: the
 *  text it replaced, and where the selection moved. */
function touchedBy(tr: Transaction): Span[] {
  const spans: Span[] = [];
  tr.changes.iterChangedRanges((_fromA, _toA, from, to) => spans.push({ from, to }));
  if (tr.selection || tr.docChanged) spans.push(...selectionMoved(tr.startState.selection.map(tr.changes), tr.state.selection));
  return spans;
}

export function drawnBlocksField(drawing: BlockDrawing): StateField<DrawnBlockSet> {
  const blocksIn = blocksOf(drawing);
  return StateField.define<DrawnBlockSet>({
    create: (state) => build(drawing, state, readAll(state, blocksIn)),
    update(value, tr) {
      // The blocks are kept up to date by the blocks around each edit, and as
      // the parser moves on (`treeRanges.ts`). What is drawn moves with the
      // text, and is drawn again only where a block was read again or the
      // edit or the selection can have flipped one between text and block.
      const { ranges: blocks, read } = readChanges(value.blocks, tr, blocksIn);
      const asked = drawing.redrawn?.(tr) ?? [];
      if (blocks === value.blocks && ((!tr.selection && asked.length === 0) || blocks.size === 0)) return value;
      if (!read) return build(drawing, tr.state, blocks);
      let decorations = tr.docChanged ? value.decorations.map(tr.changes) : value.decorations;
      for (const span of [...read, ...touchedBy(tr), ...asked]) decorations = redrawIn(drawing, decorations, tr.state, blocks, span);
      return { blocks, decorations };
    },
    provide: (field) => [
      treeEdits,
      EditorView.decorations.from(field, (value) => value.decorations),
      // The replaced span is atomic: the caret skips over the widget instead
      // of stepping through hidden block source. Revealed blocks carry no
      // replace decoration, so caret motion inside them stays free.
      EditorView.atomicRanges.of((view) => view.state.field(field, false)?.decorations ?? Decoration.none),
      drawnBlocks.of((state) => state.field(field, false)?.decorations ?? Decoration.none),
    ],
  });
}
