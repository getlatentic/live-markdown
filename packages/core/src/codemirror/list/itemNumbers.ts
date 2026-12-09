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
interface ItemNode {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly parent: ItemNode | null;
  readonly firstChild: ItemNode | null;
  readonly prevSibling: ItemNode | null;
  readonly nextSibling: ItemNode | null;
}

/** The number an ordered item's marker carries, or null for a bullet. */
export function itemNumber(state: EditorState, item: { readonly from: number; readonly to: number }): number | null {
  const digits = NUMBER.exec(state.sliceDoc(item.from, item.to))?.[0];
  return digits ? Number.parseInt(digits, 10) : null;
}

/** The ordered item whose marker starts at `pos`, if one does. */
function orderedItemAt(tree: Tree, pos: number): ItemNode | null {
  for (let node: ItemNode | null = tree.resolveInner(pos, 1); node; node = node.parent) {
    if (node.name === "ListItem") return node.from === pos && node.parent?.name === "OrderedList" ? node : null;
  }
  return null;
}

/**
 * Number each item at `markers` after the item before it in its list, and
 * move up the items below it while each has a number no higher than the
 * one before it. In a list whose first numbers repeat, as one written all
 * `1.`, an item under a repeated number takes it, and only an exact repeat
 * below moves up. An item that
 * starts its list keeps its number, and so does one in a list `tree` has
 * not parsed to its end, or one whose new width would change the lines
 * around it (`canCarry`), which ends the walk. Later items see the numbers
 * earlier ones were given, so changes never overlap.
 */
export function numberAfterPrevious(state: EditorState, tree: Tree, markers: readonly number[]): ChangeSpec[] {
  const given = new Map<number, { item: ItemNode; number: number }>();
  const current = (item: ItemNode) => given.get(item.from)?.number ?? itemNumber(state, item);
  const repeating = new Map<number, boolean>();
  const moved = new Set(markers);
  for (const pos of markers) {
    const item = orderedItemAt(tree, pos);
    if (!item?.parent || !listClosed(state, tree, pos)) continue;
    const list = item.parent;
    if (!repeating.has(list.from)) repeating.set(list.from, numbersRepeat(state, list, moved));
    const before = item.prevSibling ? current(item.prevSibling) : null;
    const twoBack = item.prevSibling?.prevSibling ? current(item.prevSibling.prevSibling) : before;
    const step = repeating.get(list.from) && twoBack === before ? 0 : 1;
    let number = before === null ? current(item) : before + step;
    if (number === null || number > MAX_NUMBER || !canCarry(state, item, number)) continue;
    given.set(item.from, { item, number });
    for (let next = item.nextSibling; step > 0 && next && number < MAX_NUMBER; next = next.nextSibling) {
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
    if (item.name === "ListItem" && !moved.has(item.from)) numbers.push(itemNumber(state, item));
  }
  return numbers.length === 2 && numbers[0] === numbers[1];
}

/** The nearest list `node` is in, itself included. */
function listOf(node: ItemNode | null): ItemNode | null {
  for (; node; node = node.parent) if (node.name === "OrderedList" || node.name === "BulletList") return node;
  return null;
}

/**
 * The parse has the whole of the list of the item at `pos`: the list or a
 * block it is in has a block after it, or the parse reached the end. A
 * stopped parse ends the blocks it is in where it stopped, so nothing less
 * shows a list's end.
 */
export function listClosed(state: EditorState, tree: Tree, pos: number): boolean {
  if (tree.length >= state.doc.length) return true;
  for (let node = listOf(tree.resolveInner(pos, 1)); node && node.name !== "Document"; node = node.parent) if (node.nextSibling) return true;
  return false;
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
function canCarry(state: EditorState, item: ItemNode, number: number): boolean {
  const line = state.doc.lineAt(item.from);
  const digits = NUMBER.exec(state.sliceDoc(item.from, line.to))?.[0] ?? "";
  const width = String(number).length;
  if (width === digits.length) return true;
  const afterMarker = state.sliceDoc(item.from + digits.length + 1, line.to);
  if (item.to > line.to || /^[ ]*\t/.test(afterMarker)) return false;
  const text = columns(state.sliceDoc(line.from, item.from)) + width + 2;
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
    const digits = NUMBER.exec(state.sliceDoc(item.from, state.doc.lineAt(item.from).to))?.[0] ?? "";
    if (digits !== String(number)) changes.push({ from: item.from, to: item.from + digits.length, insert: String(number) });
  }
  return changes;
}
