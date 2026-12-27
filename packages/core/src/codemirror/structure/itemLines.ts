/**
 * The lines in an item start under its text: when its marker gets wider or
 * narrower they move with it. When it goes they move out to where it stood, or
 * into the item above where its text goes on with that one, as for Backspace
 * (`backspaceAtItem.ts`). Read before the marker changes: after it, the lines
 * may already be in no item.
 */

import type { EditorState } from "@codemirror/state";

import type { Container, Item, ModelLine } from "./model";
import { type Replacement, difference, printLine } from "./print";
import { readSpan } from "./read";
import { itemsEnd, type Lines } from "./window";

/** A marker with its space and, on a task, the box. */
const MARKER = /^([-*+]|\d+[.)]) (\[[ xX]\])?/;

/** The changes to the indents of the lines in the items marked on the lines
 *  `own`, for the markers a command writes over: `written` has them by where
 *  they start. The markers themselves are left to the command. */
export function indentsAfter(state: EditorState, own: Lines, written: ReadonlyMap<number, Replacement>): Replacement[] {
  if (written.size === 0) return [];
  // The line above too: text with no marker can go on from it.
  const region = readSpan(state, Math.max(1, own.first - 1), itemsEnd(state, own));
  const changed = new Set<Container>();
  /** What the lines in an item whose marker goes stand in after it. */
  const outOf = new Map<Container, readonly Container[]>();
  let above: { line: ModelLine; containers: readonly Container[]; isText: boolean } | null = null;
  const changes: Replacement[] = [];
  region.lines.forEach((line, i) => {
    const source = state.doc.line(region.firstLine + i);
    const item = [...line.marks].find(({ markAt }) => markAt !== null && written.has(markAt));
    const change = item && written.get(item.markAt!)!;
    const isGone = item !== undefined && !remark(state, item, change!);
    if (item) changed.add(item);
    const read = item ? upToMarker(line, item, state.sliceDoc(item.markAt!, source.to)) : line;
    const out = without(read, outOf);
    // Spaces in front of a further line of a paragraph are not its text.
    if (line.continuesParagraph && !above?.isText) out.text = out.text.trimStart();
    if (read.containers.some((container) => changed.has(container))) changes.push(...difference(source.text, printLine(out), source.from));
    const goesOn = isGone && change!.insert === "" && above?.isText && continues(line, item, above.line);
    if (isGone) outOf.set(item, goesOn ? withItemAbove(out.containers, above!.containers) : out.containers);
    above = { line, containers: isGone ? outOf.get(item)! : without(line, outOf).containers, isText: line.leaf === "Paragraph" && !change?.insert.startsWith("#") };
  });
  return changes;
}

/** Give `item` the marker `insert`; false where that is none. */
function remark(state: EditorState, item: Item, { to, insert }: Replacement): boolean {
  const marker = MARKER.exec(insert);
  if (!marker) return false;
  const text = state.sliceDoc(to, state.doc.lineAt(to).to);
  const spaces = text.trim() === "" ? 0 : /^ */.exec(text)![0].length;
  item.marker = marker[1];
  // Spaces after a box are the text's own, and so are all but one past four.
  item.padding = marker[2] || spaces > 3 ? 1 : 1 + spaces;
  return true;
}

/** Whether the text of `item`, which `line` starts, goes on with the
 *  paragraph on the line `above` once its marker is gone. */
function continues(line: ModelLine, item: Item, above: ModelLine): boolean {
  const outer = line.containers.slice(0, -1);
  return line.leaf === "Paragraph" && line.marks.size === 1 && line.containers[outer.length] === item && outer.every((container) => container.kind === "item" || above.containers.includes(container));
}

/** `outer`, and the item in it that the line above, in `above`, is in. */
function withItemAbove(outer: readonly Container[], above: readonly Container[]): readonly Container[] {
  const item = above[outer.length];
  return item?.kind === "item" && outer.every((container, depth) => above[depth] === container) ? [...outer, item] : outer;
}

/** `line` with the marker of `item`, which it starts, and what is behind it
 *  as its text: only what is in front of that marker is indent. */
function upToMarker(line: ModelLine, item: Item, text: string): ModelLine {
  const depth = line.containers.indexOf(item);
  return { ...line, containers: line.containers.slice(0, depth), written: depth, text: " ".repeat(item.indent) + text };
}

/** `line` out of the items whose markers go. */
function without(line: ModelLine, outOf: ReadonlyMap<Container, readonly Container[]>): ModelLine {
  const last = Math.max(...line.containers.map((container, depth) => (outOf.has(container) ? depth : -1)), -1);
  if (last < 0) return line;
  const outer = outOf.get(line.containers[last])!;
  const containers = [...outer, ...line.containers.slice(last + 1)];
  // A line written without the indent of an item is written so still.
  return { ...line, containers, written: line.written > last ? line.written - last - 1 + outer.length : Math.min(line.written, outer.length) };
}
