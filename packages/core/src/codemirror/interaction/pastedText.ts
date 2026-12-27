/** Text pasted over the selection: which of its markers are markers there, and
 *  where its lines go. */

import { ChangeSet, EditorSelection, type EditorState, Text, Transaction, type TransactionSpec } from "@codemirror/state";

import { AS_MARKDOWN, IN_PLACE } from "../clipboard/copiedFrom";
import { lineStructure, nestedMarkersEnd } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { textStartFrom } from "../core/textStart";
import { stylesEndedAfter } from "../inline/break";
import { replaceStyled } from "../inline/edit";
import { withContentsKept } from "../structure/contentsKept";
import { hashesUnder } from "../structure/joinedHeading";
import { pasteLines } from "../structure/pasteLines";
import { pasteOverBlocks } from "../structure/pasteOverBlocks";
import { joinsBlockAbove } from "../structure/underBlock";
import { lineBreakSite } from "./lineBreak";
import { selectedTextFrom, withoutText } from "./selectedText";

const isBlank = (text: string): boolean => /^[\s>]*$/.test(text);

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
export function landed(tr: Transaction, ready: ChangeSet, caret: number, text: Text, behind = ""): TransactionSpec {
  const userEvent = tr.annotation(Transaction.userEvent);
  const { state } = tr.startState.update({ changes: ready, selection: { anchor: caret }, filter: false });
  const { changes, newSelection } = state.update({ changes: { from: caret, insert: text.append(Text.of(behind.split("\n"))) }, selection: { anchor: caret + text.length }, userEvent });
  const selection = behind ? { anchor: endAbove(changes.apply(state.doc), state.doc.lines - state.doc.lineAt(caret).number + 1) } : newSelection;
  return { changes: ready.compose(changes), selection, effects: tr.effects, userEvent, scrollIntoView: tr.scrollIntoView };
}

/** Where the last text above the last `below` lines of `doc` ends: a paste can
 *  part itself from the line under it with an empty one. */
function endAbove(doc: Text, below: number): number {
  let end = doc.line(doc.lines - below);
  while (end.number > 1 && isBlank(end.text)) end = doc.line(end.number - 1);
  return end.to;
}

/** The text pasted over the selection, as lines of the block it lands in
 *  (structure/pasteLines.ts), null where it goes in as it is. */
export function pastedLines(tr: Transaction): TransactionSpec | null {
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
  const cut = spaces === 0 ? removed.changes : removed.changes.compose(ChangeSet.of({ from: removed.caret, to: removed.caret + spaces }, removed.changes.newLength));
  const gone = main.empty || text.lines === 1 ? cut : cut.compose(hashesUnder(state, main.from, to).map(cut));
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
export function pastedOverBlocks(tr: Transaction): TransactionSpec | null {
  const { startState: state } = tr;
  const { main } = state.selection;
  const text = main.empty || !markersHidden(state) ? null : pastedText(tr);
  const pasted = text && pasteOverBlocks(state, main.from, main.to, text);
  if (!pasted) return null;
  return { changes: pasted.changes, selection: EditorSelection.cursor(pasted.caret), effects: tr.effects, userEvent: tr.annotation(Transaction.userEvent), scrollIntoView: tr.scrollIntoView };
}
