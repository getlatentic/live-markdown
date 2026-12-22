/**
 * The ordered items in a stretch of a parsed note, read in one pass over
 * its tree. A lookup by position scans the children of each node
 * it passes, so a lookup per line in an item with thousands of paragraphs
 * would take time in the square of its length.
 */
import { type EditorState } from "@codemirror/state";
import { treeAt } from "../core/treeAt";
import { type ItemNode } from "./itemNumbers";

export interface ItemScan {
  /** The ordered items, by where their markers start, in document order. */
  readonly items: ReadonlyMap<number, ItemNode>;
}

/** The ordered items whose markers start in `from`..`to`; none in code. */
export function scanItems(state: EditorState, from: number, to: number): ItemScan {
  const items = new Map<number, ItemNode>();
  treeAt(state, to).iterate({
    from,
    to,
    enter: (node) => {
      if (node.name === "CodeBlock" || node.name === "FencedCode") return false;
      if (node.name !== "ListMark" || node.from < from) return undefined;
      const item = node.node.parent as ItemNode | null;
      if (item?.name === "ListItem" && item.parent?.name === "OrderedList") items.set(node.from, item);
      return undefined;
    },
  });
  return { items };
}
