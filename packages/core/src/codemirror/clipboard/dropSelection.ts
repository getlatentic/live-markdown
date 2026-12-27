/**
 * A drop, as the cut and the paste it stands for: what is dragged leaves as a
 * cut leaves, and lands as a paste lands. A whole line dropped at the end of
 * another goes under it.
 */

import { type ChangeSet, EditorSelection, type EditorState, Transaction, type TransactionSpec } from "@codemirror/state";

import { ruleEdgeAt } from "../core/drawnWholeLine";
import { markersHidden } from "../core/markersHidden";
import { dropStyled, excerpt, styledExcerpt } from "../inline/excerpt";
import { withContentsKept } from "../structure/contentsKept";
import { withItemsKept } from "../structure/listNumbersAfter";
import { inContainer } from "../structure/pasteLines";
import { splitsFence } from "../code/fenceSplit";
import { endsInMarkers, selectedTextFrom, withoutText } from "../interaction/selectedText";
import { replaceAcross } from "../structure/replaceAcross";
import { drawnBlockEdgeAt } from "../interaction/visiblePosition";
import { copiedFrom, countedFromOne, inCode, LINE, LINE_OF_CODE, TEXT } from "./copiedFrom";
import { pasteBesideBlock, pasteCopied, pasteText } from "./pasteCopied";

/** Text to paste, and the edit that puts the caret where it goes. */
interface Landing {
  to: Transaction;
  text: string;
}

/** The edit that lands a text, and where the text is then. */
interface Landed {
  changes: ChangeSet;
  start: number;
  end: number;
}

const caretAt = (state: EditorState, at: number, insert = ""): Transaction =>
  state.update({ changes: { from: at, insert }, selection: { anchor: at + insert.length }, filter: false });

/** Whole lines dropped at the end of a line go under it. */
function underLine(state: EditorState, at: number, text: string): Landing | null {
  const line = state.doc.lineAt(at);
  if (!text.endsWith("\n") || at !== line.to || line.text.trim() === "" || inCode(state, at)) return null;
  // Only an item numbered 1 can start a list under text.
  const lines = inContainer(state, line, ["ListItem"]) ? text : text.replace(/^([\s>]*)\d+(?=[.)]\s)/, (_, marks: string) => `${marks}1`);
  if (line.number < state.doc.lines) return { to: caretAt(state, line.to + 1), text: lines };
  return { to: caretAt(state, at, state.lineBreak), text: lines.slice(0, -1) };
}

/** `text`, copied from `from`, pasted in `state` at `at`. */
function pasteAt(state: EditorState, at: number, text: string, from: string | null): Landed {
  const plain = caretAt(state, at);
  const beside = pasteBesideBlock(plain.state, from?.startsWith(TEXT) ? countedFromOne(text) : text);
  const { to, text: pasted } = (!beside && (from === LINE || from === LINE_OF_CODE) && underLine(state, at, text)) || { to: plain, text };
  const tr = to.state.update(beside ?? pasteCopied(to.state, pasted, from ?? "") ?? pasteText(to.state, pasted));
  const end = tr.newSelection.main.head;
  const start = Math.min(tr.changes.mapPos(to.newSelection.main.head, -1), end);
  const breaks = /^\n*/.exec(tr.state.sliceDoc(start, end))![0].length;
  return { changes: to.changes.compose(tr.changes), start: start + breaks, end };
}

/** The text selected in `state` put into `left` at `at`. */
function landSelection(state: EditorState, left: EditorState, at: number): Landed {
  const { from, to: end } = state.selection.main;
  const to = endsInMarkers(state, from, end) ? state.doc.lineAt(end).from : end;
  const start = copiedFrom(state, from, to);
  const isOneLine = state.doc.lineAt(from).to >= to;
  const piece = start === null && isOneLine && markersHidden(state) ? styledExcerpt(state, from, to) : null;
  const styled = piece && !drawnBlockEdgeAt(left, at) && !ruleEdgeAt(left, at) ? dropStyled(left, at, piece) : null;
  if (!styled) return pasteAt(left, at, excerpt(state, from, to), start);
  const { from: styledFrom, to: styledTo, insert, caret } = styled.change;
  return { changes: left.changes({ from: styledFrom, to: styledTo, insert }), start: styled.start, end: styledFrom + caret };
}

/** The note without its selection, as the Delete key leaves it; null where it
 *  can not go, as one fence of a code block. */
function takeSelection(state: EditorState): ChangeSet | null {
  const { from, to } = state.selection.main;
  if (markersHidden(state) && splitsFence(state, [{ from, to }])) return null;
  const across = replaceAcross(state, selectedTextFrom(state, from, to, false), to, "");
  if (across === "refused") return null;
  const { changes: gone } = across ?? withoutText(state, from, to, false);
  const changes = withItemsKept(state.update({ changes: gone, filter: false }))?.changes ?? gone;
  return withContentsKept(state, changes) ?? changes;
}

/** What a drop puts in and where, null for any other edit. */
function droppedText(tr: Transaction): { at: number; text: string } | null {
  const isDrop = tr.isUserEvent("move.drop") || tr.isUserEvent("input.drop");
  const { main, ranges } = tr.startState.selection;
  if (!isDrop || ranges.length > 1) return null;
  const drops: { at: number; text: string }[] = [];
  let isOther = false;
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    if (inserted.length > 0 && (from === to || (from === main.from && to === main.to))) drops.push({ at: from, text: inserted.toString() });
    else if (from !== main.from || to !== main.to) isOther = true;
  });
  return drops.length === 1 && !isOther ? drops[0] : null;
}

/** The drop `tr` makes; null for any other edit, and none where the text can not leave. */
export function dropped(tr: Transaction): TransactionSpec | readonly [] | null {
  const { startState: state } = tr;
  const drop = droppedText(tr);
  if (!drop) return null;
  const { from, to } = state.selection.main;
  const moves = tr.isUserEvent("move.drop");
  if (moves && from <= drop.at && drop.at <= to) return [];
  const taken = moves ? takeSelection(state) : state.changes();
  if (!taken || (moves && taken.empty)) return [];
  const left = state.update({ changes: taken, filter: false }).state;
  const at = taken.mapPos(drop.at, drop.at < from ? -1 : 1);
  const isOwn = moves || (from < to && state.sliceDoc(from, to) === drop.text);
  const landed = isOwn ? landSelection(state, left, at) : pasteAt(left, at, drop.text, null);
  return {
    changes: taken.compose(landed.changes),
    selection: EditorSelection.range(landed.start, landed.end),
    userEvent: tr.annotation(Transaction.userEvent),
    scrollIntoView: tr.scrollIntoView,
  };
}
