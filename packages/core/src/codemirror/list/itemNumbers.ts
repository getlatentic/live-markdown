/**
 * The numbers of ordered list items, read from and written to the source.
 */

import type { syntaxTree } from "@codemirror/language";
import { type ChangeSpec, countColumn, type EditorState } from "@codemirror/state";

import { paragraphContainerAbove } from "../core/lineStructure";
import { treeAt } from "../core/treeAt";
import { numberLike } from "../structure/markers";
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
 *  indent its list does not share. The marker is the item's first child;
 *  `getChild` would scan every child of a long item. */
export function markOf(item: ItemNode): number {
  const first = item.firstChild;
  return first?.name === "ListMark" ? first.from : (item.getChild("ListMark")?.from ?? item.from);
}

/** The list item whose marker starts at `markFrom`. */
export function itemMarkedAt(state: EditorState, markFrom: number): ItemNode | null {
  let item = treeAt(state, markFrom).resolveInner(markFrom, 1) as ItemNode | null;
  while (item && item.name !== "ListItem") item = item.parent;
  return item && markOf(item) === markFrom ? item : null;
}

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
const delimiterOf = (state: EditorState, item: ItemNode): string => state.sliceDoc(markOf(item), Math.min(item.to, markOf(item) + 11)).replace(NUMBER, "")[0] ?? "";

/** Where the rest stand once the item's text moves: the column the
 *  contents they stand in start at, and how far the item's other lines
 *  move. */
type RestAt = { contentColumn: number; shift: number };

/** The number the items from `next` count on from once `item` leaves
 *  their list and they stand where its contents do, and whether they join
 *  its sub-list: they do when it ends the item and has their delimiter,
 *  and otherwise begin a list of their own, from the start of the one
 *  they were in. `numberOf` reads an item's number as renumbered so far,
 *  and an edit that deletes up to `keptFrom` leaves no sub-list item that
 *  starts before it. A sub-list stays a list while its markers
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
function numberBeforeList(state: EditorState, list: ItemNode): number | null {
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

/** `number` as `item`'s list writes its numbers: as the list's first item
 *  does, whose leading zeros the others take the width of, where `item`
 *  can carry that width, and in its own width where it cannot. */
export function writtenNumber(state: EditorState, item: ItemNode, number: number, first = firstItemOf(item)): string {
  const spelled = numberLike(number, first ? digitsOf(state, first) : "");
  return fitsWidth(state, item, spelled.length) ? spelled : String(number);
}

/** The first item of `item`'s list. A quoted list starts with the quote's marks. */
function firstItemOf(item: ItemNode): ItemNode | null {
  let node = item.parent?.firstChild ?? null;
  while (node && node.name !== "ListItem") node = node.nextSibling;
  return node;
}

function digitsOf(state: EditorState, item: ItemNode): string {
  const mark = markOf(item);
  return NUMBER.exec(state.sliceDoc(mark, Math.min(item.to, mark + 10)))?.[0] ?? "";
}

/** The number an ordered item's marker carries, or null for a bullet. */
export function itemNumber(state: EditorState, item: ItemNode): number | null {
  const mark = markOf(item);
  const digits = NUMBER.exec(state.sliceDoc(mark, Math.min(item.to, mark + 10)))?.[0];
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
 * earlier ones were given, so changes never overlap. `was` holds each
 * moved item's number before the key, by marker. Items from one of
 * `joinStarts` on came from a list the move joined theirs to: they neither
 * tell whether its numbers repeat nor move up, and are numbered as that
 * list joins.
 */
export function numberAfterPrevious(state: EditorState, tree: Tree, markers: readonly number[], was: ReadonlyMap<number, number | null>, joinStarts: ReadonlySet<number> = new Set()): ChangeSpec[] {
  const given = new Map<number, { item: ItemNode; number: number; pad: number }>();
  const padding = (item: ItemNode, number: number) => (canCarry(state, item, number) ? 0 : padFor(state, markOf(item), writtenNumber(state, item, number)));
  const current = (item: ItemNode) => given.get(item.from)?.number ?? itemNumber(state, item);
  const repeating = new Map<number, boolean>();
  const moved = new Set(markers);
  for (const pos of markers) {
    const item = orderedItemAt(tree, pos);
    if (!item?.parent) continue;
    const list = item.parent;
    if (!repeating.has(list.from)) repeating.set(list.from, numbersRepeat(state, list, moved, joinStarts));
    const previous = itemBefore(item);
    const twoBack = previous && itemBefore(previous);
    const before = previous ? current(previous) : null;
    const beforeThat = twoBack ? current(twoBack) : before;
    // In a list the moved items start, one keeps how it stood to the moved
    // item before it; any other takes the list's way.
    const ownList = previous && moved.has(markOf(previous)) && moved.has(markOf(firstItemOf(item)!));
    const step = ownList ? (was.get(pos) === was.get(markOf(previous)) ? 0 : 1) : repeating.get(list.from) && beforeThat === before ? 0 : 1;
    let number = before === null ? current(item) : before + step;
    const pad = number === null || number > MAX_NUMBER ? null : padding(item, number);
    if (number === null || pad === null) continue;
    given.set(item.from, { item, number, pad });
    for (let next = itemAfter(item); step > 0 && next && !joinStarts.has(markOf(next)) && number < MAX_NUMBER; next = itemAfter(next)) {
      const own = current(next);
      const moves = repeating.get(list.from) ? own === number : own !== null && own <= number;
      const nextPad = moves ? padding(next, number + 1) : null;
      if (nextPad === null) break;
      number += 1;
      given.set(next.from, { item: next, number, pad: nextPad });
    }
  }
  return renumbered(state, given.values());
}

/** The first two items of `list` that did not move, before any of
 *  `joinStarts`, carry one number. */
function numbersRepeat(state: EditorState, list: ItemNode, moved: ReadonlySet<number>, joinStarts: ReadonlySet<number>): boolean {
  const numbers: (number | null)[] = [];
  for (let item = list.firstChild; item && numbers.length < 2; item = item.nextSibling) {
    if (item.name === "ListItem" && joinStarts.has(markOf(item))) break;
    if (item.name === "ListItem" && !moved.has(markOf(item))) numbers.push(itemNumber(state, item));
  }
  return numbers.length === 2 && numbers[0] === numbers[1];
}

/** The column `text` reaches, with tab stops every four columns. */
function columns(text: string): number {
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
export function canCarry(state: EditorState, item: ItemNode, number: number, first = firstItemOf(item)): boolean {
  return fitsWidth(state, item, writtenNumber(state, item, number, first).length);
}

/** Whether `item`'s number can be `width` digits wide; see `canCarry`. */
function fitsWidth(state: EditorState, item: ItemNode, width: number): boolean {
  const mark = markOf(item);
  const line = state.doc.lineAt(mark);
  const digits = NUMBER.exec(state.sliceDoc(mark, line.to))?.[0] ?? "";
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
function nextTextColumn(state: EditorState, number: number): number | null {
  for (let n = number + 1; n <= state.doc.lines; n++) {
    const text = state.doc.line(n).text;
    const lead = /^(?:[ \t]*>)*[ \t]*/.exec(text)![0];
    if (lead.length < text.length) return columns(lead);
  }
  return null;
}

/** The changes that give each item its number, with `pad` spaces after
 *  its marker. */
function renumbered(state: EditorState, items: Iterable<{ item: ItemNode; number: number; pad?: number; first?: ItemNode | null }>): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  for (const { item, number, pad = 0, first = firstItemOf(item) } of items) {
    const mark = markOf(item);
    const digits = NUMBER.exec(state.sliceDoc(mark, state.doc.lineAt(mark).to))?.[0] ?? "";
    const written = writtenNumber(state, item, number, first);
    if (digits === written) continue;
    changes.push({ from: mark, to: mark + digits.length, insert: written });
    if (pad > 0) changes.push({ from: mark + digits.length + 1, insert: " ".repeat(pad) });
  }
  return changes;
}

/** The spaces to add after the marker at `mark` so that, with the narrower
 *  number `written`, its text keeps its column; null when none do, or the
 *  gap would be too wide to be the marker's and read as code. */
export function padFor(state: EditorState, mark: number, written: string): number | null {
  const line = state.doc.lineAt(mark);
  const digits = NUMBER.exec(state.sliceDoc(mark, line.to))?.[0] ?? "";
  if (written.length >= digits.length) return null;
  const head = state.sliceDoc(line.from, mark);
  const delimiter = state.sliceDoc(mark + digits.length, mark + digits.length + 1);
  const gap = /^[ \t]*/.exec(state.sliceDoc(mark + digits.length + 1, line.to))![0];
  if (gap === "" || mark + digits.length + 1 + gap.length === line.to) return null;
  const textColumn = countColumn(head + digits + delimiter + gap, TAB);
  const marker = head + written + delimiter;
  for (let pad = 0; pad <= digits.length; pad++) {
    const column = countColumn(marker + " ".repeat(pad) + gap, TAB);
    if (column === textColumn) return column - countColumn(marker, TAB) <= 4 ? pad : null;
  }
  return null;
}

/** The first item of the ordered list right after `list`, past its
 *  quote's marks. */
export function firstOfListAfter(list: ItemNode | null): ItemNode | null {
  let next = list?.nextSibling ?? null;
  while (next?.name === "QuoteMark") next = next.nextSibling;
  if (next?.name !== "OrderedList") return null;
  let first = next.firstChild;
  while (first && first.name !== "ListItem") first = first.nextSibling;
  return first;
}

/**
 * The numbers of the items an outdent leaves behind, each moved item given
 * with the column its text then starts at, and how far the items after it
 * move in to stay under it; after the last item of its list, an ordered
 * list right after it is left behind too. Inside a moved item they count
 * on as `numberBeforeRest` says, or from 1 right under its text, as
 * `countOn` numbers them; a list that repeats one number keeps repeating
 * it unless it joins the item's sub-list. Beside it they are its siblings,
 * which the numbering after the move counts on.
 */
export function numbersLeftBehind(state: EditorState, items: readonly { node: ItemNode; textColumn: number; shift?: number; restShift?: number }[]): ChangeSpec[] {
  const moved = new Set(items.map(({ node }) => markOf(node)));
  const given = new Map<number, Numbered>();
  for (const { node: item, textColumn, shift = 0, restShift = 0 } of items) {
    const after = itemAfter(item);
    const next = after ?? firstOfListAfter(item.parent);
    if (!next || moved.has(markOf(next)) || markColumn(state, next) + (after ? restShift : 0) < textColumn || endsBefore(state, item, next)) continue;
    const { before, joined } = restStart(state, item, next, { contentColumn: textColumn, shift }, (node) => itemNumber(state, node), 0);
    if (before === null) continue;
    // Joining a sub-list that repeats, they repeat its last number.
    // They join the moved item's sub-list, or start a list of their own.
    const listFirst = joined ? firstItemOf(lastPart(lastPart(item)!)!) : next;
    const repeats = joined && repeatsFrom(state, listFirst);
    countOn(state, next, repeats ? before - 1 : before, repeats ? "repeat" : joined ? "count" : "keep", listFirst, moved, given);
  }
  return renumbered(state, given.values());
}

/** An item's new number, the spaces after it that keep its text, and the
 *  first item of the list it ends up in, whose width it writes. */
type Numbered = { item: ItemNode; number: number; pad: number; first?: ItemNode | null };

/** How the items after the first are numbered: each on from the one
 *  before, or repeating it, as items joining a list that counts or
 *  repeats; or each in its old relation to the item before it. */
type Way = "count" | "repeat" | "keep";

/**
 * Number `first` `before + 1`, and the ordered items after it the `way`
 * they go. It stops at a moved item, at one that neither counted on nor
 * repeated, which keeps its number, and where an item cannot take its
 * number: with its width, or narrower with spaces in place of the dropped
 * digits. Items that keep their relations stop at one whose number stays:
 * the rest keep theirs.
 */
function countOn(state: EditorState, first: ItemNode, before: number, way: Way, listFirst: ItemNode | null, moved: ReadonlySet<number>, given: Map<number, Numbered>): void {
  let number = before + 1;
  let previous: number | null = null;
  for (let next: ItemNode | null = first; next && !moved.has(markOf(next)); next = itemAfter(next)) {
    const own = itemNumber(state, next);
    if (own === null || (previous !== null && own !== previous && own !== previous + 1)) return;
    if (previous !== null && (way === "count" || (way === "keep" && own === previous + 1))) number += 1;
    if (number === own && way === "keep") return;
    const pad = canCarry(state, next, number, listFirst) ? 0 : padFor(state, markOf(next), writtenNumber(state, next, number, listFirst));
    if (pad === null) return;
    given.set(markOf(next), { item: next, number, pad, first: listFirst });
    previous = own;
  }
}

/** `item` holds only its marker and an empty line stands between it and
 *  `next`: an empty item ends there, so nothing after it stands in it. */
export function endsBefore(state: EditorState, item: ItemNode, next: ItemNode): boolean {
  const empty = item.firstChild?.nextSibling == null;
  return empty && state.doc.lineAt(markOf(next)).number > state.doc.lineAt(markOf(item)).number + 1;
}

/** `first` and the item after it share a number. */
function repeatsFrom(state: EditorState, first: ItemNode | null): boolean {
  const second = first && itemAfter(first);
  return second !== null && itemNumber(state, second) === itemNumber(state, first!);
}

/** The numbers of `first`, the first item of a list that now follows an
 *  item numbered `before`, and of the items after it: a list that opened
 *  repeating repeats `before`, one that counted counts on from it. */
export function numbersJoiningAfter(state: EditorState, first: ItemNode, before: number): ChangeSpec[] {
  const given = new Map<number, Numbered>();
  countOn(state, first, repeatsFrom(state, first) ? before - 1 : before, "keep", firstItemOf(first), new Set(), given);
  return renumbered(state, given.values());
}
