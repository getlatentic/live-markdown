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
import { readSpan } from "./read";
import { settle, type Settled } from "./settle";
import type { Lines } from "./window";
import { inGrowingWindow } from "./window";

/** `edit` with the lists it touches numbered, or as it is where it stays
 *  inside one line, touches no list, or numbering would change another
 *  line's reading. */
export const withListNumbers = (state: EditorState, edit: ChangeSet): ChangeSet => numbered(state, edit)?.changes ?? edit;

/** {@link withListNumbers}, with what numbering adds in `then`; null where it
 *  leaves the edit as it is. `marks` when the edit puts markers on its lines. */
export function numbered(state: EditorState, edit: ChangeSet, marks = false): Settled | null {
  const own = linesOf(state, edit);
  if (own === null) return null;
  const after = state.update({ changes: edit }).state;
  const joined = state.doc.lines - after.doc.lines;
  if ((!marks && staysInLine(after, edit, own, joined)) || !inList(state, own)) return null;
  const baseline = { state: after, undo: edit.invert(state.doc), joined };
  return inGrowingWindow(state, own, (window) => settle(state, edit, own, window, { baseline, escapes: false }));
}

/** `withListNumbers`, or null where `edit` would change the code of a line
 *  it does not take: a selection over the marker of an item holding code
 *  leaves that code under the document's own container, where it may read
 *  otherwise, and the lines after it with it. The edit does nothing. */
export function withListNumbersKeepingCode(state: EditorState, edit: ChangeSet): ChangeSet | null {
  const own = linesOf(state, edit);
  const gapped = own && emptiedUnderText(state, edit, own);
  if (gapped) return gapped.changes;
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
 *  nothing. The lines it takes are `own`, or all it changes. */
export const settledKeyEdit = (state: EditorState, edit: ChangeSet, own?: Lines): ChangeSet | null => settledEdit(state, edit, own)?.changes ?? null;

/** {@link settledKeyEdit}, with what settling added in `then`. */
function settledEdit(state: EditorState, edit: ChangeSet, own = linesOf(state, edit)): Settled | null {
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
export function withItemsKept(tr: Transaction): (Settled & { selection: EditorSelection }) | null {
  const { startState: state, changes: edit } = tr;
  const own = linesOf(state, edit);
  if (own === null) return null;
  const gapped = emptiedUnderText(state, edit, own);
  if (gapped) return { ...gapped, selection: tr.newSelection.map(gapped.then, 1) };
  // The item is one the edit empties, or the one under its text, which goes
  // on by itself; what is left of the edit's last line, or the line below.
  const items = [...(isEmptied(state, edit, own.first) ? [own.first, belowText(state, own.last)] : []), ...(staysOnLine(state, edit, own) ? [] : [own.last, own.last + 1, ...itemsAfter(state, own.last)])];
  if (!items.some((number) => isLeftAsText(tr, number))) return null;
  const settled = settledEdit(state, edit);
  return settled && { ...settled, selection: tr.newSelection.map(settled.then, -1) };
}

/** {@link withItemsKept}, and else the items after a selection of more than one
 *  line that `tr` replaces, numbered without what was selected. */
export function withListKept(tr: Transaction): ReturnType<typeof withItemsKept> {
  const { from, to } = tr.startState.selection.main;
  const kept = withItemsKept(tr);
  if (kept || tr.startState.doc.lineAt(from).to >= to) return kept;
  const settled = numbered(tr.startState, tr.changes);
  return settled && !settled.then.empty ? { ...settled, selection: tr.newSelection.map(settled.then, -1) } : null;
}

/** `edit`, which empties the first item on its lines, right under text, with
 *  an empty line above the item; null for any other. The line goes in with
 *  the edit: without it the items after the first can all read as its text. */
function emptiedUnderText(state: EditorState, edit: ChangeSet, { first }: Lines): Settled | null {
  if (!isEmptied(state, edit, first)) return null;
  const marker = markerUnderText(state, first);
  if (marker === null || edit.touchesRange(state.doc.line(first).from, marker)) return null;
  const from = edit.mapPos(state.doc.line(first).from, -1);
  const { text } = edit.apply(state.doc).lineAt(from);
  const gap = ChangeSet.of({ from, insert: /^[\s>]*/.exec(text)![0].trimEnd() + state.lineBreak }, edit.newLength, state.lineBreak);
  const settled = settledEdit(state, edit.compose(gap));
  // What is in the item is put right after it (`contentsKept.ts`).
  return settled ? { changes: settled.changes, then: gap.compose(settled.then) } : { changes: edit.compose(gap), then: gap };
}

/** Where the marker stands of an item that line `number` starts right under
 *  text outside every list, null for any other line. With no text the item can
 *  not start there; in a list it can. */
function markerUnderText(state: EditorState, number: number): number | null {
  if (number === 1) return null;
  const [above, line] = readSpan(state, number - 1, number).lines;
  const [item] = line.marks;
  if (!item || above.leaf !== "Paragraph") return null;
  const isAround = line.containers.slice(0, line.containers.indexOf(item)).every((container, depth) => container.kind === "quote" && above.containers[depth] === container);
  return isAround && above.containers.length === line.containers.indexOf(item) ? item.markAt : null;
}

/** The edit adds no line under text and puts none on an empty line. */
const staysOnLine = (state: EditorState, edit: ChangeSet, { first, last }: Lines): boolean => first === last && !addsLines(edit) && !/^[\s>]*$/.test(state.doc.line(first).text);

/** The line under the text that goes on from line `number`. */
function belowText(state: EditorState, number: number): number {
  let below = number + 1;
  while (below <= state.doc.lines && !/^[\s>]*(?:$|[-*+]|\d+[.)])/.test(state.doc.line(below).text)) below++;
  return below;
}

/** The lines of the items right after those that hold line `number`. */
function itemsAfter(state: EditorState, number: number): number[] {
  const { from } = state.doc.line(number);
  const after: number[] = [];
  for (let node = treeAt(state, from).resolveInner(from, 1); node.parent; node = node.parent) {
    const next = node.name === "ListItem" ? node.nextSibling : null;
    if (next) after.push(state.doc.lineAt(next.from).number);
  }
  return after;
}

/** Whether `edit` leaves of line `number` the marker of an item alone. */
function isEmptied(state: EditorState, edit: ChangeSet, number: number): boolean {
  const { text } = edit.apply(state.doc).lineAt(edit.mapPos(state.doc.line(number).from, -1));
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
