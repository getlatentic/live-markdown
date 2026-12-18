/**
 * The numbers of the items an outdent leaves behind it, and of a list that
 * comes to follow the item it moves.
 */

import { type ChangeSpec, countColumn, type EditorState } from "@codemirror/state";

import { paragraphContainerAbove } from "../core/lineStructure";
import { canCarry, firstItemOf, type ItemNode, itemAfter, itemMarkedAt, itemNumber, lastPart, markColumn, markOf, NUMBER, padFor, renumbered, roomFor, writtenNumber } from "./itemNumbers";
import { shiftItemLines, TAB, textColumn } from "./itemLines";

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
  // Right after the item's text, a list starting past 1 would read as text:
  // its own, or its parent's, which the move puts under it.
  const above = next && paragraphContainerAbove(state, state.doc.lineAt(markOf(next)))?.from;
  const parent = item.parent?.parent;
  const afterText = next && (!staysList || above === item.from || (parent?.name === "ListItem" && above === parent.from && next.from === parentsNext(item)?.from));
  if (afterText) return { before: 0, joined: false };
  const list = next?.parent ?? item.parent;
  return { before: list ? numberBeforeList(state, list) : null, joined: false };
}

/** The ordered item after the item `item`'s list stands in, which an
 *  outdent of `item` can leave under its text. */
function parentsNext(item: ItemNode): ItemNode | null {
  const parent = item.parent?.parent ?? null;
  const next = parent?.name === "ListItem" ? itemAfter(parent) : null;
  return next?.parent?.name === "OrderedList" ? next : null;
}

/** One before the number `list` starts at. */
function numberBeforeList(state: EditorState, list: ItemNode): number | null {
  let first = list.firstChild;
  while (first && first.name !== "ListItem") first = first.nextSibling;
  const start = first && itemNumber(state, first);
  return start === null ? null : start - 1;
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
 * list right after it is left behind too, moved in by `laterShift` with
 * its parent's later content, and else the item after its parent, where
 * it falls under the moved item's text. Inside a moved item they count
 * on as `numberBeforeRest` says, or from 1 right under its text, as
 * `countOn` numbers them; a list that repeats one number keeps repeating
 * it unless it joins the item's sub-list. Beside it they are its siblings,
 * which the numbering after the move counts on. The changes, and the
 * markers of the items they number; `blocked` where a list the move puts
 * right after an item's text cannot start at 1, and the key does nothing.
 */
export function numbersLeftBehind(state: EditorState, items: readonly { node: ItemNode; textColumn: number; shift?: number; restShift?: number; laterShift?: number }[]): { changes: ChangeSpec[]; marks: number[] } | "blocked" {
  const moved = new Set(items.map(({ node }) => markOf(node)));
  const given = new Map<number, Numbered>();
  for (const { node: item, textColumn, shift = 0, restShift = 0, laterShift = 0 } of items) {
    const after = itemAfter(item);
    const next = after ?? firstOfListAfter(item.parent) ?? parentsNext(item);
    if (!next || moved.has(markOf(next)) || markColumn(state, next) + (after ? restShift : laterShift) < textColumn || endsBefore(state, item, markOf(next))) continue;
    const { before, joined } = restStart(state, item, next, { contentColumn: textColumn, shift }, (node) => itemNumber(state, node), 0);
    if (before === null) continue;
    // Joining a sub-list that repeats, they repeat its last number.
    // They join the moved item's sub-list, or start a list of their own.
    const listFirst = joined ? firstItemOf(lastPart(lastPart(item)!)!) : next;
    const repeats = joined && repeatsFrom(state, listFirst);
    const way = repeats ? "repeat" : joined ? "count" : "keep";
    const numbered = countOn(state, next, repeats ? before - 1 : before, way, listFirst, moved, given, after ? restShift : laterShift, textColumn);
    // Right after the moved item's text a list starting past 1 reads as
    // that text: where its numbers cannot be written, the item stays.
    if (!numbered && before === 0 && !joined) return "blocked";
  }
  return { changes: renumbered(state, given.values()), marks: [...given.keys()] };
}

/**
 * The further lines of each renumbered item moved to its text. The move
 * put them under its text as its old number left it, in `placed`; its new
 * number, in `numbered`, can leave its text at another column, past a tab
 * after the marker or where no spaces could keep it. Each item is given by
 * its marker in both.
 */
export function furtherLinesUnderText(placed: EditorState, numbered: EditorState, items: readonly { placedMark: number; numberedMark: number }[]): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  for (const { placedMark, numberedMark } of items) {
    const was = textColumnAt(placed, placedMark);
    const item = itemMarkedAt(numbered, numberedMark);
    if (!item) continue;
    const line = numbered.doc.lineAt(numberedMark);
    const moved = { node: item, line, markFrom: numberedMark, textColumn: was };
    changes.push(...shiftItemLines(numbered, moved, textColumnAt(numbered, numberedMark) - was));
  }
  return changes;
}

/** The column the text of the ordered item marked at `mark` starts at. */
function textColumnAt(state: EditorState, mark: number): number {
  const line = state.doc.lineAt(mark);
  const digits = NUMBER.exec(state.sliceDoc(mark, line.to))?.[0] ?? "";
  return textColumn(line.text, mark + digits.length + 1 - line.from);
}

/** An item's new number, the spaces after it that keep its text, and the
 *  first item of the list it ends up in, whose width it writes. */
type Numbered = { item: ItemNode; number: number; pad: number; lines?: readonly ChangeSpec[]; first?: ItemNode | null };

/** How the items after the first are numbered: each on from the one
 *  before, or repeating it, as items joining a list that counts or
 *  repeats; or each in its old relation to the item before it. */
type Way = "count" | "repeat" | "keep";

/**
 * Number `first` `before + 1`, and the ordered items after it the `way`
 * they go. It stops at a moved item, at one that neither counted on nor
 * repeated, which keeps its number, and where an item cannot take its
 * number: with its width, or narrower with spaces in place of the dropped
 * digits, keeping its padding where its line moves by `shift`.
 * Items that keep their relations stop at one whose number stays: the
 * rest keep theirs. It stops at an item that stands left of `contentColumn`,
 * outside the list the others are in. False where it stopped at an item that
 * could not take its number.
 */
function countOn(state: EditorState, first: ItemNode, before: number, way: Way, listFirst: ItemNode | null, moved: ReadonlySet<number>, given: Map<number, Numbered>, shift = 0, contentColumn = 0): boolean {
  let number = before + 1;
  let previous: number | null = null;
  for (let next: ItemNode | null = first; next && !moved.has(markOf(next)); next = itemAfter(next)) {
    // An item left in the list the moved one came from is not in the list that stands in its text.
    if (next !== first && markColumn(state, next) + shift < contentColumn) return true;
    const own = itemNumber(state, next);
    if (own === null || (previous !== null && own !== previous && own !== previous + 1)) return true;
    if (previous !== null && (way === "count" || (way === "keep" && own === previous + 1))) number += 1;
    if (number === own && way === "keep") return true;
    const written = writtenNumber(state, next, number, listFirst);
    // A wider number moves its item's text, and its further lines with it.
    const room = widens(state, next, written) ? roomFor(state, next, number, listFirst) : canCarry(state, next, number, listFirst) ? { pad: 0, lines: [] } : toPad(state, next, written);
    if (room === null || !gapStaysPadding(state, next, written, room.pad, shift)) return false;
    given.set(markOf(next), { item: next, number, pad: room.pad, lines: room.lines, first: listFirst });
    previous = own;
  }
  return true;
}

/** `written` is wider than the number `item` has. */
const widens = (state: EditorState, item: ItemNode, written: string): boolean => written.length > (NUMBER.exec(state.sliceDoc(markOf(item), markOf(item) + 11))?.[0].length ?? 0);

/** The spaces that keep the text of `item` where it is with the narrower `written` number. */
function toPad(state: EditorState, item: ItemNode, written: string): { pad: number; lines: ChangeSpec[] } | null {
  const pad = padFor(state, markOf(item), written);
  return pad === null ? null : { pad, lines: [] };
}

/** The space after `item`'s marker, with `pad` more, stays the marker's
 *  padding once its number is `written` and its line moved by `shift`:
 *  four columns at most, past which its text would be code. A tab there
 *  spans the columns its new place gives it. */
function gapStaysPadding(state: EditorState, item: ItemNode, written: string, pad: number, shift: number): boolean {
  const mark = markOf(item);
  const line = state.doc.lineAt(mark);
  const rest = state.sliceDoc(mark, line.to);
  const marker = /^\d*[.)]/.exec(rest)?.[0] ?? "";
  const gap = /^[ \t]*/.exec(rest.slice(marker.length))![0];
  if (gap.length === rest.length - marker.length) return true;
  const markEnd = countColumn(line.text, TAB, mark - line.from) + shift + written.length + 1;
  return countColumn(" ".repeat(markEnd + pad) + gap, TAB) - markEnd <= 4;
}

/** `item` holds only its marker and an empty line stands between it and
 *  `pos`: an empty item ends there, so nothing from there stands in it. */
export function endsBefore(state: EditorState, item: ItemNode, pos: number): boolean {
  const empty = item.firstChild?.nextSibling == null;
  return empty && state.doc.lineAt(pos).number > state.doc.lineAt(markOf(item)).number + 1;
}

/** `first` and the item after it share a number. */
function repeatsFrom(state: EditorState, first: ItemNode | null): boolean {
  const second = first && itemAfter(first);
  return second !== null && itemNumber(state, second) === itemNumber(state, first!);
}

/** The numbers of `first`, the first item of a list that now follows
 *  `before`, and of the items after it. The first takes the way of the
 *  list it joins, repeating or counting on as that list's first two items
 *  do; where `before` is that list's only item, the way its own list
 *  opened. The rest keep their relation to the item before them. */
export function numbersJoiningAfter(state: EditorState, first: ItemNode, before: ItemNode): ChangeSpec[] {
  const number = itemNumber(state, before);
  if (number === null) return [];
  const opening = firstItemOf(before);
  const joinsWay = opening !== null && opening.from !== before.from;
  const repeats = joinsWay ? repeatsFrom(state, opening) : repeatsFrom(state, first);
  const given = new Map<number, Numbered>();
  countOn(state, first, repeats ? number - 1 : number, "keep", firstItemOf(first), new Set(), given);
  return renumbered(state, given.values());
}
