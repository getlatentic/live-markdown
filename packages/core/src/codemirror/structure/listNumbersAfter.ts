/**
 * An edit made outside the structure core, such as a deletion or a line
 * put in, with the lists it touches numbered as the core numbers its own
 * edits, items it leaves as text among them. Text it makes an item stays
 * one: no backslash goes into what the user wrote. The guard judges only
 * what numbering adds, against the document the edit leaves.
 */

import { ChangeSet, type EditorSelection, type EditorState, type Transaction } from "@codemirror/state";

import { treeAt } from "../core/treeAt";
import { keepsCode } from "./keepsReading";
import { EMPTY_ITEM, MARKER_START, startsUnderText } from "./markers";
import { settle } from "./settle";
import type { Lines } from "./window";
import { inGrowingWindow } from "./window";

/** `edit` with the lists it touches numbered, or as it is where it stays
 *  inside one line, touches no list, or numbering would change another
 *  line's reading. */
export function withListNumbers(state: EditorState, edit: ChangeSet): ChangeSet {
  const own = linesOf(state, edit);
  if (own === null) return edit;
  const after = state.update({ changes: edit }).state;
  const joined = state.doc.lines - after.doc.lines;
  if (staysInLine(after, edit, own, joined) || !inList(state, own)) return edit;
  const baseline = { state: after, undo: edit.invert(state.doc), joined };
  const settled = inGrowingWindow(state, own, (window) => settle(state, edit, own, window, { baseline, escapes: false }));
  return settled?.changes ?? edit;
}

/** `withListNumbers`, or null where `edit` would change the code of a line
 *  it does not take: a selection over the marker of an item holding code
 *  leaves that code under the document's own container, where it may read
 *  otherwise, and the lines after it with it. The edit does nothing. */
export function withListNumbersKeepingCode(state: EditorState, edit: ChangeSet): ChangeSet | null {
  const own = linesOf(state, edit);
  if (own !== null && inList(state, own) && !keepsCodeInWindow(state, edit, own)) return null;
  return withListNumbers(state, edit);
}

function keepsCodeInWindow(state: EditorState, edit: ChangeSet, own: Lines): boolean {
  const kept = inGrowingWindow(state, own, (window) => {
    const result = keepsCode(state, edit, own, window);
    return result === false ? null : result === true ? { kept: true } : result;
  });
  return kept !== null;
}

/** A key's own `edit` of the lines it takes, settled with items it leaves
 *  as text restored where they stand. Null where it changes how
 *  another line reads, as an item after it turned to code: the key does
 *  nothing. */
export const settledKeyEdit = (state: EditorState, edit: ChangeSet): ChangeSet | null => settledEdit(state, edit)?.changes ?? null;

/** {@link settledKeyEdit}, with what settling added in `then`. */
function settledEdit(state: EditorState, edit: ChangeSet): { changes: ChangeSet; then: ChangeSet } | null {
  const own = linesOf(state, edit);
  if (own === null) return { changes: edit, then: ChangeSet.empty(edit.newLength) };
  return inGrowingWindow(state, own, (window) => settle(state, edit, own, window, { restores: "numbers" }));
}

function addsLines(edit: ChangeSet): boolean {
  let adds = false;
  edit.iterChanges((_fromA, _toA, _fromB, _toB, inserted) => void (adds ||= inserted.lines > 1));
  return adds;
}

/** Whether the item on line `number` of the document before `tr` is text after it. */
export function isLeftAsText(tr: Transaction, number: number): boolean {
  const { startState: state, changes: edit } = tr;
  if (number > state.doc.lines) return false;
  const line = state.doc.line(number);
  const mark = line.from + /^[\s>]*/.exec(line.text)![0].length;
  const isMark = (at: EditorState, pos: number) => treeAt(at, pos).resolveInner(pos, 1).name === "ListMark";
  if (!MARKER_START.test(state.sliceDoc(mark, line.to)) || !isMark(state, mark) || edit.touchesRange(mark) === "cover") return false;
  const moved = edit.mapPos(mark, 1);
  if (startsUnderText(tr.newDoc.sliceString(moved, tr.newDoc.lineAt(moved).to))) return false;
  return !isMark(tr.state, moved);
}

/** `tr` with the items it leaves under a line of text items still: only one
 *  that has text, and no number but 1, can start there. Null where it leaves
 *  none so. */
export function withItemsKept(tr: Transaction): { changes: ChangeSet; selection: EditorSelection } | null {
  const { startState: state, changes: edit } = tr;
  const own = linesOf(state, edit);
  if (own === null) return null;
  // The item is one the edit empties, what is left of its last line, or the
  // line below.
  const items = [...(isEmptied(tr, own.first) ? [own.first] : []), ...(staysOnLine(state, edit, own) ? [] : [own.last, own.last + 1])];
  if (!items.some((number) => isLeftAsText(tr, number))) return null;
  const settled = settledEdit(state, edit);
  return settled && { changes: settled.changes, selection: tr.newSelection.map(settled.then, -1) };
}

/** The edit adds no line under text and puts none on an empty line. */
const staysOnLine = (state: EditorState, edit: ChangeSet, { first, last }: Lines): boolean => first === last && !addsLines(edit) && state.doc.line(first).text.trim() !== "";

/** Whether `tr` leaves of line `number` the marker of an item alone. */
function isEmptied({ startState, changes, newDoc }: Transaction, number: number): boolean {
  const { text } = newDoc.lineAt(changes.mapPos(startState.doc.line(number).from, -1));
  return EMPTY_ITEM.test(text.replace(/^[\s>]*/, ""));
}

/** The edit changes one line, which keeps text: no block starts or ends. */
function staysInLine(after: EditorState, edit: ChangeSet, own: Lines, joined: number): boolean {
  if (own.first !== own.last || joined !== 0) return false;
  let at = 0;
  edit.iterChangedRanges((_fromA, _toA, fromB) => void (at = fromB));
  return after.doc.lineAt(at).text.trim() !== "";
}

/** The lines from the first change's start to the last change's end. */
function linesOf(state: EditorState, changes: ChangeSet): Lines | null {
  let from = -1;
  let to = -1;
  changes.iterChangedRanges((fromA, toA) => {
    if (from < 0) from = fromA;
    to = toA;
  });
  return from < 0 ? null : { first: state.doc.lineAt(from).number, last: state.doc.lineAt(to).number };
}

/** The nearest line past `from` going `by`, with text, or `from`. */
function textLine(state: EditorState, from: number, by: 1 | -1): number {
  for (let number = from + by; number >= 1 && number <= state.doc.lines; number += by) {
    if (state.doc.line(number).text.trim() !== "") return number;
  }
  return from;
}

/** Whether the edit's first or last line is in a list, or the nearest
 *  lines with text around it, which the edit can join or leave under text. */
function inList(state: EditorState, own: Lines): boolean {
  return [textLine(state, own.first, -1), own.first, own.last, textLine(state, own.last, 1)].some((number) => {
    const line = state.doc.line(number);
    for (let node = treeAt(state, line.to).resolveInner(line.to, -1); ; node = node.parent!) {
      if (node.name === "ListItem" || node.name === "OrderedList" || node.name === "BulletList") return true;
      if (!node.parent) return false;
    }
  });
}
