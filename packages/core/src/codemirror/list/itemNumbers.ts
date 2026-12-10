/**
 * The numbers of ordered list items, read from and written to the source.
 */

import type { syntaxTree } from "@codemirror/language";
import { type ChangeSpec, countColumn, type EditorState } from "@codemirror/state";

import { paragraphContainerAbove } from "../core/lineStructure";
import { TAB } from "./itemLines";

type Tree = ReturnType<typeof syntaxTree>;

const NUMBER = /^\d+/;

/** CommonMark reads at most nine digits as an item's number. */
const MAX_NUMBER = 999_999_999;

/** The slice of Lezer's SyntaxNode the numbering reads. */
export interface ItemNode {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly parent: ItemNode | null;
  readonly firstChild: ItemNode | null;
  readonly lastChild: ItemNode | null;
  readonly prevSibling: ItemNode | null;
  readonly nextSibling: ItemNode | null;
  getChild(type: string): ItemNode | null;
}

/** Where an item's marker starts. The item can start before it, at an
 *  indent its list does not share. */
export const markOf = (item: ItemNode): number => item.getChild("ListMark")?.from ?? item.from;

/** The item before `item` in its list. A quoted list holds the quote's
 *  marks between its items. */
export function itemBefore(item: ItemNode): ItemNode | null {
  let node = item.prevSibling;
  while (node && node.name !== "ListItem") node = node.prevSibling;
  return node;
}

/** The item after `item` in its list. */
export function itemAfter(item: ItemNode): ItemNode | null {
  let node = item.nextSibling;
  while (node && node.name !== "ListItem") node = node.nextSibling;
  return node;
}

/** The node a list or an item ends with, past a quote's marks. */
function lastPart(node: ItemNode): ItemNode | null {
  let part = node.lastChild;
  while (part && part.name === "QuoteMark") part = part.prevSibling;
  return part;
}

/** What follows an ordered item's number: `.` or `)`. */
export const delimiterOf = (state: EditorState, item: ItemNode): string => state.sliceDoc(markOf(item), item.to).replace(NUMBER, "")[0] ?? "";

/**
 * The number the items after `item` count on from once `item` leaves their
 * list and they stand where its contents do. They join its sub-list when
 * that ends it and has their delimiter, and otherwise begin a list of
 * their own, from the start of the one they were in. `numberOf` reads an
 * item's number, as renumbered so far by the same edit, and an edit that
 * deletes up to `keptFrom` leaves no sub-list item that starts before it.
 */
export function numberBeforeRest(state: EditorState, item: ItemNode, contentColumn: number, numberOf = (node: ItemNode) => itemNumber(state, node), keptFrom = 0): number | null {
  return restStart(state, item, itemAfter(item), { contentColumn, shift: 0 }, numberOf, keptFrom).before;
}

/** Where the rest stand once the item's text moves: the column the
 *  contents they stand in start at, and how far the item's other lines
 *  move. */
type RestAt = { contentColumn: number; shift: number };

/** `numberBeforeRest` for the rest starting at `next`, and whether it
 *  joins the item's sub-list. A sub-list stays a list while its markers
 *  stand at most three columns past the contents; further, it is text. */
function restStart(state: EditorState, item: ItemNode, next: ItemNode | null, at: RestAt, numberOf: (node: ItemNode) => number | null, keptFrom: number): { before: number | null; joined: boolean } {
  const sub = lastPart(item);
  const last = sub?.name === "OrderedList" || sub?.name === "BulletList" ? lastPart(sub) : null;
  const staysList = last?.name !== "ListItem" || markColumn(state, last) + at.shift - at.contentColumn <= 3;
  const joins = next && staysList && sub?.name === "OrderedList" && markOf(last!) >= keptFrom && delimiterOf(state, last!) === delimiterOf(state, next);
  if (joins) return { before: numberOf(last!), joined: true };
  // Right after the item's text, a list starting past 1 would read as text.
  const afterText = next && (!staysList || paragraphContainerAbove(state, state.doc.lineAt(markOf(next)))?.from === item.from);
  if (afterText) return { before: 0, joined: false };
  const list = next?.parent ?? item.parent;
  return { before: list ? numberBeforeList(state, list) : null, joined: false };
}

/** One before the number `list` starts at. */
export function numberBeforeList(state: EditorState, list: ItemNode): number | null {
  let first = list.firstChild;
  while (first && first.name !== "ListItem") first = first.nextSibling;
  const start = first && itemNumber(state, first);
  return start === null ? null : start - 1;
}

/** The column an item's marker stands at. */
export function markColumn(state: EditorState, item: ItemNode): number {
  const mark = markOf(item);
  const line = state.doc.lineAt(mark);
  return countColumn(line.text, TAB, mark - line.from);
}

/** The items after `item` in its list stand inside an item whose text
 *  starts at `textColumn`, rather than beside it. */
export const restStandsIn = (state: EditorState, item: ItemNode, textColumn: number): boolean => {
  const next = itemAfter(item);
  return next !== null && markColumn(state, next) >= textColumn;
};

/** The number an ordered item's marker carries, or null for a bullet. */
export function itemNumber(state: EditorState, item: ItemNode): number | null {
  const digits = NUMBER.exec(state.sliceDoc(markOf(item), item.to))?.[0];
  return digits ? Number.parseInt(digits, 10) : null;
}

/** The ordered item whose marker starts at `pos`, if one does. */
function orderedItemAt(tree: Tree, pos: number): ItemNode | null {
  for (let node: ItemNode | null = tree.resolveInner(pos, 1); node; node = node.parent) {
    if (node.name === "ListItem") return markOf(node) === pos && node.parent?.name === "OrderedList" ? node : null;
  }
  return null;
}

/**
 * Number each item at `markers` after the item before it in its list, and
 * move up the items below it while each has a number no higher than the
 * one before it. In a list whose first numbers repeat, as one written all
 * `1.`, an item under a repeated number takes it, and only an exact repeat
 * below moves up. An item that
 * starts its list keeps its number, and so does one whose new width would
 * change the lines around it (`canCarry`), which ends the walk. Later items see the numbers
 * earlier ones were given, so changes never overlap.
 */
export function numberAfterPrevious(state: EditorState, tree: Tree, markers: readonly number[]): ChangeSpec[] {
  const given = new Map<number, { item: ItemNode; number: number }>();
  const current = (item: ItemNode) => given.get(item.from)?.number ?? itemNumber(state, item);
  const repeating = new Map<number, boolean>();
  const moved = new Set(markers);
  for (const pos of markers) {
    const item = orderedItemAt(tree, pos);
    if (!item?.parent) continue;
    const list = item.parent;
    if (!repeating.has(list.from)) repeating.set(list.from, numbersRepeat(state, list, moved));
    const previous = itemBefore(item);
    const twoBack = previous && itemBefore(previous);
    const before = previous ? current(previous) : null;
    const beforeThat = twoBack ? current(twoBack) : before;
    const step = repeating.get(list.from) && beforeThat === before ? 0 : 1;
    let number = before === null ? current(item) : before + step;
    if (number === null || number > MAX_NUMBER || !canCarry(state, item, number)) continue;
    given.set(item.from, { item, number });
    for (let next = itemAfter(item); step > 0 && next && number < MAX_NUMBER; next = itemAfter(next)) {
      const own = current(next);
      const moves = repeating.get(list.from) ? own === number : own !== null && own <= number;
      if (!moves || !canCarry(state, next, number + 1)) break;
      number += 1;
      given.set(next.from, { item: next, number });
    }
  }
  return renumbered(state, given.values());
}

/** The first two items of `list` that did not move carry one number. */
function numbersRepeat(state: EditorState, list: ItemNode, moved: ReadonlySet<number>): boolean {
  const numbers: (number | null)[] = [];
  for (let item = list.firstChild; item && numbers.length < 2; item = item.nextSibling) {
    if (item.name === "ListItem" && !moved.has(markOf(item))) numbers.push(itemNumber(state, item));
  }
  return numbers.length === 2 && numbers[0] === numbers[1];
}

/** The column `text` reaches, with tab stops every four columns. */
export function columns(text: string): number {
  let column = 0;
  for (const char of text) column += char === "\t" ? 4 - (column % 4) : 1;
  return column;
}

/**
 * `item` may carry `number`: its number keeps its width, or the item is one
 * line with no tab after its marker, and no line after it reaches the
 * column its text would start at. Further lines are indented to the text,
 * a tab after the marker reaches a tab stop that moves with it, and a line
 * indented to a narrower number's text would join the item.
 */
export function canCarry(state: EditorState, item: ItemNode, number: number): boolean {
  const mark = markOf(item);
  const line = state.doc.lineAt(mark);
  const digits = NUMBER.exec(state.sliceDoc(mark, line.to))?.[0] ?? "";
  const width = String(number).length;
  if (width === digits.length) return true;
  const afterMarker = state.sliceDoc(mark + digits.length + 1, line.to);
  if (contentEnd(item) > line.to || /^[ ]*\t/.test(afterMarker)) return false;
  const next = nextTextColumn(state, line.number);
  return next === null || next < columns(state.sliceDoc(line.from, mark)) + width + 2;
}

/** Where `item`'s contents end: a quote's marks on the line after it are
 *  the quote's. */
function contentEnd(item: ItemNode): number {
  let last = item.lastChild;
  while (last?.name === "QuoteMark") last = last.prevSibling;
  return last?.to ?? item.to;
}

/** The column the text of the first line with text after line `number`
 *  starts at, past its quote marks; null when none follows. */
export function nextTextColumn(state: EditorState, number: number): number | null {
  for (let n = number + 1; n <= state.doc.lines; n++) {
    const text = state.doc.line(n).text;
    const lead = /^(?:[ \t]*>)*[ \t]*/.exec(text)![0];
    if (lead.length < text.length) return columns(lead);
  }
  return null;
}

/** The changes that give each item its number, with `pad` spaces after
 *  its marker. */
function renumbered(state: EditorState, items: Iterable<{ item: ItemNode; number: number; pad?: number }>): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  for (const { item, number, pad = 0 } of items) {
    const mark = markOf(item);
    const digits = NUMBER.exec(state.sliceDoc(mark, state.doc.lineAt(mark).to))?.[0] ?? "";
    if (digits === String(number)) continue;
    changes.push({ from: mark, to: mark + digits.length, insert: String(number) });
    if (pad > 0) changes.push({ from: mark + digits.length + 1, insert: " ".repeat(pad) });
  }
  return changes;
}

/** The spaces to add after `item`'s marker so that, with a narrower
 *  `number`, its text keeps its column; null when none do, or the gap
 *  would be too wide to be the marker's and read as code. */
function padFor(state: EditorState, item: ItemNode, number: number): number | null {
  const mark = markOf(item);
  const line = state.doc.lineAt(mark);
  const digits = NUMBER.exec(state.sliceDoc(mark, line.to))?.[0] ?? "";
  if (String(number).length >= digits.length) return null;
  const head = state.sliceDoc(line.from, mark);
  const delimiter = state.sliceDoc(mark + digits.length, mark + digits.length + 1);
  const gap = /^[ \t]*/.exec(state.sliceDoc(mark + digits.length + 1, line.to))![0];
  if (gap === "" || mark + digits.length + 1 + gap.length === line.to) return null;
  const textColumn = countColumn(head + digits + delimiter + gap, TAB);
  const marker = head + String(number) + delimiter;
  for (let pad = 0; pad <= digits.length; pad++) {
    const column = countColumn(marker + " ".repeat(pad) + gap, TAB);
    if (column === textColumn) return column - countColumn(marker, TAB) <= 4 ? pad : null;
  }
  return null;
}

/** The first item of the ordered list right after `list`, past its
 *  quote's marks. */
function firstOfListAfter(list: ItemNode | null): ItemNode | null {
  let next = list?.nextSibling ?? null;
  while (next?.name === "QuoteMark") next = next.nextSibling;
  if (next?.name !== "OrderedList") return null;
  let first = next.firstChild;
  while (first && first.name !== "ListItem") first = first.nextSibling;
  return first;
}

/** The markers of the items after `item` that stand beside it once its text
 *  starts at `textColumn`. They join the list it moves into, to be numbered
 *  after it there. */
export function restBeside(state: EditorState, item: ItemNode, textColumn: number): number[] {
  if (item.parent?.name !== "OrderedList" || restStandsIn(state, item, textColumn)) return [];
  const marks: number[] = [];
  for (let next = itemAfter(item); next; next = itemAfter(next)) marks.push(markOf(next));
  return marks;
}

/**
 * The numbers of the items an outdent leaves behind, each moved item given
 * with the column its text then starts at; after the last item of its
 * list, an ordered list right after it is left behind too. Inside a moved
 * item they count on as `numberBeforeRest` says, or from 1 right under its
 * text, as `countOn` numbers them; a list that repeats one number keeps
 * repeating it unless it joins the item's sub-list. Beside it they are its
 * siblings, which the numbering after the move counts on.
 */
export function numbersLeftBehind(state: EditorState, items: readonly { node: ItemNode; textColumn: number; shift?: number }[]): ChangeSpec[] {
  const moved = new Set(items.map(({ node }) => markOf(node)));
  const given = new Map<number, Numbered>();
  for (const { node: item, textColumn, shift = 0 } of items) {
    const next = itemAfter(item) ?? firstOfListAfter(item.parent);
    if (!next || moved.has(markOf(next)) || markColumn(state, next) < textColumn) continue;
    const { before, joined } = restStart(state, item, next, { contentColumn: textColumn, shift }, (node) => itemNumber(state, node), 0);
    if (before === null) continue;
    countOn(state, next, before, joined ? 1 : null, moved, given);
  }
  return renumbered(state, given.values());
}

/**
 * The numbers of the items below `item` once its marker goes and its text
 * joins what is above it. In the same list after an item they count on
 * from that item, or keep a number the list repeats. Otherwise they stand
 * where its contents did, at `contentColumn`, and count on as
 * `numberBeforeRest` says.
 */
export function numbersAfterJoin(state: EditorState, item: ItemNode, contentColumn: number): ChangeSpec[] {
  const sameList = itemAfter(item);
  const next = sameList ?? firstOfListAfter(item.parent);
  const previous = itemBefore(item);
  if (!next) return [];
  const given = new Map<number, Numbered>();
  const moved = new Set([markOf(item)]);
  if (sameList && previous) {
    const kept = itemNumber(state, previous);
    if (kept === null) return [];
    const repeats = kept === itemNumber(state, item) && kept === itemNumber(state, next);
    countOn(state, next, repeats ? kept - 1 : kept, repeats ? 0 : 1, moved, given);
  } else {
    const { before, joined } = restStart(state, item, next, { contentColumn, shift: 0 }, (node) => itemNumber(state, node), 0);
    if (before === null) return [];
    countOn(state, next, before, joined ? 1 : null, moved, given);
  }
  return renumbered(state, given.values());
}

/** The numbers of an ordered list starting at `first` once it has joined
 *  the list before it: they count on from that list's last item, or keep
 *  the one number that list repeats. */
export function numbersAfterMerge(state: EditorState, first: ItemNode): ChangeSpec[] {
  const before = itemBefore(first);
  const kept = before && first.parent?.name === "OrderedList" ? itemNumber(state, before) : null;
  if (kept === null) return [];
  const twoBack = itemBefore(before!);
  const repeats = twoBack !== null && itemNumber(state, twoBack) === kept;
  const given = new Map<number, Numbered>();
  countOn(state, first, repeats ? kept - 1 : kept, repeats ? 0 : 1, new Set(), given);
  return renumbered(state, given.values());
}

/** The first item of `item`'s ordered sub-list. */
export function firstSubItem(item: ItemNode): ItemNode | null {
  let sub = item.firstChild;
  while (sub && sub.name !== "OrderedList") sub = sub.nextSibling;
  let first = sub?.firstChild ?? null;
  while (first && first.name !== "ListItem") first = first.nextSibling;
  return first;
}

type Numbered = { item: ItemNode; number: number; pad: number };

/**
 * Number `first` and the ordered items after it on from `before`, as far as
 * their old numbers counted up, or repeated one number, and while each can
 * take its number: with its width, or narrower with spaces in place of the
 * dropped digits. A repeated number is kept, unless `step` says to count.
 */
function countOn(state: EditorState, first: ItemNode, before: number, step: number | null, moved: ReadonlySet<number>, given: Map<number, Numbered>): void {
  let counted = itemNumber(state, first);
  if (counted === null) return;
  const after = itemAfter(first);
  // How the old numbers ran, and how the new ones count.
  const was = after && itemNumber(state, after) === counted ? 0 : 1;
  const by = step ?? was;
  let number = before + 1;
  for (let next: ItemNode | null = first; next && !moved.has(markOf(next)); next = itemAfter(next)) {
    if (next !== first) {
      if (itemNumber(state, next) !== counted + was) return;
      counted += was;
      number += by;
    }
    const pad = canCarry(state, next, number) ? 0 : padFor(state, next, number);
    if (pad === null) return;
    given.set(markOf(next), { item: next, number, pad });
  }
}
