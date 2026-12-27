/**
 * An item put in a quote, or taken out of its outermost one, with all the
 * lines in it: left behind, they would be in no item.
 */

import type { EditorState } from "@codemirror/state";

import type { Item, ModelLine } from "./model";
import { type Replacement, difference, printLine } from "./print";
import { readSpan } from "./read";
import { itemsEnd } from "./window";

/** The changes to the lines under line `number` in the first item it starts,
 *  whose quote mark goes in front of its marker. */
export function linesQuoted(state: EditorState, number: number): Replacement[] {
  return linesIn(state, number, (line, item) => {
    if (line.marks.has(item)) return null;
    const depth = line.containers.indexOf(item);
    // A line of text without the item's indent goes on with its paragraph as
    // it is. An empty one is always given the quote mark.
    if (line.written < depth || (line.written === depth && line.text !== "")) return null;
    const inner = printLine({ ...line, containers: [{ ...item, indent: 0 }, ...line.containers.slice(depth + 1)], written: line.written - depth });
    const text = " ".repeat(item.indent) + (inner === "" ? ">" : `> ${inner}`);
    return { ...line, containers: line.containers.slice(0, depth), written: depth, text, spacesInCode: "" };
  });
}

/** The changes to line `number` and the lines under it in the first item it
 *  starts, whose outermost quote mark goes with the spaces in front of it. */
export function linesUnquoted(state: EditorState, number: number): Replacement[] {
  return linesIn(state, number, (line) => {
    const depth = line.containers.findIndex(({ kind }) => kind === "quote");
    if (depth < 0 || line.written <= depth) return null;
    return { ...line, containers: line.containers.filter((_, i) => i !== depth), written: line.written - 1 };
  });
}

function linesIn(state: EditorState, number: number, changed: (line: ModelLine, item: Item) => ModelLine | null): Replacement[] {
  const { lines } = readSpan(state, number, itemsEnd(state, { first: number, last: number }));
  const [item] = lines[0].marks;
  return lines.flatMap((line, i) => {
    const source = state.doc.line(number + i);
    const now = line.containers.includes(item) ? changed(line, item) : null;
    return now ? difference(source.text, printLine(now), source.from) : [];
  });
}
