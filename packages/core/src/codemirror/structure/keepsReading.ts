/**
 * The guard on every edit the core makes: each line the key does not act
 * on reads as it did. Its kind of block, its quotes, how deep in items it
 * stands, whether it starts an item, and its text stay. Items whose
 * markers stand on the key's own lines are left out of the depth, as the
 * key acts on them. A line that continues the paragraph of an own line
 * goes where that paragraph goes: it keeps its text and stays paragraph
 * text, on its own where the key takes the rest of the paragraph.
 */

import type { ChangeSet, EditorState } from "@codemirror/state";

import { mapSorted } from "./mapSorted";

import type { Item, ModelLine } from "./model";
import { readSpan } from "./read";

/** Lines of a document, from `first` to `last`, numbered from 1. */
export interface Lines {
  first: number;
  last: number;
}

export function keepsReading(before: EditorState, changes: ChangeSet, own: Lines): boolean {
  const after = before.update({ changes }).state;
  const lineAfter = (number: number, side: -1 | 1) => {
    const line = before.doc.line(number);
    return after.doc.lineAt(changes.mapPos(side < 0 ? line.from : line.to, side)).number;
  };
  const ownAfter = {
    first: lineAfter(own.first, -1),
    last: lineAfter(own.last, 1),
  };
  const was = readSpan(before, own.first, own.last);
  const is = readSpan(after, lineAfter(was.firstLine, -1), lineAfter(was.firstLine + was.count - 1, 1));
  const ownItemsWas = itemsMarkedOn(was.lines, was.firstLine, own);
  const ownItemsIs = itemsMarkedOn(is.lines, is.firstLine, ownAfter);
  const ends = linesAfter(before, was.firstLine, was.count, changes);
  const ownKeepsParagraph = is.lines.slice(ownAfter.first - is.firstLine, ownAfter.last - is.firstLine + 1).some((line) => line.leaf === "Paragraph");
  let inOwnParagraph = false;
  return was.lines.every((line, i) => {
    const number = was.firstLine + i;
    const isOwn = number >= own.first && number <= own.last;
    inOwnParagraph = isOwn ? line.leaf === "Paragraph" : inOwnParagraph && line.continuesParagraph;
    if (isOwn) return true;
    const afterNumber = after.doc.lineAt(ends[i]).number;
    const now = is.lines[afterNumber - is.firstLine];
    if (now === undefined) return false;
    const stillTheParagraph = ownKeepsParagraph ? now.continuesParagraph : now.leaf === "Paragraph";
    const goesWithParagraph = inOwnParagraph && stillTheParagraph && textOf(now).endsWith(textOf(line));
    return goesWithParagraph || sameReading(line, ownItemsWas, now, ownItemsIs);
  });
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

function itemsMarkedOn(lines: readonly ModelLine[], firstLine: number, own: Lines): Set<Item> {
  const items = new Set<Item>();
  for (let n = own.first; n <= own.last; n++) for (const item of lines[n - firstLine]?.marks ?? []) items.add(item);
  return items;
}

function sameReading(was: ModelLine, ownWas: ReadonlySet<Item>, is: ModelLine, ownIs: ReadonlySet<Item>): boolean {
  if (!textOf(is).endsWith(textOf(was))) return false;
  const wasItem = itemStarted(was, ownWas);
  const isItem = itemStarted(is, ownIs);
  // An empty item right under paragraph text is more of that text.
  const emptyItemToText = wasItem && !isItem && was.text.trim() === "" && is.leaf === "Paragraph";
  if (!emptyItemToText && (wasItem ? !isItem || !sameKind(wasItem, isItem) : isItem && was.leaf !== "blank")) return false;
  if (was.leaf === "blank") return true;
  if (kindOf(was.leaf) !== kindOf(is.leaf) || quotes(was) !== quotes(is)) return false;
  // A line in an item the key acts on moves in or out with it.
  return was.containers.some((container) => ownWas.has(container as Item)) || depth(was, ownWas) === depth(is, ownIs);
}

/** A line's text past anything written as a marker and a task's box:
 *  what stays when the line turns into an item or out of one. */
const textOf = (line: ModelLine) => line.text.replace(/^[ \t]*(?:(?:[-*+]|\d{1,9}[.)])(?:[ \t]+\[[ xX]\])?[ \t]*)?/, "");

/** The kind of block, as far as it shows: a heading of any level is a heading. */
function kindOf(leaf: string): string {
  if (leaf === "FencedCode" || leaf === "CodeBlock") return "code";
  if (/Heading/.test(leaf)) return "heading";
  return leaf;
}

const quotes = (line: ModelLine) => line.containers.filter((container) => container.kind === "quote").length;
const depth = (line: ModelLine, own: ReadonlySet<Item>) => line.containers.filter((container) => container.kind === "item" && !own.has(container)).length;
const itemStarted = (line: ModelLine, own: ReadonlySet<Item>) => [...line.marks].find((item) => !own.has(item)) ?? null;
const delimiter = (item: Item) => (item.list.ordered ? item.marker.slice(-1) : "");
const sameKind = (a: Item, b: Item) => a.list.ordered === b.list.ordered && delimiter(a) === delimiter(b);
