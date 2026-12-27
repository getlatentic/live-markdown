/**
 * An item put in a quote, or taken out of the one around it, with all the
 * lines in it: left behind, they would be in no item.
 */

import type { EditorState } from "@codemirror/state";

import type { Container, Item, ModelLine } from "./model";
import { type Replacement, difference, printLine } from "./print";
import { readSpan } from "./read";
import { asFirstLine } from "./startsParagraph";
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

/** `line` without the quote at `depth`; null where it has no mark of it. */
const withoutQuote = (line: ModelLine, depth: number): ModelLine | null =>
  depth < 0 || line.written <= depth ? null : { ...line, containers: line.containers.filter((_, i) => i !== depth), written: line.written - 1 };

/** The changes to line `number` and the lines under it in the first item it
 *  starts: the mark of the quote around the item goes, or of the first one in
 *  it, with the spaces in front of it. */
export const linesUnquoted = (state: EditorState, number: number): Replacement[] =>
  linesIn(state, number, (line, item) => {
    const around = innerQuote(line.containers.slice(0, line.containers.indexOf(item)));
    return withoutQuote(line, around < 0 ? line.containers.findIndex(({ kind }) => kind === "quote") : around);
  });

/** The line that starts the item the text on line `number` is in, inside the
 *  innermost quote around it; null for text in no item there. */
export function itemInQuote(state: EditorState, number: number): number | null {
  const { containers } = readSpan(state, number, number).lines[0];
  const item = containers[innerQuote(containers) + 1];
  return item?.kind === "item" && item.markAt !== null ? state.doc.lineAt(item.markAt).number : null;
}

/** The changes that take line `number` alone out of the innermost quote around
 *  it. `isFirst` when the line above stays in it: the text would go on from
 *  that line's, so it gets an empty line above it. */
export function textUnquoted(state: EditorState, number: number, isFirst: boolean): Replacement[] {
  const [line] = readSpan(state, number, number).lines;
  const text = line.continuesParagraph ? asFirstLine(line.text) : line.text;
  const now = withoutQuote({ ...line, text }, innerQuote(line.containers));
  if (!now) return [];
  const source = state.doc.line(number);
  const changes = difference(source.text, printLine(now), source.from);
  if (!isFirst || !line.continuesParagraph) return changes;
  const blank = printLine({ ...now, text: "", leaf: "blank", source: null, spelled: null }).trimEnd();
  return [{ from: source.from, to: source.from, insert: blank + state.lineBreak }, ...changes];
}

const innerQuote = (containers: readonly Container[]): number => containers.map(({ kind }) => kind).lastIndexOf("quote");

function linesIn(state: EditorState, number: number, changed: (line: ModelLine, item: Item) => ModelLine | null): Replacement[] {
  const { lines } = readSpan(state, number, itemsEnd(state, { first: number, last: number }));
  const [item] = lines[0].marks;
  return lines.flatMap((line, i) => {
    const source = state.doc.line(number + i);
    const now = line.containers.includes(item) ? changed(line, item) : null;
    return now ? difference(source.text, printLine(now), source.from) : [];
  });
}
