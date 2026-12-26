/**
 * The numbers of a region's ordered lists after an edit (spec §8.2e), read
 * against the lists as they stood before it:
 *
 * - An item that counted on from the item before it counts on from the
 *   item before it now, and in a list written `1. 1. 1.`, one that
 *   repeated the number of an item from before repeats it now.
 *   Any other item keeps its number.
 * - An item that was first in its list, or followed the item before it
 *   into another list, takes that list's way: counting on, or repeating
 *   one number as `1. 1. 1.` does. A new item counts on.
 * - A list whose first items went starts where it started.
 * - A list the edit puts right under paragraph text starts at 1: GitHub
 *   reads any other number there as more of the text, and an empty item
 *   too, so the empty items it starts with take 1 as well.
 */

import { digitsOf, MAX_DIGITS, MAX_PADDING, numberLike } from "./markers";
import type { Item, List, Region } from "./model";

/** An item as it stood before an edit. */
export interface Was {
  item: Item;
  /** Its list then, and its place in it. */
  list: List;
  index: number;
  /** It counted on from the item before it. */
  countedOn: boolean;
  /** It repeated the number of the item before it. */
  repeated: boolean;
  /** It started its list right under paragraph text. */
  underText: boolean;
}

function numberOf(item: Item): number | null {
  const digits = digitsOf(item.marker);
  return digits === null ? null : Number(digits);
}

/** Each item of `region` by where its marker stands. */
export function snapshot(region: Region): Map<number, Was> {
  const was = new Map<number, Was>();
  const under = startsUnderText(region);
  for (const list of listsOf(region)) {
    list.items.forEach((item, i) => {
      if (item.markAt === null) return;
      const number = numberOf(item);
      const previous = i > 0 ? numberOf(list.items[i - 1]) : null;
      const known = number !== null && previous !== null;
      // A list that starts above the region has items before its first here.
      const index = i + (list.startsBefore ? 1 : 0);
      was.set(item.markAt, { item, list, index, countedOn: known && number === previous + 1, repeated: known && number === previous, underText: under.has(item) });
    });
  }
  return was;
}

/** Number each ordered list of `region`. `wasOf` finds how an item stood
 *  before; `kept` says whether an item from before is still an item. Null
 *  when done; otherwise the side the region must grow on, where a list's
 *  numbers depend on items above it or change items past it. With
 *  `keepsCounted`, an item that already counts on from a new one before it
 *  keeps its number, and other new ones above a list take its start. */
export function renumber(region: Region, wasOf: (item: Item) => Was | undefined, kept: (item: Item) => boolean, keepsCounted = false): "above" | "below" | null {
  const lined = itemsWithFurtherLines(region);
  const under = startsUnderText(region);
  for (const list of listsOf(region)) {
    if (!list.ordered) continue;
    if (list.startsBefore && !continuesFromAbove(wasOf(list.items[0]))) return "above";
    const fromOne = under.has(list.items[0]) && !wasOf(list.items[0])?.underText;
    const changed = countOn(list, wasOf, kept, lined, fromOne ? openingItems(list, region) : new Set(), keepsCounted);
    // The items past the region count on from the ones it changed; in a
    // list written with one number, they repeat it as before.
    const pastRepeats = repeatsThroughout(list) && !joinsLists(list, wasOf);
    if (changed && !pastRepeats && list.endsAfter) return "below";
  }
  return null;
}

/** Number `list` against how its items stood, its `opening` items at 1.
 *  Whether the number of an item from before changed. */
function countOn(list: List, wasOf: (item: Item) => Was | undefined, kept: (item: Item) => boolean, lined: Set<Item>, opening: ReadonlySet<Item>, keepsCounted: boolean): boolean {
  // The list as it stood: a new item ahead of its items has no past.
  const first = list.items.map(wasOf).find((was) => was !== undefined)?.list;
  const repeats = first?.opensRepeating ?? false;
  let changed = false;
  for (const [index, item] of list.items.entries()) {
    const was = wasOf(item);
    const previous = list.items[index - 1];
    if (keepsCounted && index > 0 && was !== undefined && wasOf(previous) === undefined && numberOf(item) === (numberOf(previous) ?? NaN) + 1) continue;
    const number = opening.has(item) ? 1 : index === 0 ? (startNumber(was, kept) ?? (keepsCounted ? startAbove(list, wasOf) : null)) : was === undefined ? newNumber(previous, repeats) : nextNumber(previous, was, first, repeats, wasOf(previous));
    // A new item's own number moves no number past the region.
    if (number !== null && setNumber(item, number, lined.has(item), spellingOf(list)) && was !== undefined) changed = true;
  }
  return changed;
}

/** The item was the first in the region of a list that starts above it,
 *  so the items above it, which the edit does not reach, still lead to it. */
function continuesFromAbove(was: Was | undefined): boolean {
  return was !== undefined && was.list.startsBefore && was.list.items[0] === was.item;
}

/** The items of a list under paragraph text that take 1: its empty items
 *  up to the first with text, and that one, which starts the list. */
function openingItems(list: List, region: Region): Set<Item> {
  const empty = emptyItems(region);
  const opening = new Set<Item>();
  for (const item of list.items) {
    opening.add(item);
    if (!empty.has(item)) break;
  }
  return opening;
}

/** The first items of lists that stand right under paragraph text in the
 *  same block, or under empty items GitHub reads as more of that text. */
function startsUnderText(region: Region): Set<Item> {
  return readUnderText(region).under;
}

/** Whether the numbers of items past the region change with the edit from
 *  `before` to `after`, though none in it does: a list that goes on past it
 *  lost items in it or took another's, or a list past it now starts under
 *  paragraph text. */
export function numbersPastChange(before: Region, after: Region, wasOf: (item: Item) => Was | undefined, kept: (item: Item) => boolean): boolean {
  if (readUnderText(before).textAtEnd !== readUnderText(after).textAtEnd) return true;
  // A list written with one number repeats it past the region as before.
  const goesOn = (list: List) => list.ordered && list.endsAfter;
  if (listsOf(before).some((list) => goesOn(list) && !list.items.every(kept) && !repeatsThroughout(list))) return true;
  // Items from several lists before in one list now, or a new one last in
  // the region, after which the items past it count.
  const endsNew = (list: List) => wasOf(list.items[list.items.length - 1]) === undefined;
  return listsOf(after).some((list) => goesOn(list) && (joinsLists(list, wasOf) || (endsNew(list) && !list.opensRepeating)));
}

function readUnderText(region: Region): { under: Set<Item>; textAtEnd: boolean } {
  const under = new Set<Item>();
  let textAbove = false;
  region.lines.forEach((line, i) => {
    const above = region.lines[i - 1];
    let continuesText = false;
    for (const mark of line.marks) {
      const parents = line.containers.slice(0, line.containers.indexOf(mark));
      const inBlock = above !== undefined && above.containers.length >= parents.length && parents.every((container, depth) => above.containers[depth] === container);
      const besideText = inBlock && (above.leaf === "Paragraph" ? above.containers.length === parents.length : textAbove);
      if (!besideText) continue;
      if (!mark.list.startsBefore && mark.list.items[0] === mark) under.add(mark);
      continuesText = line.leaf === "blank";
    }
    textAbove = continuesText;
  });
  return { under, textAtEnd: textAbove };
}

function emptyItems(region: Region): Set<Item> {
  const empty = new Set<Item>();
  for (const line of region.lines) if (line.leaf === "blank") for (const mark of line.marks) empty.add(mark);
  return empty;
}

/** A first item whose list's first items all went takes the list's start. */
function startNumber(was: Was | undefined, kept: (item: Item) => boolean): number | null {
  if (!was || was.index === 0 || was.list.startsBefore) return null;
  const before = was.list.items.slice(0, was.index);
  return before.some(kept) ? null : numberOf(before[0]);
}

/** New items put above the first of a list take its start; null where they
 *  lead up to it already. */
function startAbove(list: List, wasOf: (item: Item) => Was | undefined): number | null {
  const added = list.items.findIndex((item) => wasOf(item) !== undefined);
  const was = added > 0 ? wasOf(list.items[added])! : null;
  if (!was || was.index > 0) return null;
  const start = numberOf(was.item);
  const own = numberOf(list.items[0]);
  return own === null || start === null || own + added === start ? null : start;
}

/** `list` opens with a repeated number and repeats it throughout the
 *  region: its items past the region repeat it as before. */
function repeatsThroughout(list: List): boolean {
  return list.opensRepeating && new Set(list.items.map(numberOf)).size === 1;
}

/** Items of `list` stood in more than one list before. */
function joinsLists(list: List, wasOf: (item: Item) => Was | undefined): boolean {
  return new Set(list.items.map((item) => wasOf(item)?.list).filter((was) => was !== undefined)).size > 1;
}

/** A new item repeats the number before it in a list that opens with a
 *  repeated number, as `1. 1.`, and otherwise counts on. */
function newNumber(previous: Item, repeats: boolean): number | null {
  const counted = numberOf(previous);
  if (counted === null) return null;
  return repeats ? counted : counted + 1;
}

/** An item from before keeps how it stood to the item before it: it counts
 *  on from it, or repeats the number of the item that still stands before
 *  it, or of a new one there. One that joined the list, or became its
 *  second, takes the list's way. */
function nextNumber(previous: Item, was: Was, first: List | undefined, repeats: boolean, previousWas: Was | undefined): number | null {
  const counted = numberOf(previous);
  if (counted === null) return null;
  if (was.list === first && was.countedOn) return counted + 1;
  const stillBefore = previousWas === undefined || (previousWas.list === was.list && previousWas.index === was.index - 1);
  if (was.list === first && was.repeated && stillBefore) return counted;
  const previousKept = previousWas !== undefined;
  const repeatsKept = was.list === first && was.repeated && previousKept;
  const takesListsWay = was.index === 0 || (was.list !== first && (was.countedOn || was.repeated));
  if (!repeatsKept && !takesListsWay) return null;
  if (repeatsKept && repeats) return counted;
  if (!takesListsWay) return null;
  return repeats ? counted : counted + 1;
}

/** A number of another width moves the item's text. An item with further
 *  lines keeps its text's column where the spaces after the marker can take
 *  up the difference, in the list's width or else the number's own; where
 *  neither can, its text and further lines move. Whether it changed. */
function setNumber(item: Item, number: number, hasFurtherLines: boolean, spelling: string): boolean {
  const old = digitsOf(item.marker)!;
  if (Number(old) === number || String(number).length > MAX_DIGITS) return false;
  const widths = [numberLike(number, spelling), String(number)];
  const kept = hasFurtherLines ? widths.find((digits) => paddingKeeping(item, old, digits) !== null) : undefined;
  if (kept !== undefined) item.padding = paddingKeeping(item, old, kept)!;
  item.marker = (kept ?? widths[0]) + item.marker.slice(old.length);
  return true;
}

/** The spaces after `item`'s marker that keep its text's column with
 *  `digits` in place of `old`, or null where none can. */
function paddingKeeping(item: Item, old: string, digits: string): number | null {
  const padding = item.padding - (digits.length - old.length);
  return padding < 1 || padding > MAX_PADDING ? null : padding;
}

/** How `list` writes its numbers: as its first item does, whose leading
 *  zeros the others take the width of. */
function spellingOf(list: List): string {
  return digitsOf(list.items[0].marker) ?? "";
}

function itemsWithFurtherLines(region: Region): Set<Item> {
  const lined = new Set<Item>();
  for (const line of region.lines) {
    if (line.text.trim() === "") continue;
    for (const container of line.containers) if (container.kind === "item" && !line.marks.has(container)) lined.add(container);
  }
  return lined;
}

function listsOf(region: Region): List[] {
  const lists = new Set<List>();
  for (const line of region.lines) for (const container of line.containers) if (container.kind === "item") lists.add(container.list);
  return [...lists];
}
