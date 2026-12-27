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
import { blockPrefixEnd, lineStructure, nestedMarkersEnd } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { textStart, textStartFrom } from "../core/textStart";
import { treeAt } from "../core/treeAt";
import { inOpenNumber } from "../list/numberEditing";
import { stylesEndedAfter } from "../inline/break";
import { replaceStyled } from "../inline/edit";
import { deletedRange, isWithinCode, selectedTextFrom, withoutLastBreak, withoutText } from "./selectedText";
import { lineBreakSite } from "./lineBreak";
import { withContentsKept } from "../structure/contentsKept";
import { withItemsKept } from "../structure/listNumbersAfter";
import { hashesOff } from "../structure/joinedHeading";
import { MARKER_START, pastMarker } from "../structure/markers";
import { pasteLines } from "../structure/pasteLines";
import { pasteOverBlocks } from "../structure/pasteOverBlocks";
import { asCode, replaceAcross } from "../structure/replaceAcross";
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

/** Behind the indent that puts the text of a line in its item, or makes it
 *  code, for `pos` in front of that text; null for any other. In front of the
 *  indent, text would take the line out. */
function indentEnd(state: EditorState, pos: number): number | null {
  const line = state.doc.lineAt(pos);
  if (!markersHidden(state) || !/^(?:[\s>*+-]|\d{1,9}[.)])/.test(state.sliceDoc(pos, line.to))) return null;
  const from = Math.max(textStart(state, line), blockPrefixEnd(state, line));
  if (!/^[ \t]+\S/.test(state.sliceDoc(Math.max(pos, from), line.to))) return null;
  const node = treeAt(state, line.to).resolveInner(line.to, -1);
  const isIndentedCode = node.name === "CodeBlock" || node.parent?.name === "CodeBlock";
  const isFenced = lineStructure(state, line).inCode && !isIndentedCode;
  const indent = isIndentedCode ? /^(?: {4}| {0,3}\t)/ : /^[ \t]*/;
  const own = isFenced ? "" : (indent.exec(state.sliceDoc(from, line.to))?.[0] ?? "");
  return pos < from + own.length ? from + own.length : null;
}

/** Whether `inserted` cannot be a part of the address in `<…>` at `pos`. */
const endsAddress = (state: EditorState, pos: number, inserted: Text): boolean =>
  markersHidden(state) && /[\s<>]/.test(inserted.toString()) && spansTouching(state, pos).some((span) => span.name === "Autolink" && span.textFrom < pos && pos < span.textTo);

/** Where text that cannot be a part of an address goes when it is put in at
 *  the start or the end of one: outside its brackets. */
function besideAddress(state: EditorState, pos: number, inserted: Text): number {
  if (!markersHidden(state) || !/[\s<>]/.test(inserted.toString())) return pos;
  const span = spansTouching(state, pos).find(({ name, textFrom, textTo }) => name === "Autolink" && (pos === textFrom || pos === textTo));
  return !span ? pos : pos === span.textTo ? span.to : span.from;
}

/** Lines of which the last goes on in what is behind them. */
const isPartOfLines = (inserted: Text): boolean => inserted.lines > 1 && inserted.line(inserted.lines).length > 0;

/** `pos`, or where the code starts on a line of code when `pos` is in front of it. */
const codeFrom = (state: EditorState, pos: number): number => (lineStructure(state, state.doc.lineAt(pos)).inCode ? (indentEnd(state, pos) ?? pos) : pos);

/** Whether a paste of lines or of styled text lands in a style. */
function meetsStyle(state: EditorState, pos: number, inserted: Text): boolean {
  if (!markersHidden(state) || lineStructure(state, state.doc.lineAt(pos)).inCode) return false;
  const spans = spansTouching(state, pos);
  if (inserted.lines > 1) return spans.length > 0;
  return endsAddress(state, pos, inserted) || (spans.some((span) => span.from < pos && pos < span.to) && /[*_~`[\]]/.test(inserted.toString()));
}

/** The edit that puts `inserted` over the selection `from`–`to`. A bare caret
 *  at a line's text, or in front of its marker as when a note opens, types
 *  into the text. Whole lines pasted there go above a line with text: put
 *  behind its marker, the first would take it and the text would lose it. */
function editOff(state: EditorState, from: number, to: number, inserted: Text, isPaste: boolean): Edit {
  if (from === to) from = to = besideAddress(state, from, inserted);
  if (isPaste && from === to && inserted.lines > 1) from = to = lineBreakSite(state, from);
  if (isPaste && from === to && meetsStyle(state, from, inserted)) {
    const { caret, ...edit } = replaceStyled(state, from, to, inserted.toString());
    return { ...edit, caret: { inInsert: caret } };
  }
  if (inserted.length === 0) ({ from, to } = deletedRange(state, from, to));
  if (from !== to || (inserted.lines === 1 && (inOwnName(state, from) || endsAddress(state, from, inserted)))) {
    // The indent of the line below is not in front of its text any more.
    const isJoined = !isPaste && inserted.length > 0 && state.doc.lineAt(to).from === to && !lineStructure(state, state.doc.lineAt(to)).inCode;
    const end = isJoined ? to + /^[ \t]*/.exec(state.doc.lineAt(to).text)![0].length : to;
    const { caret, ...edit } = replaceStyled(state, selectedTextFrom(state, from, to, inserted.length > 0), end, inserted.toString());
    return { ...edit, caret: { inInsert: caret } };
  }
  if (from === to && joinsBlockAbove(state, from, inserted.toString())) {
    const { from: lineFrom, to: end } = state.doc.lineAt(from);
    const insert = state.lineBreak + state.sliceDoc(lineFrom, end) + inserted.toString();
    return { from: end, to: end, insert, caret: { inInsert: insert.length } };
  }
  const start = inOpenNumber(state, from) ? null : (indentEnd(state, from) ?? textStartFrom(state, from));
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
  const isLines = tr.isUserEvent(AS_MARKDOWN) && edit.inserted.lines > 1 && !lineStructure(startState, startState.doc.lineAt(from)).inCode;
  const text = isLines ? "" : edit.inserted.toString();
  // Right behind a marker, a pasted item gives its text.
  const isBehindMarker = tr.isUserEvent("input.paste") && edit.inserted.lines === 1 && MARKER_START.test(text) && isAtItemText(startState, from);
  const edited = replaceAcross(startState, from, main.to, isBehindMarker ? pastMarker(text) : text);
  if (edited === null) return null;
  // Whole lines selected leave the line below on one of its own.
  const isWholeLines = startState.doc.lineAt(main.to).from === main.to && edit.inserted.line(edit.inserted.lines).length > 0;
  if (isLines && edited !== "refused") return landed(tr, edited.changes, edited.caret, edit.inserted, isWholeLines ? "\n" : "");
  if (edited === "refused") return [];
  return { changes: edited.changes, selection: EditorSelection.cursor(edited.caret), effects: tr.effects, userEvent: tr.annotation(Transaction.userEvent), scrollIntoView: tr.scrollIntoView };
}

/** Whether `pos` is where the text of an item's first line starts. */
function isAtItemText(state: EditorState, pos: number): boolean {
  const line = state.doc.lineAt(pos);
  return lineStructure(state, line).list !== null && nestedMarkersEnd(state, line) === pos;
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

/** Lines pasted at the end of a line, or the start, that a style goes on past:
 *  it ends there, and starts again behind them. Null anywhere else. */
function pastedApart(tr: Transaction, text: Text): TransactionSpec | null {
  const { startState: state } = tr;
  const { main } = state.selection;
  if (text.lines === 1 || !main.empty || !markersHidden(state)) return null;
  const { number, from, to } = state.doc.lineAt(main.head);
  const ended = stylesEndedAfter(state, [...(state.sliceDoc(from, main.head).trim() === "" ? [number - 1] : []), ...(main.head === to ? [number] : [])]);
  return ended.empty ? null : landed(tr, ended, ended.mapPos(main.head, 1), text);
}

/** `text` pasted at `caret` of the note as `ready` leaves it, with `behind`
 *  behind it. The caret goes to its end. */
function landed(tr: Transaction, ready: ChangeSet, caret: number, text: Text, behind = ""): TransactionSpec {
  const userEvent = tr.annotation(Transaction.userEvent);
  const { state } = tr.startState.update({ changes: ready, selection: { anchor: caret }, filter: false });
  const { changes, newSelection } = state.update({ changes: { from: caret, insert: text.append(Text.of(behind.split("\n"))) }, selection: { anchor: caret + text.length }, userEvent });
  const doc = changes.apply(state.doc);
  let end = doc.line(doc.lines - (state.doc.lines - state.doc.lineAt(caret).number + 1));
  // The paste can part itself from the line below with an empty one.
  while (end.number > 1 && isBlank(end.text)) end = doc.line(end.number - 1);
  const selection = behind ? { anchor: end.to } : newSelection;
  return { changes: ready.compose(changes), selection, effects: tr.effects, userEvent, scrollIntoView: tr.scrollIntoView };
}

/** The text pasted over the selection, as lines of the block it lands in
 *  (structure/pasteLines.ts), null where it goes in as it is. */
function pastedLines(tr: Transaction): TransactionSpec | null {
  const { startState: state } = tr;
  const { main } = state.selection;
  const text = pastedText(tr);
  if (text === null) return null;
  const apart = pastedApart(tr, text);
  if (apart) return apart;
  // A selection to the start of a line, as a triple click makes, leaves that
  // line, and the break above it, as they are.
  const wholeLines = !main.empty && state.doc.lineAt(main.to).from === main.to;
  const to = wholeLines ? main.to - 1 : main.to;
  const endsLine = text.lines > 1 && text.line(text.lines).length === 0;
  const lines = wholeLines && endsLine ? text.slice(0, text.length - 1) : text;
  const removed = main.empty ? { changes: state.changes(), caret: main.from } : withoutText(state, main.from, to, true);
  const spaces = main.empty || text.lines === 1 ? 0 : spacesBehindMarker(state.update({ changes: removed.changes }).state, removed.caret);
  const gone = spaces === 0 ? removed.changes : removed.changes.compose(ChangeSet.of({ from: removed.caret, to: removed.caret + spaces }, removed.changes.newLength));
  // Lines are pasted above what is under the selection as it reads.
  const settled = main.empty || text.lines === 1 ? null : withContentsKept(state, gone);
  const taken = settled?.mapPos(main.from, -1) === gone.mapPos(main.from, -1) ? settled : gone;
  const pos = removed.caret;
  const left = state.update({ changes: taken }).state;
  // A space in front of the paste would be the marker's.
  const kept = endsLine ? "" : " ".repeat(spaces);
  const inserted = lines.append(Text.of([kept]));
  const at = inserted.lines > 1 ? lineBreakSite(left, pos) : pos;
  if (joinsBlockAbove(left, at, inserted.line(1).text)) return null;
  const pasted = pasteLines(left, at, inserted, tr.isUserEvent(AS_MARKDOWN));
  if (!pasted) return main.empty || !isBlank(state.sliceDoc(main.from, main.to)) ? null : pastedAtStart(tr, text);
  const spec = { effects: tr.effects, userEvent: tr.annotation(Transaction.userEvent), scrollIntoView: tr.scrollIntoView };
  if ("changes" in pasted) return { ...spec, changes: taken.compose(pasted.changes), selection: EditorSelection.cursor(pasted.caret - kept.length) };
  const from = main.empty ? (textStartFrom(state, at) ?? at) : selectedTextFrom(state, main.from, to, true);
  const joined = replaceStyled(state, from, main.empty ? from : to, pasted.text);
  return { ...spec, changes: { from: joined.from, to: joined.to, insert: joined.insert }, selection: EditorSelection.cursor(joined.from + joined.caret) };
}

/** The paste of lines over empty ones that keep what is under them apart: they
 *  stay, and the lines go in front of them. */
function pastedAtStart(tr: Transaction, text: Text): TransactionSpec | null {
  const { from } = tr.startState.selection.main;
  const { state } = tr.startState.update({ selection: { anchor: from } });
  if (lineStructure(state, state.doc.lineAt(from)).inCode) return landed(tr, tr.startState.changes(), from, text);
  return pastedLines(state.update({ ...state.replaceSelection(text), userEvent: tr.annotation(Transaction.userEvent), filter: false }));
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

/** Whether the selection takes text away up to a line of code, which has a
 *  rule of its own (`structure/replaceAcross.ts`). */
function reachesCode(state: EditorState): boolean {
  const { from, to } = state.selection.main;
  const isEmptyLines = state.doc.lineAt(from).from === from && state.sliceDoc(from, to).trim() === "";
  const isAtFence = from < to && state.doc.lineAt(to).from === to && !isWithinCode(state, to - 1, to) && !isInItemFrom(state, to, from);
  return !isEmptyLines && !isAtFence && lineStructure(state, state.doc.lineAt(to)).inCode;
}

/** Whether an item whose marker stands at `from` or behind it holds the line
 *  that starts at `pos`. */
function isInItemFrom(state: EditorState, pos: number, from: number): boolean {
  const { to } = state.doc.lineAt(pos);
  for (let node = treeAt(state, to).resolveInner(to, -1); node.parent; node = node.parent) if (node.name === "ListItem" && node.to > pos && node.from >= state.doc.lineAt(from).from) return true;
  return false;
}

/** The text a selection of whole lines gives up its place for, without the
 *  break the selection ends in: that one stays, or the line below would go
 *  on behind the text. Null for any other edit. */
function overWholeLines(tr: Transaction): TransactionSpec | null {
  const { startState: state } = tr;
  const { main, ranges } = state.selection;
  if (ranges.length > 1 || main.empty || !markersHidden(state) || !replacesSelection(tr) || tr.isUserEvent("input.paste.verbatim")) return null;
  const kept = withoutLastBreak(state, !tr.isUserEvent("input.paste"));
  const edits: { from: number; to: number; inserted: Text }[] = [];
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => void edits.push({ from, to, inserted }));
  const [edit] = edits;
  if (!kept || edits.length !== 1 || edit.from !== main.from || edit.to !== main.to) return null;
  // Whole lines bring a break of their own.
  if (edit.inserted.line(edit.inserted.lines).length === 0) return null;
  const { state: before } = state.update({ selection: kept });
  const { changes, newSelection } = before.update({ ...before.replaceSelection(edit.inserted), userEvent: tr.annotation(Transaction.userEvent) });
  return { changes, selection: newSelection, effects: tr.effects, userEvent: tr.annotation(Transaction.userEvent), scrollIntoView: tr.scrollIntoView };
}

/** Where the text `tr` puts in ends in the note `made` leaves, for an edit
 *  that puts a line break behind its caret; null for any other, and where
 *  `made` has the caret behind text. */
function behindPutText(tr: Transaction, made: Transaction): number | null {
  const { head } = tr.newSelection.main;
  let isBreakBehind = false;
  tr.changes.iterChanges((_fromA, _toA, fromB, toB) => void (isBreakBehind ||= fromB < head && head < toB && isBlank(tr.newDoc.sliceString(head, toB))));
  if (!isBreakBehind || made === tr) return null;
  const { newDoc: doc, newSelection } = made;
  const caret = newSelection.main.head;
  let line = doc.lineAt(caret);
  if (!isBlank(doc.sliceString(line.from, caret))) return null;
  while (line.number > 1 && (line.to >= caret || isBlank(line.text))) line = doc.line(line.number - 1);
  return line.to;
}

const isBlank = (text: string): boolean => /^[\s>]*$/.test(text);

/** The edit as the rules leave it, with a numbered item it brings under a line
 *  of text an item still. */
export const linePrefixGuard = EditorState.transactionFilter.of((tr: Transaction) => {
  const edit = guarded(tr);
  const { startState: state } = tr;
  const takesText = replacesSelection(tr) || (tr.docChanged && ["delete", "move.drop"].some((event) => tr.isUserEvent(event)));
  if (!takesText || state.selection.ranges.length > 1 || !markersHidden(state) || Array.isArray(edit)) return edit;
  const made = edit === tr ? tr : state.update({ ...(edit as TransactionSpec), filter: false });
  const caret = behindPutText(tr, made);
  const placed = caret === null ? made : state.update({ changes: made.changes, selection: { anchor: caret }, filter: false });
  const kept = withKept(placed);
  if (!kept && placed === made) return edit;
  // Put behind the edit, not in its place, the lines leave it its annotations.
  if (kept && placed === tr) return [tr, { changes: kept.then, selection: kept.selection, sequential: true }];
  return { changes: kept?.changes ?? placed.changes, selection: kept?.selection ?? placed.newSelection, effects: tr.effects, userEvent: tr.annotation(Transaction.userEvent), scrollIntoView: tr.scrollIntoView };
});

/** What is put right behind an edit: the items under it, and the hashes of a
 *  heading it joins to other text. */
function withKept(tr: Transaction): { changes: ChangeSet; then: ChangeSet; selection: EditorSelection } | null {
  const kept = withItemsKept(tr);
  const { startState, newSelection } = tr;
  const hashes = hashesOff(kept ? startState.update({ changes: kept.changes, filter: false }) : tr);
  if (!hashes) return kept;
  const [changes, selection] = kept ? [kept.changes, kept.selection] : [tr.changes, newSelection];
  return { changes: changes.compose(hashes), then: kept ? kept.then.compose(hashes) : hashes, selection: selection.map(hashes) };
}

function guarded(tr: Transaction): TransactionSpec | readonly TransactionSpec[] {
  const { startState } = tr;
  const drop = dropped(tr);
  if (drop) return drop;
  const overBlocks = pastedOverBlocks(tr);
  if (overBlocks) return overBlocks;
  const [first, second] = tr.isUserEvent("input.paste") && !reachesCode(startState) ? [overWholeLines, replacedAcross] : [replacedAcross, overWholeLines];
  const over = first(tr) ?? second(tr);
  if (over) return over;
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
    const [from, to] = fromA === toA && isPartOfLines(inserted) ? [codeFrom(startState, fromA), codeFrom(startState, toA)] : [fromA, toA];
    const edit = editOff(startState, from, to, asCode(startState, from, to, inserted), tr.isUserEvent("input.paste") && !tr.isUserEvent("input.paste.verbatim"));
    edits.push(edit);
    changes.push({ from: edit.from, to: edit.to, insert: edit.insert });
    moved ||= edit.from !== fromA || edit.to !== toA || edit.insert.toString() !== inserted.toString() || ("follows" in edit.caret && edit.caret.follows !== toA);
  });
  if (!moved) return tr;

  const changeSet = startState.changes(changes);
  const carets = edits.map(({ from, caret }) => EditorSelection.cursor(("follows" in caret ? changeSet.mapPos(caret.follows, 1) : changeSet.mapPos(from, -1) + caret.inInsert)));
  return {
    changes: changeSet,
    selection: EditorSelection.create(carets),
    effects: tr.effects,
    userEvent: tr.annotation(Transaction.userEvent),
    scrollIntoView: tr.scrollIntoView,
  };
}
