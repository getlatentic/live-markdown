/** A selection takes a block of math whole or not at all. It is drawn as one
 *  thing, and an edit of a part of it would leave one of its `$$` lines, which
 *  shows and pairs with the next in the note. */

import { EditorSelection, EditorState, type SelectionRange } from "@codemirror/state";

import { mathPlugin } from "./mathPlugin";

/** The block of math `pos` is within, not at an edge of. */
function blockAround(state: EditorState, pos: number): { from: number; to: number } | null {
  let found: { from: number; to: number } | null = null;
  state.field(mathPlugin, false)?.decorations.between(pos, pos, (from, to, deco) => {
    if (deco.spec.block === true && from < pos && pos < to) found = { from, to };
  });
  return found;
}

/** `range` with all of each block it reaches into from outside. */
function wholeBlocks(state: EditorState, range: SelectionRange): SelectionRange {
  const [first, last] = [blockAround(state, range.from), blockAround(state, range.to)];
  if (first && last && first.from === last.from) return range;
  const [from, to] = [first?.from ?? range.from, last?.to ?? range.to];
  if (from === range.from && to === range.to) return range;
  return range.anchor <= range.head ? EditorSelection.range(from, to) : EditorSelection.range(to, from);
}

export const wholeFormulas = EditorState.transactionFilter.of((tr) => {
  if (tr.docChanged || !tr.selection) return tr;
  const { ranges, mainIndex } = tr.selection;
  const whole = ranges.map((range) => (range.empty ? range : wholeBlocks(tr.startState, range)));
  if (whole.every((range, i) => range === ranges[i])) return tr;
  return [tr, { selection: EditorSelection.create(whole, mainIndex), sequential: true }];
});
