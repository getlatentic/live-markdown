/**
 * The markers a format toggle writes with nothing selected, before anything is
 * typed between them. `****` is no bold to the grammar, so no node hides it:
 * the reader would see asterisks, or a rule where they fill a line. The toggle
 * remembers the pairs it made. They are hidden while the caret waits between
 * them, a second press takes one away, and a caret that leaves without typing
 * takes them all. In source mode they are text and stay.
 */

import { EditorSelection, EditorState, Prec, StateEffect, StateField, Transaction, type Extension } from "@codemirror/state";
import { type Command, Decoration, type DecorationSet, EditorView, keymap } from "@codemirror/view";

import { markersHidden } from "../core/markersHidden";

/** A marker of `size` characters at `from`, and the same before `to`. */
interface EmptyPair {
  from: number;
  to: number;
  size: number;
  markName: string;
}

const setPairs = StateEffect.define<readonly EmptyPair[]>();

/** The pairs around the caret, the outermost first. */
const emptyPairs = StateField.define<readonly EmptyPair[]>({
  create: () => [],
  update(pairs, tr) {
    const set = tr.effects.find((effect) => effect.is(setPairs));
    if (set) return set.value;
    return tr.docChanged || tr.selection ? [] : pairs;
  },
  provide: (field) => EditorView.decorations.compute([field], (state) => hidden(state, state.field(field))),
});

const caretIn = (pairs: readonly EmptyPair[]): number => {
  const inner = pairs[pairs.length - 1];
  return inner.from + inner.size;
};

function hidden(state: EditorState, pairs: readonly EmptyPair[]): DecorationSet {
  if (pairs.length === 0 || !markersHidden(state)) return Decoration.none;
  const [{ from, to }] = pairs;
  const caret = caretIn(pairs);
  return Decoration.set([Decoration.replace({}).range(from, caret), Decoration.replace({}).range(caret, to)]);
}

const pairsOf = (state: EditorState): readonly EmptyPair[] => state.field(emptyPairs, false) ?? [];

/** Write `marker` twice at `at`, with the caret between. */
export function insertPair(view: EditorView, at: number, marker: string, markName: string): void {
  const size = marker.length;
  const around = pairsOf(view.state).map((pair) => ({ ...pair, to: pair.to + 2 * size }));
  view.dispatch({
    changes: { from: at, insert: marker + marker },
    selection: EditorSelection.cursor(at + size),
    effects: setPairs.of([...around, { from: at, to: at + 2 * size, size, markName }]),
    userEvent: "input.format.wrap",
  });
}

/** Take away the empty pair of `markName` the caret waits in, if there is one. */
export function removePair(view: EditorView, markName: string): boolean {
  const pairs = pairsOf(view.state);
  const pair = pairs.find((each) => each.markName === markName);
  if (!pair) return false;
  const changes = view.state.changes([
    { from: pair.from, to: pair.from + pair.size },
    { from: pair.to - pair.size, to: pair.to },
  ]);
  const rest = pairs.filter((each) => each !== pair).map((each) => ({ ...each, from: changes.mapPos(each.from, -1), to: changes.mapPos(each.to, 1) }));
  view.dispatch({ changes, effects: setPairs.of(rest), userEvent: "input.format.unwrap" });
  return true;
}

/** A caret that moves off takes the pairs with it. Not an edit to undo: the
 *  history then has nothing left of the toggle either. */
const goWithTheCaret = EditorState.transactionFilter.of((tr) => {
  const pairs = pairsOf(tr.startState);
  if (pairs.length === 0 || !markersHidden(tr.startState) || tr.docChanged || !tr.selection) return tr;
  const { main } = tr.selection;
  if (main.empty && main.head === caretIn(pairs)) return tr;
  const [{ from, to }] = pairs;
  return [tr, { changes: { from, to }, annotations: Transaction.addToHistory.of(false), sequential: true }];
});

/** Drop the pairs, and say whether there were any. */
function drop(view: EditorView): boolean {
  const pairs = pairsOf(view.state);
  if (pairs.length === 0 || !markersHidden(view.state)) return false;
  const [{ from, to }] = pairs;
  view.dispatch({ changes: { from, to }, annotations: Transaction.addToHistory.of(false) });
  return true;
}

/** A key that steps, or acts on the line, does so as if no pair were there. */
const dropFirst: Command = (view) => {
  drop(view);
  return false;
};

/** Ahead of the keys that step, split, indent or delete. */
export const emptyFormatPairs: Extension = [
  emptyPairs,
  goWithTheCaret,
  Prec.highest(
    keymap.of([
      { key: "Backspace", run: drop },
      { key: "Delete", run: dropFirst },
      { key: "Enter", run: dropFirst, shift: dropFirst },
      { key: "Tab", run: dropFirst, shift: dropFirst },
      { key: "ArrowLeft", run: dropFirst, shift: dropFirst },
      { key: "ArrowRight", run: dropFirst, shift: dropFirst },
    ]),
  ),
];
