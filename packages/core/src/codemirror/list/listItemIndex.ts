import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";

import type { NodeLike } from "../core/paint";

/** Where each list's items start, by the list's own position. */
type ItemStarts = Map<number, readonly number[]>;

// One entry per syntax tree: a new tree is a new document, and the entry
// goes with it.
const startsByTree = new WeakMap<object, ItemStarts>();

function itemStarts(list: NodeLike): number[] {
  const starts: number[] = [];
  for (let item = list.firstChild; item; item = item.nextSibling) {
    if (item.name === "ListItem") starts.push(item.from);
  }
  return starts;
}

/** The number of items before `item` in its list. The first request for a
 *  list reads all its items; every later one for the same tree is a binary
 *  search, so an item costs the same wherever it stands. */
export function itemsBefore(state: EditorState, item: NodeLike): number {
  const list = item.parent;
  if (!list) return 0;
  const tree = syntaxTree(state);
  let lists = startsByTree.get(tree);
  if (!lists) startsByTree.set(tree, (lists = new Map()));
  let starts = lists.get(list.from);
  if (!starts) lists.set(list.from, (starts = itemStarts(list)));
  return indexOf(starts, item.from);
}

function indexOf(sorted: readonly number[], value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (sorted[middle] < value) low = middle + 1;
    else high = middle;
  }
  return low;
}
