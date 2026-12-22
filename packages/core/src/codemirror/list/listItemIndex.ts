import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";

import type { NodeLike } from "../core/paint";

/** How many items come before each item, by the item's start. */
type ItemsBefore = Map<number, number>;

// One entry per syntax tree: a new tree is a new document, and the entry
// goes with it.
const countsByTree = new WeakMap<object, ItemsBefore>();

function countsFor(state: EditorState): ItemsBefore {
  const tree = syntaxTree(state);
  let counts = countsByTree.get(tree);
  if (!counts) countsByTree.set(tree, (counts = new Map()));
  return counts;
}

/** The number of items before `item` in its list. The walk back through the
 *  siblings stops at the nearest item whose count is known, and records the
 *  count of each item it passes. An item near the head of the list costs its
 *  distance from the head, and drawing the items of a list in order costs a
 *  step each. */
export function itemsBefore(state: EditorState, item: NodeLike): number {
  const counts = countsFor(state);
  const walked: number[] = [];
  let before = 0;
  for (let sibling = item.prevSibling; sibling; sibling = sibling.prevSibling) {
    if (sibling.name !== "ListItem") continue;
    const known = counts.get(sibling.from);
    if (known !== undefined) {
      before = known + 1;
      break;
    }
    walked.push(sibling.from);
  }
  // `walked` runs from the nearest sibling back, so its last entry is the
  // item after the known one.
  const total = before + walked.length;
  walked.forEach((from, index) => counts.set(from, total - 1 - index));
  counts.set(item.from, total);
  return total;
}
