/**
 * A line's own marker — `# `, `- `, `- [ ] `, `> ` — is hidden, yet a
 * selection can start in front of it: Shift-⌘-← and a triple click put the
 * selection's start at the line's start. Typing, pasting, cutting or deleting
 * over such a selection replaces only the text the reader saw selected, and
 * the line keeps its marker, as a word processor keeps a paragraph's style.
 * Bold, a link or code cut through by the selection keeps its markers too
 * (inline/edit.ts).
 */

import { EditorSelection, EditorState, Transaction, type ChangeSpec, type Text, type TransactionSpec } from "@codemirror/state";

import { splitsFence } from "../code/fenceSplit";
import { inText, isOwnName, spansTouching } from "../core/inlineSpan";
import { blockPrefixEnd } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { textStartFrom } from "../core/textStart";
import { inOpenNumber } from "../list/numberEditing";
import { replaceStyled } from "../inline/edit";
import { dropStyled, excerpt, styledExcerpt } from "../inline/excerpt";
import { replaceAcross } from "../structure/replaceAcross";
import { joinsBlockAbove } from "../structure/underBlock";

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

/** An edit that leaves the markers: what it replaces, with what, and where the
 *  caret goes: an offset into `insert`, or a place in the text before the
 *  edit that it follows. */
interface Edit {
  from: number;
  to: number;
  insert: string | Text;
  caret: { inInsert: number } | { follows: number };
}

/** The edit that puts `inserted` over the selection `from`–`to`. A bare caret
 *  at a line's text, or in front of its marker as when a note opens, types
 *  into the text. Whole lines pasted there go above a line with text: put
 *  behind its marker, the first would take it and the text would lose it. */
function editOff(state: EditorState, from: number, to: number, inserted: Text): Edit {
  if (from !== to || (inserted.lines === 1 && inOwnName(state, from))) {
    const { caret, ...edit } = replaceStyled(state, selectedTextFrom(state, from, to, inserted.length > 0), to, inserted.toString());
    return { ...edit, caret: { inInsert: caret } };
  }
  if (from === to && joinsBlockAbove(state, from, inserted.toString())) {
    const { from: lineFrom, to: end } = state.doc.lineAt(from);
    const insert = state.lineBreak + state.sliceDoc(lineFrom, end) + inserted.toString();
    return { from: end, to: end, insert, caret: { inInsert: insert.length } };
  }
  const start = inOpenNumber(state, from) ? null : textStartFrom(state, from);
  if (start === null) return { from, to, insert: inserted, caret: { follows: to } };
  const line = state.doc.lineAt(from);
  const hasText = state.sliceDoc(start, line.to).trim() !== "";
  if (inserted.lines === 1 || !hasText) return { from: start, to: start, insert: inserted, caret: { follows: start } };
  const wholeLines = inserted.line(inserted.lines).length === 0;
  if (!wholeLines) return { from, to, insert: inserted, caret: { follows: to } };
  return { from: line.from, to: line.from, insert: inserted, caret: { follows: start } };
}

/** The edits CodeMirror makes from a selection the user replaces. An IME
 *  composition is left alone: its text is already in the page, and moving it
 *  would split the composition from the text it composes. */
const REPLACING = ["input.type", "input.paste", "input.drop", "delete.cut"];

function replacesSelection(tr: Transaction): boolean {
  return tr.docChanged && !tr.isUserEvent("input.type.compose") && REPLACING.some((event) => tr.isUserEvent(event));
}

/** A selection dragged elsewhere leaves and arrives with its markers whole. */
function movedSelection(tr: Transaction): Transaction | TransactionSpec {
  const { startState: state } = tr;
  const { main, ranges } = state.selection;
  const drops: number[] = [];
  let elsewhere = 0;
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    if (from === to && inserted.length > 0) drops.push(from);
    else if (from !== main.from || to !== main.to || inserted.length > 0) elsewhere += 1;
  });
  if (ranges.length > 1 || drops.length !== 1 || elsewhere > 0) return tr;
  const [at] = drops;
  const { caret: _, ...removed } = replaceStyled(state, main.from, main.to);
  const leaving = state.changes(removed);
  const left = state.update({ changes: leaving }).state;
  const place = leaving.mapPos(at, at < main.from ? -1 : 1);
  const piece = styledExcerpt(state, main.from, main.to);
  const text = excerpt(state, main.from, main.to);
  const { change, start } = (piece && markersHidden(state) && dropStyled(left, place, piece)) || { change: { from: place, to: place, insert: text, caret: text.length }, start: place };
  const arriving = left.changes({ from: change.from, to: change.to, insert: change.insert });
  return { changes: leaving.compose(arriving), selection: EditorSelection.range(start, change.from + change.caret), userEvent: "move.drop", scrollIntoView: tr.scrollIntoView };
}

/** A letter typed here must leave the name of the link's address as it was. */
const inOwnName = (state: EditorState, pos: number): boolean =>
  markersHidden(state) && spansTouching(state, pos).some((span) => inText(span, pos) && isOwnName(state, span));

/** The edits that put something in place of the selection. The buttons that
 *  write code blocks see to their fences. */
const takesSelection = (tr: Transaction): boolean =>
  !tr.startState.selection.main.empty && !tr.isUserEvent("input.format") && ["input", "delete.cut", "move.drop"].some((event) => tr.isUserEvent(event));

/** Whether the edit takes one fence of a code block and leaves the other,
 *  which would make code of what follows. */
function leavesLoneFence(state: EditorState, tr: Transaction): boolean {
  if (!tr.docChanged || !markersHidden(state) || !takesSelection(tr)) return false;
  const taken: { from: number; to: number }[] = [];
  tr.changes.iterChanges((from, to) => void (from < to && taken.push({ from, to })));
  return splitsFence(state, taken);
}

/** What is typed, pasted or cut over a selection with an end in a code
 *  block, null for any other edit. */
function replacedAcross(tr: Transaction): TransactionSpec | readonly [] | null {
  const { startState } = tr;
  const { main, ranges } = startState.selection;
  if (ranges.length > 1 || !tr.docChanged || !takesSelection(tr) || !replacesSelection(tr)) return null;
  const edits: { from: number; to: number; inserted: Text }[] = [];
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => void edits.push({ from, to, inserted }));
  const [edit] = edits;
  if (edits.length !== 1 || edit.from !== main.from || edit.to !== main.to) return null;
  const from = selectedTextFrom(startState, main.from, main.to, edit.inserted.length > 0);
  const edited = replaceAcross(startState, from, main.to, edit.inserted.toString());
  if (edited === null) return null;
  if (edited === "refused") return [];
  return { changes: edited.changes, selection: EditorSelection.cursor(edited.caret), effects: tr.effects, userEvent: tr.annotation(Transaction.userEvent), scrollIntoView: tr.scrollIntoView };
}

export const linePrefixGuard = EditorState.transactionFilter.of((tr: Transaction) => {
  const { startState } = tr;
  const across = replacedAcross(tr);
  if (across) return across;
  if (leavesLoneFence(startState, tr)) return [];
  if (tr.isUserEvent("move.drop")) return movedSelection(tr);
  if (!replacesSelection(tr)) return tr;
  const selected = startState.selection.ranges;

  const changes: ChangeSpec[] = [];
  const edits: Edit[] = [];
  let moved = false;
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    const replaced = selected.some((range) => range.from === fromA && range.to === toA);
    if (!replaced) return void changes.push({ from: fromA, to: toA, insert: inserted });
    const edit = editOff(startState, fromA, toA, inserted);
    edits.push(edit);
    changes.push({ from: edit.from, to: edit.to, insert: edit.insert });
    moved ||= edit.from !== fromA || edit.to !== toA || edit.insert.toString() !== inserted.toString() || ("follows" in edit.caret && edit.caret.follows !== toA);
  });
  if (!moved) return tr;

  const changeSet = startState.changes(changes);
  const carets = edits.map(({ from, caret }) => EditorSelection.cursor("follows" in caret ? changeSet.mapPos(caret.follows, 1) : changeSet.mapPos(from, -1) + caret.inInsert));
  return {
    changes: changeSet,
    selection: EditorSelection.create(carets),
    effects: tr.effects,
    userEvent: tr.annotation(Transaction.userEvent),
    scrollIntoView: tr.scrollIntoView,
  };
});
