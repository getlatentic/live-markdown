/**
 * A selection replaced across blocks where it starts or ends in a code
 * block: each block keeps what is left of it. The text of the first block
 * and of the last is edited inside that block, and the blocks between go. A
 * fence goes only with its whole block, so no edit leaves one alone.
 */

import { type ChangeSpec, type EditorState, type Line, Text } from "@codemirror/state";

import { fenceContentFrom } from "../code/fenceContent";
import { markersHidden } from "../core/markersHidden";
import { blockPrefixEnd, lineStructure } from "../core/lineStructure";
import { treeAt } from "../core/treeAt";
import { replaceStyled } from "../inline/edit";
import { dropLines } from "./dropLines";
import type { Edited } from "./settle";
import { joinsBlockAbove } from "./underBlock";

interface TreeNode {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly parent: TreeNode | null;
  getChildren(name: string): { from: number; to: number }[];
}

const CONTAINERS: ReadonlySet<string> = new Set(["Document", "Blockquote", "ListItem"]);

/** The block that holds the text at `pos`, or null on an empty line. */
function leafAt(state: EditorState, pos: number): TreeNode | null {
  const line = state.doc.lineAt(pos);
  let leaf: TreeNode | null = null;
  const at = Math.max(pos, Math.min(line.to, blockPrefixEnd(state, line)));
  for (let node = treeAt(state, line.to).resolveInner(at, at === line.to ? -1 : 1) as unknown as TreeNode | null; node; node = node.parent) {
    if (CONTAINERS.has(node.name)) break;
    leaf = node;
  }
  return leaf && /List$/.test(leaf.name) ? null : leaf;
}

export interface Fence {
  from: number;
  /** Where the marks that open it end. */
  markTo: number;
  to: number;
  opener: Line;
  closer: Line | null;
  /** Where its code starts and ends: the same place where it has none. */
  codeFrom: number;
  codeTo: number;
}

/** Where the code on `line` of `fence` starts, past its container's marks. */
const codeStart = (fence: Fence, line: Line): number => fenceContentFrom(line, fence.from - fence.opener.from);

/** The code block with fences that `line` is in. */
export function fenceOn(state: EditorState, line: Line): Fence | null {
  let node = treeAt(state, line.to).resolveInner(line.to, -1) as unknown as TreeNode | null;
  while (node && node.name !== "FencedCode") node = node.parent;
  if (!node) return null;
  const marks = node.getChildren("CodeMark");
  const opener = state.doc.lineAt(node.from);
  const closer = marks.length > 1 ? state.doc.lineAt(marks[marks.length - 1].from) : null;
  const last = closer ? closer.number - 1 : state.doc.lineAt(node.to).number;
  const hasCode = last > opener.number;
  const codeFrom = hasCode ? fenceContentFrom(state.doc.line(opener.number + 1), node.from - opener.from) : opener.to;
  return { from: node.from, markTo: marks[0].to, to: node.to, opener, closer, codeFrom, codeTo: hasCode ? state.doc.line(last).to : opener.to };
}

/** What the edit makes of the block at the selection's end. */
interface End {
  /** Its text that goes. */
  taken: { from: number; to: number } | null;
  /** The line it keeps next to what goes. */
  line: number;
  isCode: boolean;
}

/** What it makes of the block at its start, where what is typed goes. */
function firstEnd(state: EditorState, from: number, to: number, fence: Fence | null): End & { taken: { from: number; to: number } } {
  const line = state.doc.lineAt(from);
  if (fence && from > fence.from) {
    const last = state.doc.lineAt(fence.to).number;
    // A closing fence holds no caret: behind the code is at its end.
    const start = Math.min(fence.codeTo, Math.max(from, fence.codeFrom, Math.min(line.to, codeStart(fence, line))));
    return { taken: { from: start, to: fence.codeTo }, line: last, isCode: true };
  }
  // The line keeps its own marker, for what is typed next.
  if (!fence) from = Math.min(Math.max(from, blockPrefixEnd(state, line)), Math.max(from, line.to));
  const end = fence ? fence.to : Math.min(to, leafAt(state, from)?.to ?? line.to);
  return { taken: { from, to: Math.max(from, end) }, line: state.doc.lineAt(Math.max(from, end)).number, isCode: false };
}

/** Where the line's text starts, past its marks and indent. */
function textStartOf(state: EditorState, line: Line): number {
  const prefixEnd = blockPrefixEnd(state, line);
  return prefixEnd + /^[ \t]*/.exec(state.sliceDoc(prefixEnd, line.to))![0].length;
}

/** The block at the selection's end, or the line after it where all of it
 *  goes. */
function lastEnd(state: EditorState, to: number, fence: Fence | null): End {
  const line = state.doc.lineAt(to);
  if (fence) {
    if (line.number === fence.opener.number) return { taken: null, line: line.number, isCode: true };
    if (to >= fence.codeTo) return { taken: null, line: state.doc.lineAt(fence.to).number + 1, isCode: false };
    return { taken: { from: fence.codeFrom, to: Math.max(to, codeStart(fence, line)) }, line: fence.opener.number, isCode: true };
  }
  const leaf = leafAt(state, to);
  if (to === line.from && !(leaf && leaf.from < line.from)) return { taken: null, line: line.number, isCode: false };
  if (!leaf || to >= leaf.to) return { taken: null, line: line.number + 1, isCode: false };
  const first = state.doc.lineAt(leaf.from);
  const textFrom = Math.max(leaf.from, blockPrefixEnd(state, first));
  // Among a further line's marks, the text starts behind them.
  const lineTextFrom = textStartOf(state, line);
  let textTo = line.number > first.number ? Math.max(to, lineTextFrom) : to;
  // The paragraph starts at its next line where all of this one goes.
  if (textTo === line.to) textTo = textStartOf(state, state.doc.line(line.number + 1));
  return { taken: to > textFrom ? { from: textFrom, to: textTo } : null, line: first.number, isCode: false };
}

const cutsTable = (state: EditorState, pos: number): boolean => {
  const leaf = leafAt(state, pos);
  return leaf?.name === "Table" && leaf.from < pos && pos < leaf.to;
};

/** `text` as lines of code: each stands behind what the code's lines have in
 *  front of them. A block with no line of code gets its first. */
export function codeLines(state: EditorState, fence: Fence, text: string): string {
  const { opener } = fence;
  const prefix = state.sliceDoc(opener.from, fence.from).replace(/[^>\s]/g, " ");
  const hasNone = fence.codeFrom === opener.to && text !== "";
  return (hasNone ? `\n${text}` : text).replace(/\n/g, state.lineBreak + prefix);
}

/** What a line of indented code has in front of its code: the marks and indent
 *  of what it is in, and four columns. */
function indentOfCode(state: EditorState, line: Line): string {
  const prefix = state.sliceDoc(line.from, blockPrefixEnd(state, line)).replace(/[^>\s]/g, " ");
  return prefix + (/^(?: {4}| {0,3}\t)/.exec(line.text.slice(prefix.length))?.[0] ?? "");
}

/** `text` put over `from`–`to` as it goes in the code block `from` is in, where
 *  no other text comes behind it; as it is anywhere else. */
export function asCode(state: EditorState, from: number, to: number, text: Text): Text {
  if (text.lines === 1 || !markersHidden(state)) return text;
  const line = state.doc.lineAt(from);
  const fence = fenceOn(state, line);
  const lower = state.doc.lineAt(to);
  if (!fence && lineStructure(state, line).inCode && (lineStructure(state, lower).inCode || (from < to && to === lower.to))) {
    const indent = indentOfCode(state, line);
    return from < line.from + indent.length ? text : state.toText(text.toString().replace(/\n/g, state.lineBreak + indent));
  }
  return fence && from > fence.opener.to && to <= fence.codeTo ? state.toText(codeLines(state, fence, text.toString())) : text;
}

/** Null where the selection has no end in a code block, or both in one, or
 *  one in a table: it is an edit of its text. `refused` where another line
 *  would be read in another way. */
export function replaceAcross(state: EditorState, from: number, to: number, text = ""): Edited | "refused" | null {
  if (from === to || !markersHidden(state)) return null;
  const upper = fenceOn(state, state.doc.lineAt(from));
  const lower = fenceOn(state, state.doc.lineAt(to));
  if (!upper && !lower) return withinIndentedCode(state, from, to, text);
  if (upper && lower && upper.from === lower.from) return withinFence(state, from, to, text, upper);
  if (cutsTable(state, from) || cutsTable(state, to)) return null;
  // Lines put in from indented code on, up to a block with fences, are more of it.
  if (!upper) text = asCode(state, from, to, Text.of(text.split("\n"))).toString();
  const start = state.doc.lineAt(from);
  const end = state.doc.lineAt(to);
  const inCode = (fence: Fence | null, line: Line) => fence !== null && line.number > fence.opener.number;
  // Whole lines go, with no line left for what was in them.
  if (text === "" && from === start.from && to === end.from && !inCode(upper, start) && !inCode(lower, end)) {
    return dropLines(state, state.changes([]), to, start.number - 1, end.number) ?? droppedUnderText(state, start, end) ?? "refused";
  }
  const first = firstEnd(state, from, to, upper);
  const last = lastEnd(state, to, lower);

  const edits: ChangeSpec[] = [];
  let caret: number;
  if (first.isCode) {
    const insert = codeLines(state, upper!, text);
    edits.push({ ...first.taken, insert });
    caret = first.taken.from + insert.length;
  } else {
    const edit = replaceStyled(state, first.taken.from, first.taken.to, text);
    const gap = joinsBlockAbove(state, from, text) ? state.lineBreak : "";
    edits.push({ from: edit.from, to: edit.to, insert: gap + edit.insert });
    caret = edit.from + gap.length + edit.caret;
  }
  if (last.taken && last.isCode) edits.push(last.taken);
  else if (last.taken) {
    const edit = replaceStyled(state, last.taken.from, last.taken.to);
    edits.push({ from: edit.from, to: edit.to, insert: edit.insert });
  }
  return dropLines(state, state.changes(edits), caret, first.line, last.line) ?? "refused";
}

/** Both ends on the lines of one code block: its fences stay unless all of
 *  it goes. */
function withinFence(state: EditorState, from: number, to: number, text: string, fence: Fence): Edited | null {
  const oneLine = state.doc.lineAt(from).number === state.doc.lineAt(to).number;
  if (oneLine || (from <= fence.from && to >= fence.to) || fence.codeFrom === fence.opener.to) return null;
  const codeFrom = (pos: number) => Math.max(pos, fence.codeFrom, codeStart(fence, state.doc.lineAt(pos)));
  const [start, end] = [Math.min(codeFrom(from), fence.codeTo), Math.min(codeFrom(to), fence.codeTo)];
  const insert = codeLines(state, fence, text);
  return { changes: state.changes({ from: start, to: Math.max(start, end), insert }), caret: start + insert.length };
}

/** The lines from `start` to `end` dropped with an empty line in their place,
 *  for an item that can not start right under the text above them. */
function droppedUnderText(state: EditorState, start: Line, end: Line): Edited | null {
  if (start.number === 1) return null;
  const above = state.doc.line(start.number - 1);
  const marks = state.sliceDoc(above.from, blockPrefixEnd(state, above)).replace(/[^>\s]/g, " ").trimEnd();
  const gap = state.changes({ from: above.to, insert: state.lineBreak + marks });
  return dropLines(state, gap, end.from, above.number, end.number);
}

/** Both ends on two lines of one block of indented code: what is left of them
 *  is code still. Null anywhere else, and where all of the block goes. */
function withinIndentedCode(state: EditorState, from: number, to: number, text: string): Edited | null {
  const [first, last] = [state.doc.lineAt(from), state.doc.lineAt(to)];
  let block = treeAt(state, last.to).resolveInner(first.to, -1) as unknown as TreeNode | null;
  while (block && block.name !== "CodeBlock") block = block.parent;
  if (!block || first.number === last.number || block.to < last.from || (from <= block.from && to >= block.to)) return null;
  const codeFrom = (line: Line) => Math.min(line.to, line.from + indentOfCode(state, line).length);
  const start = Math.max(from, codeFrom(first));
  const insert = text.replace(/\n/g, state.lineBreak + indentOfCode(state, first));
  return { changes: state.changes({ from: start, to: Math.max(start, to, codeFrom(last)), insert }), caret: start + insert.length };
}
