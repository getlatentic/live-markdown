/**
 * The numbers of the items a Tab leaves behind in their list, which count
 * on from the item before the ones it indents.
 */

import type { EditorState } from "@codemirror/state";

import { type ItemNode, itemAfter, itemNumber } from "./itemNumbers";

/** The markers of the ordered items that follow indented items in their
 *  list and stay: they count on from the item before the indented ones.
 *  A list whose every item is indented leaves the lists either side to
 *  join, and the one after counts on. In a list that repeats one number,
 *  they keep it. */
export function itemsLeftAfter(state: EditorState, indented: readonly ItemNode[]): number[] {
  const moved = new Set(indented.map((item) => item.from));
  const markers: number[] = [];
  // Each list is read once: whether all its items moved.
  const seen = new Set<number>();
  for (const item of indented) {
    if (item.parent?.name === "OrderedList") markers.push(...countingOn(state, item, itemAfter(item), moved));
    const list = item.parent;
    if (!list || seen.has(list.from)) continue;
    seen.add(list.from);
    if (listItems(list).some((other) => !moved.has(other.from))) continue;
    const after = listAfter(list);
    if (after) markers.push(...countingOn(state, null, after.firstChild, moved));
  }
  return markers;
}

/** The markers of `first` and the items after it that count on from
 *  `before`, each one more than the one before it, up to a moved item. */
function countingOn(state: EditorState, before: ItemNode | null, first: ItemNode | null, moved: ReadonlySet<number>): number[] {
  const markers: number[] = [];
  let last = before;
  for (let next = first; next && !moved.has(next.from); next = itemAfter(next)) {
    const mark = next.getChild("ListMark");
    const number = itemNumber(state, next);
    if (next.name !== "ListItem" || !mark || (last && (number === null || number !== (itemNumber(state, last) ?? NaN) + 1))) break;
    markers.push(mark.from);
    last = next;
  }
  return markers;
}

function listItems(list: ItemNode): ItemNode[] {
  const items: ItemNode[] = [];
  for (let child = list.firstChild; child; child = child.nextSibling) if (child.name === "ListItem") items.push(child);
  return items;
}

/** The ordered list directly after `list`, past its quote's marks. */
function listAfter(list: ItemNode): ItemNode | null {
  let next = list.nextSibling;
  while (next && next.name === "QuoteMark") next = next.nextSibling;
  return next?.name === "OrderedList" ? next : null;
}
