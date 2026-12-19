/**
 * The parts of a list item's syntax node the list commands read, and the
 * columns its marker stands at.
 */

import { countColumn, type EditorState } from "@codemirror/state";

import type { ItemNode } from "./itemNumbers";
import { TAB } from "./itemLines";

/** The parts of a syntax node the list commands read. */
export type NodeLike = ItemNode & {
  readonly parent: NodeLike | null;
  readonly prevSibling: NodeLike | null;
  readonly lastChild: NodeLike | null;
  getChild(type: string): NodeLike | null;
};

/** The column `pos` stands at on its line. */
export function columnAt(state: EditorState, pos: number): number {
  const line = state.doc.lineAt(pos);
  return countColumn(line.text, TAB, pos - line.from);
}

/** The column of an item's marker on its line. */
export function markColumn(state: EditorState, item: NodeLike): number {
  return columnAt(state, item.getChild("ListMark")?.from ?? item.from);
}

/** The item this one's list is nested in, or null at the top level. */
export function parentItem(node: NodeLike): NodeLike | null {
  const outer = node.parent?.parent ?? null;
  return outer?.name === "ListItem" ? outer : null;
}

/** 1 where the last quote mark in front of the marker at `markFrom` is a
 *  `>` it writes a space after: a quote's content starts past that space,
 *  which a quote line may omit. */
export function quoteSpace(state: EditorState, markFrom: number): number {
  const line = state.doc.lineAt(markFrom);
  const before = line.text.slice(0, markFrom - line.from);
  const quote = before.lastIndexOf(">");
  return quote >= 0 && /[ \t]/.test(before[quote + 1] ?? "") ? 1 : 0;
}
