/**
 * The numbers of ordered list items, read from and written to the source.
 */

import type { syntaxTree } from "@codemirror/language";
import type { ChangeSpec, EditorState } from "@codemirror/state";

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
  readonly prevSibling: ItemNode | null;
  readonly nextSibling: ItemNode | null;
  getChild(type: string): ItemNode | null;
}

/** Where an item's marker starts. The item can start before it, at an
 *  indent its list does not share. */
export const markOf = (item: ItemNode): number => item.getChild("ListMark")?.from ?? item.from;

/** The item before `item` in its list. A quoted list holds the quote's
 *  marks between its items. */
function itemBefore(item: ItemNode): ItemNode | null {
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
export function canCarry(state: EditorState, item: ItemNode, number: number): boolean {
  const mark = markOf(item);
  const line = state.doc.lineAt(mark);
  const digits = NUMBER.exec(state.sliceDoc(mark, line.to))?.[0] ?? "";
  const width = String(number).length;
  if (width === digits.length) return true;
  const afterMarker = state.sliceDoc(mark + digits.length + 1, line.to);
  if (item.to > line.to || /^[ ]*\t/.test(afterMarker)) return false;
  const text = columns(state.sliceDoc(line.from, mark)) + width + 2;
  for (let n = line.number + 1; n <= state.doc.lines; n++) {
    const next = state.doc.line(n).text;
    if (next.trim() === "") continue;
    return columns(/^[ \t]*/.exec(next)![0]) < text;
  }
  return true;
}

/** The changes that give each item its number. */
function renumbered(state: EditorState, items: Iterable<{ item: ItemNode; number: number }>): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  for (const { item, number } of items) {
    const mark = markOf(item);
    const digits = NUMBER.exec(state.sliceDoc(mark, state.doc.lineAt(mark).to))?.[0] ?? "";
    if (digits !== String(number)) changes.push({ from: mark, to: mark + digits.length, insert: String(number) });
  }
  return changes;
}

/**
 * The numbers of the items an outdent leaves behind. They follow a moved
 * item at its old column, so they begin a list under it, numbered from the
 * start of the list they were in, as far as they counted up and while
 * their width can change. `moved` holds the moved items' markers.
 */
export function numbersLeftBehind(state: EditorState, items: readonly ItemNode[], moved: ReadonlySet<number>): ChangeSpec[] {
  const given = new Map<number, { item: ItemNode; number: number }>();
  for (const item of items) {
    const list = item.parent;
    let next = itemAfter(item);
    if (list?.name !== "OrderedList" || !next || moved.has(markOf(next))) continue;
    let first = list.firstChild;
    while (first && first.name !== "ListItem") first = first.nextSibling;
    const start = first && itemNumber(state, first);
    let counted = itemNumber(state, next);
    if (!first || start === null || counted === null) continue;
    let number = start;
    while (!moved.has(markOf(next)) && canCarry(state, next, number)) {
      given.set(markOf(next), { item: next, number });
      const after = itemAfter(next);
      if (!after || itemNumber(state, after) !== counted + 1) break;
      counted += 1;
      number += 1;
      next = after;
    }
  }
  return renumbered(state, given.values());
}
