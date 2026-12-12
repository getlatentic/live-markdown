/**
 * The numbers of ordered list items, read from and written to the source.
 */

import type { syntaxTree } from "@codemirror/language";
import { type ChangeSpec, countColumn, type EditorState } from "@codemirror/state";

import { treeAt } from "../core/treeAt";
import { numberLike } from "../structure/markers";
import { shiftItemLines, TAB, textColumn, textMove } from "./itemLines";
import { lineAfter } from "./keptOutside";

type Tree = ReturnType<typeof syntaxTree>;

/** A moved item before the key: its number, and the markers, mapped to
 *  after the key, of the items before and after it in its list. */
export interface Before {
  readonly number: number | null;
  readonly previous: number | null;
  readonly next: number | null;
  /** The first item of the list it stood in. */
  readonly first: number | null;
}

export const NUMBER = /^\d+/;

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
export function lastPart(node: ItemNode): ItemNode | null {
  let part = node.lastChild;
  while (part && part.name === "QuoteMark") part = part.prevSibling;
  return part;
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
export function firstItemOf(item: ItemNode): ItemNode | null {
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
 * move the items below it while each counted on from the item before it,
 * or repeated it, before the key, and does not already stand so. In a list whose first numbers repeat, as one written all
 * `1.`, an item under a repeated number takes it, and only an exact repeat
 * below moves up. An item that
 * starts its list keeps its number, and so does one that has no room for
 * its new number (`roomFor`), which ends the walk. Later items see the numbers
 * earlier ones were given, so changes never overlap. `was` holds, by
 * marker, each moved item's number before the key and the markers of the
 * items around it then. Items from one of
 * `joinStarts` on came from a list the move joined theirs to: they neither
 * tell whether its numbers repeat nor move up, and are numbered as that
 * list joins. `stepBefore` tells how an item followed the item before it
 * before the key: 1 counting on, 0 repeating, null neither.
 */
export function numberAfterPrevious(state: EditorState, tree: Tree, markers: readonly number[], was: ReadonlyMap<number, Before>, stepBefore: (item: ItemNode) => 0 | 1 | null, joinStarts: ReadonlySet<number> = new Set()): ChangeSpec[] {
  const given = new Map<number, { item: ItemNode; number: number; pad: number; lines: ChangeSpec[] }>();
  const current = (item: ItemNode) => given.get(item.from)?.number ?? itemNumber(state, item);
  const repeating = new Map<number, boolean>();
  const moved = new Set(markers);
  for (const pos of markers) {
    const item = orderedItemAt(tree, pos);
    if (!item?.parent) continue;
    const list = item.parent;
    if (!repeating.has(list.from)) repeating.set(list.from, numbersRepeat(state, list, moved, was, joinStarts));
    const previous = itemBefore(item);
    const before = previous ? current(previous) : null;
    const step = previous ? stepAfter(state, item, previous, { was, moved, repeats: repeating.get(list.from)!, current }) : 1;
    if (step === null) continue;
    let number = before === null ? current(item) : before + step;
    const room = number === null || number > MAX_NUMBER ? null : roomFor(state, item, number);
    if (number === null || room === null) continue;
    // Its own number stays as written, `007.` as much as `7.`.
    if (number !== itemNumber(state, item)) given.set(item.from, { item, number, ...room });
    // An item that keeps its number and the item after it leaves that one
    // as it stood.
    const keptNext = number === itemNumber(state, item) && itemAfter(item) !== null && was.get(pos)?.next === markOf(itemAfter(item)!);
    // A moved item below is numbered in its own turn.
    for (let next = itemAfter(item); step > 0 && !keptNext && next && !moved.has(markOf(next)) && !joinStarts.has(markOf(next)) && number < MAX_NUMBER; next = itemAfter(next)) {
      const own = current(next);
      const nextStep: 0 | 1 | null = repeating.get(list.from) ? (own === number ? 1 : null) : stepBefore(next);
      if (nextStep === null || number + nextStep === own) break;
      const nextRoom = roomFor(state, next, number + nextStep);
      if (nextRoom === null) break;
      number += nextStep;
      given.set(next.from, { item: next, number, ...nextRoom });
    }
  }
  return renumbered(state, given.values());
}

interface StepContext {
  readonly was: ReadonlyMap<number, Before>;
  readonly moved: ReadonlySet<number>;
  readonly repeats: boolean;
  readonly current: (item: ItemNode) => number | null;
}

/**
 * How far past `previous` the moved `item` is numbered: 0 to repeat its
 * number, 1 to count on, null to keep its own. In a list the moved items
 * start, it keeps how it stood to the moved item before it. After an item
 * that it followed before the key, it keeps its own number where it
 * neither repeated nor counted on; otherwise it keeps how it stood to that
 * one, unless both moved into another list, whose way it takes. Otherwise it takes the list's way.
 */
function stepAfter(state: EditorState, item: ItemNode, previous: ItemNode, { was, moved, repeats, current }: StepContext): 0 | 1 | null {
  const own = was.get(markOf(item));
  const ownList = moved.has(markOf(previous)) && moved.has(markOf(firstItemOf(item)!));
  if (ownList) return own?.number === was.get(markOf(previous))?.number ? 0 : 1;
  if (own && own.previous === markOf(previous) && own.number !== null) {
    const then = moved.has(markOf(previous)) ? (was.get(markOf(previous))?.number ?? null) : itemNumber(state, previous);
    const step = own.number === then ? 0 : then !== null && own.number === then + 1 ? 1 : null;
    if (step === null || own.first === markOf(firstItemOf(item)!) || !moved.has(markOf(previous))) return step;
  }
  const twoBack = itemBefore(previous);
  return repeats && (twoBack ? current(twoBack) : current(previous)) === current(previous) ? 0 : 1;
}

/** The first two items of `list` that did not move, before any of
 *  `joinStarts`, carry one number. With fewer than two, a moved item and
 *  the item that followed it before the key and still does tell. */
function numbersRepeat(state: EditorState, list: ItemNode, moved: ReadonlySet<number>, was: ReadonlyMap<number, Before>, joinStarts: ReadonlySet<number>): boolean {
  const numbers: (number | null)[] = [];
  let pair: boolean | null = null;
  for (let item = list.firstChild; item && numbers.length < 2; item = item.nextSibling) {
    if (item.name !== "ListItem") continue;
    if (joinStarts.has(markOf(item))) break;
    const before = was.get(markOf(item));
    const next = before ? itemAfter(item) : null;
    if (pair === null && before && next && before.next === markOf(next) && !moved.has(markOf(next))) pair = before.number === itemNumber(state, next);
    if (!moved.has(markOf(item))) numbers.push(itemNumber(state, item));
  }
  return numbers.length === 2 ? numbers[0] === numbers[1] : pair === true;
}

/**
 * How `item` makes room for `number`: in its width, as `canCarry` allows,
 * or narrower with `pad` spaces for the dropped digits. Otherwise its text
 * moves as `textMove` moves it, and its further `lines` move as far. Null where
 * it has no further lines to move, or where the line after it would come
 * under the moved text: its new width would change how that line reads.
 */
function roomFor(state: EditorState, item: ItemNode, number: number): { pad: number; lines: ChangeSpec[] } | null {
  if (canCarry(state, item, number)) return { pad: 0, lines: [] };
  const mark = markOf(item);
  const written = writtenNumber(state, item, number);
  const pad = padFor(state, mark, written);
  if (pad !== null) return { pad, lines: [] };
  const line = state.doc.lineAt(mark);
  if (contentEnd(item) <= line.to) return null;
  const digits = digitsOf(state, item).length;
  const markEnd = mark + digits + 1;
  const was = textColumn(line.text, markEnd - line.from);
  const { shift, gap } = textMove(line, markEnd, { from: mark, to: mark + digits, insert: written });
  const after = lineAfter(state, contentEnd(item), (line.text.slice(0, mark - line.from).match(/>/g) ?? []).length);
  if (after && after.text >= was + shift && after.text < was) return null;
  const lines = shiftItemLines(state, { node: item, line, markFrom: mark, textColumn: was }, shift);
  return { pad: 0, lines: gap ? [gap, ...lines] : lines };
}

/** Whether `item`'s text can move left with its narrower number `written`,
 *  its further lines following it: spaces alone stand after its marker,
 *  so they stay its own, and no line after the item comes under it. */
export function textFollowsNumber(state: EditorState, item: ItemNode, written: string): boolean {
  const mark = markOf(item);
  const line = state.doc.lineAt(mark);
  const markEnd = mark + digitsOf(state, item).length + 1;
  const gap = /^[ \t]*/.exec(state.sliceDoc(markEnd, line.to))![0];
  if (gap === "" || gap.includes("\t") || markEnd + gap.length === line.to) return false;
  const was = textColumn(line.text, markEnd - line.from);
  const now = was - (digitsOf(state, item).length - written.length);
  const after = lineAfter(state, contentEnd(item), (line.text.slice(0, mark - line.from).match(/>/g) ?? []).length);
  return !(after && after.text >= now && after.text < was);
}

/** The column `text` reaches, with tab stops every four columns. */
function columns(text: string): number {
  let column = 0;
  for (const char of text) column += char === "\t" ? 4 - (column % 4) : 1;
  return column;
}

/**
 * `item` may carry `number`: its number keeps its width, a tab after the
 * marker keeps its text and contents at their columns, or the item is one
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
  const markEnd = mark + digits.length + 1 - line.from;
  const widened = line.text.slice(0, mark - line.from) + "0".repeat(width) + line.text.slice(markEnd - 1);
  // A tab after the marker can take up the change, leaving the text where it
  // was and its contents reading from the same column: not code past the
  // marker, nor an empty item, which both read from the marker's end.
  const widenedEnd = markEnd + width - digits.length;
  const textStays = textStart(widened, widenedEnd) === textStart(line.text, markEnd);
  if (textStays && textColumn(widened, widenedEnd) === textColumn(line.text, markEnd)) return true;
  const afterMarker = line.text.slice(markEnd);
  if (contentEnd(item) > line.to || /^[ ]*\t/.test(afterMarker)) return false;
  const next = nextTextColumn(state, line.number);
  return next === null || next < columns(state.sliceDoc(line.from, mark)) + width + 2;
}

/** The column of the first character past the spaces after a marker
 *  ending at `markEnd`. */
function textStart(text: string, markEnd: number): number {
  return countColumn(text, TAB, markEnd + /^[ \t]*/.exec(text.slice(markEnd))![0].length);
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
 *  its marker and its further `lines` moved. */
export function renumbered(state: EditorState, items: Iterable<{ item: ItemNode; number: number; pad?: number; lines?: readonly ChangeSpec[]; first?: ItemNode | null }>): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  for (const { item, number, pad = 0, lines = [], first = firstItemOf(item) } of items) {
    const mark = markOf(item);
    const digits = NUMBER.exec(state.sliceDoc(mark, state.doc.lineAt(mark).to))?.[0] ?? "";
    const written = writtenNumber(state, item, number, first);
    if (digits === written) continue;
    changes.push({ from: mark, to: mark + digits.length, insert: written });
    if (pad > 0) changes.push({ from: mark + digits.length + 1, insert: " ".repeat(pad) });
    changes.push(...lines);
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
