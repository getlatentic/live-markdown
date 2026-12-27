/**
 * What a key that moves or copies lines takes, and what it goes past. The unit
 * is what a reader sees as one thing: a line of a paragraph or of code, an
 * item with all that is in it, any other block whole.
 */

import type { EditorState } from "@codemirror/state";

import { inOpenFence, lineStructure } from "../core/lineStructure";
import { treeAt } from "../core/treeAt";
import type { Lines } from "./window";

interface BlockNode {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly parent: BlockNode | null;
  readonly nextSibling: BlockNode | null;
  readonly prevSibling: BlockNode | null;
  readonly firstChild: BlockNode | null;
}

export type Way = "up" | "down";

const HOLDS_BLOCKS: ReadonlySet<string> = new Set(["Document", "Blockquote", "ListItem"]);
const LISTS: ReadonlySet<string> = new Set(["BulletList", "OrderedList"]);
const MARKS: ReadonlySet<string> = new Set(["QuoteMark", "ListMark", "TaskMarker"]);
const LINES_OF_TEXT: ReadonlySet<string> = new Set(["Paragraph", "Task"]);

/** Sibling blocks, from the first to the last. */
interface Run {
  first: BlockNode;
  last: BlockNode;
}

const numberAt = (state: EditorState, pos: number): number => state.doc.lineAt(pos).number;
const linesOf = (state: EditorState, { first, last }: Run): Lines => ({ first: numberAt(state, first.from), last: numberAt(state, last.to) });

/** The innermost block the text of the line `number` is in; null on an empty
 *  line that is not of code. */
function blockOn(state: EditorState, number: number): BlockNode | null {
  const line = state.doc.line(number);
  const text = line.from + line.text.search(/[^\s>]/);
  if (text < line.from && !lineStructure(state, line).inCode) return null;
  // The spaces after an empty item's marker are in no item.
  const end = text < line.from ? line.to : line.from + line.text.trimEnd().length;
  let node: BlockNode | null = treeAt(state, line.to).resolveInner(end, -1);
  while (node?.parent && !HOLDS_BLOCKS.has(node.parent.name)) node = node.parent;
  if (node && MARKS.has(node.name)) node = node.parent;
  return node?.parent ? node : null;
}

const parentsOf = (node: BlockNode): BlockNode[] => (node.parent ? [node, ...parentsOf(node.parent)] : [node]);

/** The sibling blocks that hold both `a` and `b`. */
function runOf(a: BlockNode, b: BlockNode): Run | null {
  const [upA, upB] = [parentsOf(a), parentsOf(b)];
  let depth = 1;
  while (depth < Math.min(upA.length, upB.length) && same(upA[upA.length - 1 - depth], upB[upB.length - 1 - depth])) depth += 1;
  const [first, last] = [upA[upA.length - 1 - depth], upB[upB.length - 1 - depth]];
  if (first && last) return { first, last };
  const shared = upA[upA.length - depth];
  return shared.parent ? { first: shared, last: shared } : null;
}

const same = (a: BlockNode, b: BlockNode): boolean => a.name === b.name && a.from === b.from && a.to === b.to;

function sibling(node: BlockNode, way: Way): BlockNode | null {
  let next = way === "down" ? node.nextSibling : node.prevSibling;
  while (next && MARKS.has(next.name)) next = way === "down" ? next.nextSibling : next.prevSibling;
  return next;
}

/** An item's first block stands behind its marker, and goes with the item. */
function withMarker(state: EditorState, run: Run): Run {
  const { parent } = run.first;
  const isBehind = parent?.name === "ListItem" && numberAt(state, parent.from) === numberAt(state, run.first.from);
  return isBehind ? withMarker(state, { first: parent, last: parent }) : run;
}

/** Whether `lines` are text or code that goes line by line. */
function isPartOf(state: EditorState, block: BlockNode, lines: Lines): boolean {
  const whole = linesOf(state, { first: block, last: block });
  if (block.name === "FencedCode") {
    const isInCode = (number: number) => lineStructure(state, state.doc.line(number)).inCode;
    return lines.first > whole.first && isInCode(lines.first) && (lines.last < whole.last || inOpenFence(state, state.doc.line(lines.last)));
  }
  return LINES_OF_TEXT.has(block.name) && whole.first < whole.last;
}

/** The first line of an item stands behind its marker. */
const startsItem = (state: EditorState, block: BlockNode, number: number): boolean =>
  numberAt(state, block.from) === number && withMarker(state, { first: block, last: block }).first !== block;

export interface Unit {
  lines: Lines;
  /** The lines beside it, of the same block or the next one; null at the end
   *  of what it can move in. */
  beside: Lines | null;
}

const besideLine = (whole: Lines, lines: Lines, way: Way): Lines | null => {
  const number = way === "down" ? lines.last + 1 : lines.first - 1;
  return number < whole.first || number > whole.last ? null : { first: number, last: number };
};

/** The lines of an item above the first list in it. */
function leadOf(state: EditorState, item: BlockNode): Lines {
  const lines = linesOf(state, { first: item, last: item });
  for (let child = item.firstChild; child; child = child.nextSibling) {
    if (LISTS.has(child.name)) return { first: lines.first, last: Math.max(lines.first, numberAt(state, child.from) - 1) };
  }
  return lines;
}

/** Past the last item of a list in an item, the item goes into the next one
 *  of the outer list, and before the first into the one before. */
function besideParent(state: EditorState, list: BlockNode, way: Way): Lines | null {
  const parent = list.parent;
  if (parent?.name !== "ListItem") return null;
  const next = sibling(parent, way);
  if (!next) return null;
  return leadOf(state, way === "down" ? next : parent);
}

function besideRun(state: EditorState, run: Run, way: Way): Unit {
  const next = sibling(way === "down" ? run.last : run.first, way);
  const lines = linesOf(state, run);
  if (next) return { lines, beside: linesOf(state, { first: next, last: next }) };
  const parent = run.first.parent;
  if (parent?.name === "Blockquote") return besideRun(state, withMarker(state, { first: parent, last: parent }), way);
  return { lines, beside: parent && LISTS.has(parent.name) ? besideParent(state, parent, way) : null };
}

/** `lines` without the empty ones at either end, which are in no block. */
function withText(state: EditorState, { first, last }: Lines): Lines {
  while (first < last && !blockOn(state, first)) first += 1;
  while (last > first && !blockOn(state, last)) last -= 1;
  return { first, last };
}

/** Whether `lines` are in one block of code, its fences apart. */
export function areInCode(state: EditorState, lines: Lines): boolean {
  const [a, b] = [blockOn(state, lines.first), blockOn(state, lines.last)];
  return a?.name === "FencedCode" && b !== null && same(a, b) && isPartOf(state, a, lines);
}

/** What a move of the lines `chosen` takes and goes past. An empty line is
 *  the space between two blocks, and stays there. */
export function unitToMove(state: EditorState, chosen: Lines, way: Way): Unit {
  const selected = withText(state, chosen);
  const [a, b] = [blockOn(state, selected.first), blockOn(state, selected.last)];
  if (!a || !b) return { lines: selected, beside: null };
  if (same(a, b) && isPartOf(state, a, selected)) {
    const whole = linesOf(state, { first: a, last: a });
    const code = a.name === "FencedCode";
    const inner = code ? { first: whole.first + 1, last: inOpenFence(state, state.doc.line(whole.last)) ? whole.last : whole.last - 1 } : whole;
    const beside = besideLine(inner, selected, way);
    if (code) return { lines: selected, beside };
    if (beside && !startsItem(state, a, selected.first) && !startsItem(state, a, beside.first)) return { lines: selected, beside };
  }
  const run = runOf(a, b);
  return run ? besideRun(state, withMarker(state, run), way) : { lines: selected, beside: null };
}

/** What a copy of the lines `chosen` takes. */
export function unitToCopy(state: EditorState, chosen: Lines): Lines {
  const selected = withText(state, chosen);
  const [a, b] = [blockOn(state, selected.first), blockOn(state, selected.last)];
  if (!a || !b) return selected;
  if (same(a, b) && isPartOf(state, a, selected) && !startsItem(state, a, selected.first)) return selected;
  const run = runOf(a, b);
  return run ? linesOf(state, withMarker(state, run)) : selected;
}
