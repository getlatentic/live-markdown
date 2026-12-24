/**
 * A line's own marker — `# `, `- `, `- [ ] `, `> ` — is hidden, yet a
 * selection can start in front of it: Shift-⌘-← and a triple click put the
 * selection's start at the line's start. Typing, pasting, cutting or deleting
 * over such a selection replaces only the text the reader saw selected, and
 * the line keeps its marker, as a word processor keeps a paragraph's style.
 */

import { EditorSelection, EditorState, Transaction, type ChangeSpec } from "@codemirror/state";

import { blockPrefixEnd } from "../core/lineStructure";

/** Where the visible text of the selection `from`–`to` starts: past the
 *  marker of the line it starts on, when it starts in front of the marker and
 *  reaches past it. A selection of the marker alone is left as it is, and so
 *  is one that deletes whole lines, line break included: nothing remains for
 *  the marker to style. `typed` says text takes the selection's place. */
export function selectedTextFrom(state: EditorState, from: number, to: number, typed = false): number {
  if (!typed && state.doc.lineAt(to).from === to) return from;
  const line = state.doc.lineAt(from);
  const prefixEnd = blockPrefixEnd(state, line);
  // Hashes with no space after them are a marker only while nothing follows:
  // text put behind them would make them text (`#z`).
  const bareHashes = /#+$/.exec(state.sliceDoc(line.from, prefixEnd))?.[0].length ?? 0;
  const textFrom = prefixEnd - bareHashes;
  return from < textFrom && to > prefixEnd ? textFrom : from;
}

/** The edits CodeMirror makes from a selection the user replaces. An IME
 *  composition is left alone: its text is already in the page, and moving it
 *  would split the composition from the text it composes. */
const REPLACING = ["input.type", "input.paste", "input.drop", "delete.cut"];

function replacesSelection(tr: Transaction): boolean {
  return tr.docChanged && !tr.isUserEvent("input.type.compose") && REPLACING.some((event) => tr.isUserEvent(event));
}

export const linePrefixGuard = EditorState.transactionFilter.of((tr: Transaction) => {
  if (!replacesSelection(tr)) return tr;
  const { startState } = tr;
  const selected = startState.selection.ranges.filter((range) => !range.empty);
  if (selected.length === 0) return tr;

  const changes: ChangeSpec[] = [];
  const replacedEnds: number[] = [];
  let kept = false;
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    const replaced = selected.some((range) => range.from === fromA && range.to === toA);
    const from = replaced ? selectedTextFrom(startState, fromA, toA, inserted.length > 0) : fromA;
    if (replaced) replacedEnds.push(toA);
    kept ||= from !== fromA;
    changes.push({ from, to: toA, insert: inserted });
  });
  if (!kept) return tr;

  const changeSet = startState.changes(changes);
  const carets = replacedEnds.map((end) => EditorSelection.cursor(changeSet.mapPos(end, 1)));
  return {
    changes: changeSet,
    selection: EditorSelection.create(carets),
    effects: tr.effects,
    userEvent: tr.annotation(Transaction.userEvent),
    scrollIntoView: tr.scrollIntoView,
  };
});
