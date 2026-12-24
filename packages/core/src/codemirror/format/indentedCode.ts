/**
 * Indented code, as the code block button needs it: the block a line is in,
 * the prefix a fence takes from it, and the indent its lines lose inside one.
 */

import { type ChangeSpec, countColumn, type EditorState, type Line } from "@codemirror/state";

import { type ContainerEnd, containerEnds, type Place, skipColumns, TAB } from "../core/containerColumns";
import { lineStructure } from "../core/lineStructure";
import { treeAt } from "../core/treeAt";

type NodeLike = {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly parent: NodeLike | null;
};

const CODE_INDENT = 4;

/** The container prefix fence lines take from `line`. Indented code counts
 *  its 4 columns of indent as content, and so does a paragraph's line with as
 *  much: a fence indented that far is not a fence. */
export function fencePrefix(state: EditorState, line: Line): string {
  const { list, contentFrom } = lineStructure(state, line);
  if (list) return state.sliceDoc(line.from, contentFrom);
  const container = containerEnds(state, indentedCodeAt(state, line) ?? nodeAt(state, contentFrom))(line);
  const indent = countColumn(line.text, TAB, contentFrom - line.from) - container.column;
  return indent < CODE_INDENT ? state.sliceDoc(line.from, contentFrom) : prefixTo(line, container);
}

const prefixTo = (line: Line, place: Place): string => line.text.slice(0, place.index) + columnsInto(line.text, place);

const nodeAt = (state: EditorState, pos: number): NodeLike => treeAt(state, pos).resolveInner(pos, 1) as unknown as NodeLike;

/** The prefix of the innermost container that holds all of a selection that
 *  leaves the one it starts in; null when it stays inside. A fence cannot go
 *  on past the end of its container. */
export function sharedPrefix(state: EditorState, firstLine: Line, lastLine: Line): string | null {
  let around = nodeAt(state, lineStructure(state, firstLine).contentFrom);
  // An item that starts on the first line is fenced marker and all.
  for (let node: NodeLike | null = around; node; node = node.parent) {
    if (node.name === "ListItem" && node.from >= firstLine.from) around = node;
  }
  for (let leaves = false; ; leaves = true) {
    const containerEnd = containerEnds(state, around);
    if (allInside(state, firstLine, lastLine, containerEnd)) return leaves ? prefixTo(firstLine, containerEnd(firstLine)) : null;
    let container = around.parent;
    while (container && container.name !== "Blockquote" && container.name !== "ListItem") container = container.parent;
    if (!container) return null;
    around = container;
  }
}

function allInside(state: EditorState, firstLine: Line, lastLine: Line, containerEnd: (line: Line) => ContainerEnd): boolean {
  for (let number = firstLine.number; number <= lastLine.number; number++) {
    if (!containerEnd(state.doc.line(number)).inside) return false;
  }
  return true;
}

/** The columns of the tab at `place` that are before it, as spaces. */
function columnsInto(text: string, { index, column }: Place): string {
  return " ".repeat(column - countColumn(text, TAB, index));
}

/** The columns of the tab at `place` that are after it, as spaces. */
function columnsLeft(place: Place): string {
  return " ".repeat(TAB - (place.column % TAB));
}

/** Inside a fence the indent of indented code would be code: each line of
 *  indented code between `firstLine` and `lastLine` loses the 4 columns after
 *  its container's. A tab only partly in them leaves its other columns as
 *  spaces. Code that starts on its item's marker line is fenced marker and
 *  all, so it keeps its indent. */
export function codeIndents(state: EditorState, firstLine: Line, lastLine: Line): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  let blockFrom = -1;
  let containerEnd: (line: Line) => Place = () => ({ index: 0, column: 0 });
  for (let number = firstLine.number; number <= lastLine.number; number++) {
    const line = state.doc.line(number);
    const block = indentedCodeAt(state, line);
    if (!block || lineStructure(state, state.doc.lineAt(block.from)).list) continue;
    if (block.from !== blockFrom) containerEnd = containerEnds(state, block);
    blockFrom = block.from;
    const start = containerEnd(line);
    const end = skipColumns(line.text, start, CODE_INDENT);
    if (end.column === start.column) continue;
    const splitsTab = end.column > countColumn(line.text, TAB, end.index);
    changes.push({
      from: line.from + start.index,
      to: line.from + end.index + (splitsTab ? 1 : 0),
      insert: columnsInto(line.text, start) + (splitsTab ? columnsLeft(end) : ""),
    });
  }
  return changes;
}

/** The indented code block `line` belongs to, or null. */
export function indentedCodeAt(state: EditorState, line: Line): NodeLike | null {
  // Code that starts on its item's marker line is after the marker.
  const { list, contentFrom } = lineStructure(state, line);
  const [pos, side] = list ? [line.to, -1 as const] : [contentFrom, 1 as const];
  for (let node: NodeLike | null = treeAt(state, pos).resolveInner(pos, side) as unknown as NodeLike; node; node = node.parent) {
    if (node.name === "CodeBlock") return node;
  }
  return null;
}
