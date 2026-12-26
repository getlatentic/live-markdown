/**
 * A line's own marker — `# `, `- `, `- [ ] `, `> ` — is hidden, yet a
 * selection can start in front of it: Shift-⌘-← and a triple click put the
 * selection's start at the line's start. Typing, pasting, cutting or deleting
 * over such a selection replaces only the text the reader saw selected, and
 * the line keeps its marker, as a word processor keeps a paragraph's style.
 * Bold, a link or code cut through by the selection keeps its markers too
 * (inline/edit.ts).
 */

import { ChangeSet, EditorSelection, EditorState, Text, Transaction, type ChangeSpec, type TransactionSpec } from "@codemirror/state";

import { AS_MARKDOWN, IN_PLACE } from "../clipboard/copiedFrom";
import { dropped } from "../clipboard/dropSelection";
import { splitsFence } from "../code/fenceSplit";
import { inText, isOwnName, spansTouching } from "../core/inlineSpan";
import { nestedMarkersEnd } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { textStartFrom } from "../core/textStart";
import { inOpenNumber } from "../list/numberEditing";
import { replaceStyled } from "../inline/edit";
import { selectedTextFrom, withoutText } from "./selectedText";
import { lineBreakSite } from "./lineBreak";
import { pasteLines } from "../structure/pasteLines";
import { pasteOverBlocks } from "../structure/pasteOverBlocks";
import { replaceAcross } from "../structure/replaceAcross";
import { joinsBlockAbove } from "../structure/underBlock";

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
const REPLACING = ["input.type", "input.paste", "delete.cut"];

function replacesSelection(tr: Transaction): boolean {
  return tr.docChanged && !tr.isUserEvent("input.type.compose") && !tr.isUserEvent(IN_PLACE) && REPLACING.some((event) => tr.isUserEvent(event));
}

/** A letter typed here must leave the name of the link's address as it was. */
const inOwnName = (state: EditorState, pos: number): boolean =>
  markersHidden(state) && spansTouching(state, pos).some((span) => inText(span, pos) && isOwnName(state, span));

/** The edits that put something in place of the selection. The buttons that
 *  write code blocks see to their fences. */
const takesSelection = (tr: Transaction): boolean =>
  !tr.startState.selection.main.empty && !tr.isUserEvent("input.format") && ["input", "delete.cut"].some((event) => tr.isUserEvent(event));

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

/** What `tr` pastes at the one selection there is, null for any other edit and
 *  for a paste as plain text. */
function pastedText(tr: Transaction): Text | null {
  const { main, ranges } = tr.startState.selection;
  if (ranges.length > 1 || !tr.docChanged || !tr.isUserEvent("input.paste") || tr.isUserEvent("input.paste.verbatim") || tr.isUserEvent(IN_PLACE)) return null;
  const edits: { from: number; to: number; inserted: Text }[] = [];
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => void edits.push({ from, to, inserted }));
  const [edit] = edits;
  return edits.length === 1 && edit.from === main.from && edit.to === main.to ? edit.inserted : null;
}

/** The text pasted over the selection, as lines of the block it lands in
 *  (structure/pasteLines.ts), null where it goes in as it is. */
function pastedLines(tr: Transaction): TransactionSpec | null {
  const { startState: state } = tr;
  const { main } = state.selection;
  const text = pastedText(tr);
  if (text === null) return null;
  // A selection to the start of a line, as a triple click makes, leaves that
  // line, and the break above it, as they are.
  const wholeLines = !main.empty && state.doc.lineAt(main.to).from === main.to;
  const to = wholeLines ? main.to - 1 : main.to;
  const endsLine = text.lines > 1 && text.line(text.lines).length === 0;
  const lines = wholeLines && endsLine ? text.slice(0, text.length - 1) : text;
  const removed = main.empty ? { changes: state.changes(), caret: main.from } : withoutText(state, main.from, to, true);
  const spaces = main.empty || text.lines === 1 ? 0 : spacesBehindMarker(state.update({ changes: removed.changes }).state, removed.caret);
  const taken = spaces === 0 ? removed.changes : removed.changes.compose(ChangeSet.of({ from: removed.caret, to: removed.caret + spaces }, removed.changes.newLength));
  const pos = removed.caret;
  const left = state.update({ changes: taken }).state;
  // A space in front of the paste would be the marker's.
  const kept = endsLine ? "" : " ".repeat(spaces);
  const inserted = lines.append(Text.of([kept]));
  const at = inserted.lines > 1 ? lineBreakSite(left, pos) : pos;
  if (joinsBlockAbove(left, at, inserted.line(1).text)) return null;
  const pasted = pasteLines(left, at, inserted, tr.isUserEvent(AS_MARKDOWN));
  if (!pasted) return null;
  const spec = { effects: tr.effects, userEvent: tr.annotation(Transaction.userEvent), scrollIntoView: tr.scrollIntoView };
  if ("changes" in pasted) return { ...spec, changes: taken.compose(pasted.changes), selection: EditorSelection.cursor(pasted.caret - kept.length) };
  const from = main.empty ? (textStartFrom(state, at) ?? at) : selectedTextFrom(state, main.from, to, true);
  const joined = replaceStyled(state, from, main.empty ? from : to, pasted.text);
  return { ...spec, changes: { from: joined.from, to: joined.to, insert: joined.insert }, selection: EditorSelection.cursor(joined.from + joined.caret) };
}

/** How many spaces `pos`, right behind the marker of its line, stands before. */
function spacesBehindMarker(state: EditorState, pos: number): number {
  const line = state.doc.lineAt(pos);
  if (pos === line.from || pos > nestedMarkersEnd(state, line)) return 0;
  return /^ */.exec(state.sliceDoc(pos, line.to))![0].length;
}

/** Blocks pasted over the whole blocks selected, null for any other edit. */
function pastedOverBlocks(tr: Transaction): TransactionSpec | null {
  const { startState: state } = tr;
  const { main } = state.selection;
  const text = main.empty || !markersHidden(state) ? null : pastedText(tr);
  const pasted = text && pasteOverBlocks(state, main.from, main.to, text);
  if (!pasted) return null;
  return { changes: pasted.changes, selection: EditorSelection.cursor(pasted.caret), effects: tr.effects, userEvent: tr.annotation(Transaction.userEvent), scrollIntoView: tr.scrollIntoView };
}

export const linePrefixGuard = EditorState.transactionFilter.of((tr: Transaction) => {
  const { startState } = tr;
  const drop = dropped(tr);
  if (drop) return drop;
  const overBlocks = pastedOverBlocks(tr);
  if (overBlocks) return overBlocks;
  const across = replacedAcross(tr);
  if (across) return across;
  if (leavesLoneFence(startState, tr)) return [];
  const pasted = pastedLines(tr);
  if (pasted) return pasted;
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
