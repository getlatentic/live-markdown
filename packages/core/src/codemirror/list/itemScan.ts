/**
 * The ordered items and the code in a stretch of a parsed note, read in one
 * pass over its tree. A lookup by position scans the children of each node
 * it passes, so a lookup per line in an item with thousands of paragraphs
 * would take time in the square of its length.
 */
import { type EditorState } from "@codemirror/state";
import { treeAt } from "../core/treeAt";
import { type ItemNode } from "./itemNumbers";

export interface ItemScan {
  /** The ordered items, by where their markers start, in document order. */
  readonly items: ReadonlyMap<number, ItemNode>;
  /** Code blocks, as pairs of from and to, in document order. */
  readonly code: readonly number[];
}

/** The ordered items whose markers start in `from`..`to`, and the code
 *  blocks that reach into it. */
export function scanItems(state: EditorState, from: number, to: number): ItemScan {
  const items = new Map<number, ItemNode>();
  const code: number[] = [];
  treeAt(state, to).iterate({
    from,
    to,
    enter: (node) => {
      if (node.name === "CodeBlock" || node.name === "FencedCode") {
        code.push(node.from, node.to);
        return false;
      }
      if (node.name !== "ListMark" || node.from < from) return undefined;
      const item = node.node.parent as ItemNode | null;
      if (item?.name === "ListItem" && item.parent?.name === "OrderedList") items.set(node.from, item);
      return undefined;
    },
  });
  return { items, code };
}

/** Whether `pos` stands in one of `scan`'s code blocks. */
export function inCode(scan: ItemScan, pos: number): boolean {
  let low = 0;
  let high = scan.code.length / 2;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (scan.code[middle * 2 + 1] < pos) low = middle + 1;
    else high = middle;
  }
  return low < scan.code.length / 2 && scan.code[low * 2] <= pos;
}
