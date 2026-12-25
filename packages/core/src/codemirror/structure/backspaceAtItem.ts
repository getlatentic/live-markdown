/**
 * Backspace in front of an item's text (spec §8.2a, §8.2d): the marker
 * becomes indentation as wide as the item's text column, so the line stays
 * in the item above, or goes and leaves the line as text. The result
 * settles. A task's text that starts a block stays behind its box.
 */

import type { ChangeSet, EditorState, Line } from "@codemirror/state";

import { treeAt } from "../core/treeAt";
import { startsBlock } from "../list/itemLines";
import { itemWidth } from "./model";
import { printRegion } from "./print";
import { readSpan } from "./read";
import { type Edited, settle } from "./settle";
import { inGrowingWindow, isGrow, type Lines } from "./window";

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
  return inGrowingWindow(state, own, (window) => {
    const moved = unmark === "indent" ? intoItemAbove(state, line, text, window) : null;
    const settled = settle(state, moved ?? edit, own, window);
    if (settled === null || isGrow(settled)) return settled;
    const at = moved ? moved.mapPos(line.to, 1) - text.length : caret;
    return { changes: settled.changes, caret: settled.then.mapPos(at, 1) };
  });
}

/** The item's lines written in the item above it in its list, whose text is
 *  at another column. Null where the two are the same or there is none:
 *  only the marker changes. */
function intoItemAbove(state: EditorState, line: Line, text: string, window: Lines): ChangeSet | null {
  const region = readSpan(state, window.first, window.last);
  const { lines, firstLine } = region;
  const index = line.number - firstLine;
  const row = lines[index];
  const [item] = row.marks;
  if (row.marks.size !== 1 || lines.some((other) => other.containers.includes(item) && other.source?.includes("\t"))) return null;
  const depth = row.containers.indexOf(item);
  const above = lines.slice(0, index).reverse().find((other) => other.leaf !== "blank");
  const target = above?.containers[depth];
  if (target?.kind !== "item" || row.containers.slice(0, depth).some((outer, i) => above!.containers[i] !== outer)) return null;
  if (itemWidth(target) === itemWidth(item)) return null;
  const wider = Math.max(0, itemWidth(target) - itemWidth(item));
  for (const own of lines.filter((other) => other.containers.includes(item))) {
    // A line as far in as the wider item's text stays there. Spaces in code are code.
    const nested = own.containers[depth + 1];
    if (nested?.kind === "item") {
      if (own.marks.has(nested)) nested.indent = Math.max(0, nested.indent - wider);
    } else if (!nested && !/Code/.test(own.leaf)) own.text = own.text.slice(Math.min(wider, /^ */.exec(own.text)![0].length));
    own.containers = own.containers.map((container) => (container === item ? target : container));
  }
  row.marks.delete(item);
  row.text = text;
  return state.changes(printRegion(state, region).changes);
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
