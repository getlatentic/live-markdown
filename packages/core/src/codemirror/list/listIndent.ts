/**
 * List indent / outdent on Tab / Shift-Tab.
 *
 * Tab nests the current list item one level under its preceding sibling;
 * Shift-Tab promotes it one level. The step is the *parent's marker width*
 * (3 columns under `1. `, 2 under `- `), never a fixed unit — that's what lets
 * CommonMark parse the result as a real sublist; a naive two-space indent
 * mis-nests ordered items. A freshly nested ordered item is renumbered to `1`
 * so its sublist renders from one (the decoration plugin renumbers the rest by
 * position).
 *
 * Items, their siblings and their parents come from the syntax tree, so a code
 * block inside an item, inline code at the caret, or a quote around the list
 * changes nothing about where an item sits. Spaces go in or out right before
 * the marker, after any quote prefix.
 *
 * Both commands are gated on the caret sitting in a list line, so anywhere else
 * — prose, a fenced code block — they return false and Tab keeps its normal
 * behaviour rather than hijacking focus or inserting a stray indent.
 */

import type { ChangeSpec, EditorState, Line } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";

import { lineStructure } from "../core/lineStructure";
import { treeAt } from "../core/treeAt";

type NodeLike = {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly parent: NodeLike | null;
  readonly prevSibling: NodeLike | null;
  readonly lastChild: NodeLike | null;
  getChild(type: string): NodeLike | null;
};

/** A list item starting on a line: its node, and where its marker stands. */
interface Item {
  node: NodeLike;
  line: Line;
  markFrom: number;
  ordered: boolean;
}

/** The list item `line` starts, or null when the line starts none (prose, a
 *  further line of an item, code). */
function itemOn(state: EditorState, line: Line): Item | null {
  const structure = lineStructure(state, line);
  if (structure.inCode || !structure.list) return null;
  const markFrom = structure.list.markFrom;
  for (let node: NodeLike | null = treeAt(state, markFrom).resolveInner(markFrom, 1) as unknown as NodeLike; node; node = node.parent) {
    // A top-level item's node can start at the line's indent, before its
    // marker: the item is the one whose marker this is.
    if (node.name === "ListItem" && node.getChild("ListMark")?.from === markFrom) {
      return { node, line, markFrom, ordered: structure.list.kind === "ordered" };
    }
  }
  return null;
}

/** The column where an item's content starts: its marker and one space. */
function contentColumn(state: EditorState, item: NodeLike): number {
  const to = item.getChild("ListMark")?.to ?? item.from;
  return to + 1 - state.doc.lineAt(to).from;
}

/** The column of an item's marker on its line. */
function markColumn(state: EditorState, item: NodeLike): number {
  const from = item.getChild("ListMark")?.from ?? item.from;
  return from - state.doc.lineAt(from).from;
}

const LISTS = new Set(["BulletList", "OrderedList"]);

/** The item to nest under: the previous item of the same list, or, for the
 *  first item of a list that directly follows another (`- one` then
 *  `1. two`), the last item of that list. */
function previousItem(node: NodeLike): NodeLike | null {
  for (let sibling = node.prevSibling; sibling; sibling = sibling.prevSibling) {
    if (sibling.name === "ListItem") return sibling;
  }
  const before = node.parent?.prevSibling ?? null;
  return before && LISTS.has(before.name) && before.lastChild?.name === "ListItem" ? before.lastChild : null;
}

/** The item this one's list is nested in, or null at the top level. */
function parentItem(node: NodeLike): NodeLike | null {
  const outer = node.parent?.parent ?? null;
  return outer?.name === "ListItem" ? outer : null;
}

function indentChange(state: EditorState, item: Item): ChangeSpec | null {
  const sibling = previousItem(item.node);
  if (!sibling) return null; // first item at its level — can't nest
  const column = item.markFrom - item.line.from;
  const target = contentColumn(state, sibling);
  if (target <= column) return null;
  const spaces = " ".repeat(target - column);
  if (!item.ordered) return { from: item.markFrom, insert: spaces };
  // Rewrite the indent and the leading number together so the new sublist
  // starts at `1`; the plugin renumbers any siblings by position.
  const digits = /^\d+/.exec(state.sliceDoc(item.markFrom, item.line.to))?.[0] ?? "";
  return { from: item.markFrom, to: item.markFrom + digits.length, insert: `${spaces}1` };
}

function outdentChange(state: EditorState, item: Item): ChangeSpec | null {
  const parent = parentItem(item.node);
  const column = item.markFrom - item.line.from;
  // Out of the parent item to its own marker's column; at the top level, back
  // to where the line's container (a quote, or the margin) starts.
  const quote = lineStructure(state, item.line).quote;
  const target = parent ? markColumn(state, parent) : quote ? quote.markTo - item.line.from : 0;
  if (target >= column) return null;
  const spacesFrom = item.markFrom - (column - target);
  const removable = state.sliceDoc(spacesFrom, item.markFrom);
  return removable.trim() === "" ? { from: spacesFrom, to: item.markFrom } : null;
}

function changeListIndent(view: EditorView, dir: "indent" | "outdent"): boolean {
  const { state } = view;
  const range = state.selection.main;
  if (!itemOn(state, state.doc.lineAt(range.from))) return false;

  const changes: ChangeSpec[] = [];
  const firstLine = state.doc.lineAt(range.from).number;
  const lastLine = state.doc.lineAt(range.to).number;
  for (let n = firstLine; n <= lastLine; n++) {
    const item = itemOn(state, state.doc.line(n));
    const change = item && (dir === "indent" ? indentChange(state, item) : outdentChange(state, item));
    if (change) changes.push(change);
  }
  // Still consume Tab inside a list when nothing moves (first item, or top-level
  // outdent), so it never drops a literal tab into the list.
  if (changes.length === 0) return true;

  view.dispatch({
    changes,
    scrollIntoView: true,
    userEvent: dir === "indent" ? "input.indent" : "delete.dedent",
  });
  return true;
}

export const indentListItem: Command = (view) => changeListIndent(view, "indent");
export const outdentListItem: Command = (view) => changeListIndent(view, "outdent");
