/**
 * Backspace in front of an item's text (spec §8.2a, §8.2d): the marker
 * becomes indentation as wide as the item's text column, so the line stays
 * in the item above, or goes and leaves the line as text. The result
 * settles. A task's text that starts a block stays behind its box.
 */

import type { EditorState, Line } from "@codemirror/state";

import { treeAt } from "../core/treeAt";
import { startsBlock } from "../list/itemLines";
import { type Edited, settle } from "./settle";
import { inGrowingWindow } from "./window";

/** What the marker becomes: indentation, or nothing. */
export type Unmark = "indent" | "remove";

/** The marker and its space, without a task's box: the text lines up under the box. */
const MARKER = /^(?:[-*+]|\d+[.)])[ \t]?/;

/** Text that is code, or a link definition, where it starts a line. */
const LEAVES_TEXT = /^(?: {4}|\t| {0,3}\[[^\]]+\]:)/;

/** Null where the indented line would not stand in an item, or where the
 *  result would change how another line reads. */
export function backspaceAtItem(state: EditorState, line: Line, markFrom: number, markTo: number, unmark: Unmark): Edited | null {
  const mark = state.sliceDoc(markFrom, markTo);
  // A tab stays, so the text keeps its column.
  const insert = unmark === "indent" ? (MARKER.exec(mark)?.[0] ?? mark).replace(/[^\t]/g, " ") : "";
  // A task's text that starts a block, as `> a` or `# a`, is text only after its box.
  const text = state.sliceDoc(markTo, line.to);
  if (unmark === "remove" && /\[.\]/.test(mark) && text.trim() !== "" && (startsBlock(state, text) || LEAVES_TEXT.test(text))) return null;
  const edit = state.changes({ from: markFrom, to: markTo, insert });
  const caret = markFrom + insert.length;
  if (unmark === "indent" && !proseInItem(state.update({ changes: edit }).state, caret)) return null;
  const own = { first: line.number, last: line.number };
  const settled = inGrowingWindow(state, own, (window) => settle(state, edit, own, window));
  return settled ? { changes: settled.changes, caret: settled.then.mapPos(caret, 1) } : null;
}

/** `pos` is text inside a list item, not code. */
function proseInItem(state: EditorState, pos: number): boolean {
  let inItem = false;
  for (let node: { name: string; parent: unknown } | null = treeAt(state, pos).resolveInner(pos, 1); node; node = node.parent as typeof node) {
    if (node.name === "FencedCode" || node.name === "CodeBlock") return false;
    if (node.name === "ListItem") inItem = true;
  }
  return inItem;
}
