/**
 * The guard on every edit the core makes: each line the key does not act
 * on reads as it did. Its kind of block, its quotes, how deep in items it
 * stands, whether it starts an item, and its text stay, a code line's
 * code to the space. Items whose
 * markers stand on the key's own lines are left out of the depth, as the
 * key acts on them. A line that continues the paragraph of an own line
 * goes where that paragraph goes: it keeps its text and stays paragraph
 * text, on its own where the key takes the rest of the paragraph. The
 * key's own lines turn into no code, but for a paste, which can hold it.
 */

import type { ChangeSet, EditorState } from "@codemirror/state";

import { treeAt } from "../core/treeAt";
import { mapSorted } from "./mapSorted";
import { pastMarker } from "./markers";
import type { Item, ModelLine, Region } from "./model";
import { readSpan } from "./read";
import type { Grow, Lines } from "./window";

/** Whether every line of `window` outside `own` reads after `changes` as
 *  it did. A change to the line at the window's edge, or to the line past
 *  it, asks for a larger window: what it changes may go on. */
export function keepsReading(before: EditorState, changes: ChangeSet, own: Lines, window: Lines, addsCode = false): boolean | Grow {
  return keeps(before, changes, own, window, "reading", addsCode);
}

/** Whether every line of `window` outside `own` holds the code it held:
 *  the same text in the same code block, and no line made code or taken
 *  from it. Of the reading, only this: a plain edit may change the rest. */
export function keepsCode(before: EditorState, changes: ChangeSet, own: Lines, window: Lines): boolean | Grow {
  return keeps(before, changes, own, window, "code");
}

function keeps(before: EditorState, changes: ChangeSet, own: Lines, window: Lines, what: "reading" | "code", addsCode = false): boolean | Grow {
  const after = before.update({ changes }).state;
  const lineAfter = (number: number, side: -1 | 1) => {
    const line = before.doc.line(number);
    return after.doc.lineAt(changes.mapPos(side < 0 ? line.from : line.to, side)).number;
  };
  const ownAfter = { first: lineAfter(own.first, -1), last: lineAfter(own.last, 1) };
  const reach = { first: Math.max(1, window.first - 1), last: Math.min(before.doc.lines, window.last + 1) };
  const was = readSpan(before, reach.first, reach.last);
  const is = readSpan(after, lineAfter(reach.first, -1), lineAfter(reach.last, 1));
  const lines = pairLines(before, after, changes, was, is);
  const edge = changedEdge(before, after, lines, own, window);
  if (edge) return edge;
  // The key's own lines become no code: an empty line it leaves under an
  // unclosed fence would be more of that code.
  if (what === "reading" && !addsCode && codeLinesIn(after, ownAfter) > codeLinesIn(before, own)) return false;
  const [codeWas, codeIs] = [codeOf(was), codeOf(is)];
  const kept = what === "code" ? (line: ModelLine, now: ModelLine) => codeWas.get(line) === codeIs.get(now) : keptLine(was, is, own, ownAfter, codeWas, codeIs);
  let inOwnParagraph = false;
  return lines.every(({ number, line, now }) => {
    const isOwn = number >= own.first && number <= own.last;
    inOwnParagraph = isOwn ? line.leaf === "Paragraph" : inOwnParagraph && line.continuesParagraph;
    return isOwn || (now !== undefined && kept(line, now, inOwnParagraph));
  });
}

interface Paired {
  number: number;
  line: ModelLine;
  /** The line it is after the change. */
  now: ModelLine | undefined;
  nowNumber: number;
}

function pairLines(before: EditorState, after: EditorState, changes: ChangeSet, was: Region, is: Region): Paired[] {
  const ends = linesAfter(before, was.firstLine, was.count, changes);
  return was.lines.map((line, i) => {
    const nowNumber = after.doc.lineAt(ends[i]).number;
    return { number: was.firstLine + i, line, now: is.lines[nowNumber - is.firstLine], nowNumber };
  });
}

/** The side of the window where the change writes again, or reads in any
 *  way otherwise, the line at its edge or the line past it, outside `own`:
 *  even a change the guard allows, as an empty item becoming text, changes
 *  how the lines after it number. */
function changedEdge(before: EditorState, after: EditorState, lines: Paired[], own: Lines, window: Lines): Grow | null {
  const changed = ({ number, line, now, nowNumber }: Paired) =>
    (number < own.first || number > own.last) && (now === undefined || before.doc.line(number).text !== after.doc.line(nowNumber).text || shapeOf(line) !== shapeOf(now));
  const changedFrom = (from: number, to: number) => lines.some((paired) => paired.number >= from && paired.number <= to && changed(paired));
  if (window.last < before.doc.lines && changedFrom(window.last, window.last + 1)) return { grow: "below" };
  if (window.first > 1 && changedFrom(window.first - 1, window.first)) return { grow: "above" };
  return null;
}

/** How a line reads, apart from which items are which. */
const shapeOf = (line: ModelLine) => `${line.leaf}|${line.continuesParagraph}|${line.startsLeaf}|${line.endsLeaf}|${line.marks.size}|${line.containers.map((container) => container.kind).join()}`;

/** Whether a line outside the key's own reads as it did: as before, or as
 *  more of the paragraph of an own line, which goes where it goes. */
function keptLine(was: Region, is: Region, own: Lines, ownAfter: Lines, codeWas: CodeText, codeIs: CodeText) {
  const ownItemsWas = itemsMarkedOn(was, own);
  const ownItemsIs = itemsMarkedOn(is, ownAfter);
  const ownKeepsParagraph = is.lines.slice(ownAfter.first - is.firstLine, ownAfter.last - is.firstLine + 1).some((line) => line.leaf === "Paragraph");
  return (line: ModelLine, now: ModelLine, inOwnParagraph: boolean) => {
    const stillTheParagraph = ownKeepsParagraph ? now.continuesParagraph : now.leaf === "Paragraph";
    const goesWithParagraph = inOwnParagraph && stillTheParagraph && pastMarker(now.text).endsWith(pastMarker(line.text));
    return goesWithParagraph || (sameReading(line, ownItemsWas, now, ownItemsIs) && codeWas.get(line) === codeIs.get(now));
  };
}

/** Where each of `count` lines from `first` ends after `changes`. A line
 *  written again keeps its end at its own end; an empty line has only its
 *  start, which stays in front of what is put before it. */
function linesAfter(state: EditorState, first: number, count: number, changes: ChangeSet): number[] {
  const lines = Array.from({ length: count }, (_, i) => state.doc.line(first + i));
  const ends = mapSorted(changes, lines.map((line) => line.to), -1);
  const starts = mapSorted(changes, lines.map((line) => line.from), 1);
  return lines.map((line, i) => (line.length > 0 ? ends[i] : starts[i]));
}

function itemsMarkedOn(region: Region, own: Lines): Set<Item> {
  const items = new Set<Item>();
  for (let n = own.first; n <= own.last; n++) for (const item of region.lines[n - region.firstLine]?.marks ?? []) items.add(item);
  return items;
}

function sameReading(was: ModelLine, ownWas: ReadonlySet<Item>, is: ModelLine, ownIs: ReadonlySet<Item>): boolean {
  if (!pastMarker(is.text).endsWith(pastMarker(was.text))) return false;
  const wasItem = itemStarted(was, ownWas);
  const isItem = itemStarted(is, ownIs);
  if (wasItem ? !isItem || !sameKind(wasItem, isItem) : isItem && was.leaf !== "blank") return false;
  if (was.leaf === "blank") return true;
  if (kindOf(was.leaf) !== kindOf(is.leaf) || quotes(was) !== quotes(is)) return false;
  // A line in an item the key acts on moves in or out with it.
  if (was.containers.some((container) => ownWas.has(container as Item)) || depth(was, ownWas) === depth(is, ownIs)) return true;
  // So does one that goes on in an item the key makes, as deep as it was.
  if (is.containers.some((container) => ownIs.has(container as Item)) && is.containers.length === was.containers.length) return true;
  // Indented code under a new item is code in that item: nothing else is code there.
  return was.leaf === "CodeBlock" && is.containers.length > was.containers.length;
}

/** The code each code line of a region holds: its spaces are code too,
 *  past four columns in an indented block and past its opening fence's
 *  indent in a fence. A fence's own lines hold their fence. */
type CodeText = ReadonlyMap<ModelLine, string>;

function codeOf(region: Region): CodeText {
  const code = new Map<ModelLine, string>();
  let fenceIndent = 0;
  for (const line of region.lines) {
    const indent = /^ */.exec(line.text)![0].length;
    if (line.leaf === "CodeBlock") code.set(line, line.text.slice(Math.min(indent, 4)));
    if (line.leaf !== "FencedCode") continue;
    if (line.startsLeaf) fenceIndent = indent;
    const fence = line.startsLeaf || (line.endsLeaf && /^ *(`{3,}|~{3,})\s*$/.test(line.text));
    code.set(line, fence ? line.text.trim() : line.text.slice(Math.min(indent, fenceIndent)));
  }
  return code;
}

type TreeNode = ReturnType<ReturnType<typeof treeAt>["resolveInner"]>;

/** How many of `lines` are a code block's content, an empty line in it
 *  too, not a fence's own line. */
function codeLinesIn(state: EditorState, lines: Lines): number {
  let count = 0;
  for (let n = lines.first; n <= lines.last; n++) {
    const line = state.doc.line(n);
    let node: TreeNode | null = treeAt(state, line.from).resolveInner(line.from, 1);
    while (node && node.name !== "FencedCode" && node.name !== "CodeBlock") node = node.parent;
    if (!node) continue;
    const marks = node.getChildren("CodeMark");
    if (!marks.some((mark) => mark.from >= line.from && mark.to <= line.to)) count++;
  }
  return count;
}

/** The kind of block, as far as it shows: a heading of any level is a heading. */
function kindOf(leaf: string): string {
  if (leaf === "FencedCode") return "fence";
  if (leaf === "CodeBlock") return "code";
  if (/Heading/.test(leaf)) return "heading";
  return leaf;
}

const quotes = (line: ModelLine) => line.containers.filter((container) => container.kind === "quote").length;
const depth = (line: ModelLine, own: ReadonlySet<Item>) => line.containers.filter((container) => container.kind === "item" && !own.has(container)).length;
const itemStarted = (line: ModelLine, own: ReadonlySet<Item>) => [...line.marks].find((item) => !own.has(item)) ?? null;
const delimiter = (item: Item) => (item.list.ordered ? item.marker.slice(-1) : "");
const sameKind = (a: Item, b: Item) => a.list.ordered === b.list.ordered && delimiter(a) === delimiter(b);
