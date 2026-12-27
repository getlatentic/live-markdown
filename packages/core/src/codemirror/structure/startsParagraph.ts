/**
 * A line that continued a paragraph and now starts one, when an operation
 * moves the paragraph's first line away. Spaces in front of a further line
 * of a paragraph are not its text, and its text could not start a block;
 * as a first line, both would.
 */

import { MARKER_START, ORDERED_MARKER } from "./markers";
import type { Item, Region } from "./model";

/** Text that would start a block other than a paragraph: a list marker, a
 *  heading, a quote, a fence, a rule. */
const BLOCK_START = /^(?:[-+*](?=[ \t]|$)|#{1,6}(?=[ \t]|$)|>|`{3,}|~{3,}|(?:[-*_][ \t]*){3,}$)/;

/** Make the line at `index`, if it continues a paragraph inside `item`,
 *  the paragraph's first line, reading as text. */
export function startsParagraph(region: Region, index: number, item: Item): void {
  const line = region.lines[index];
  if (!line?.continuesParagraph || !line.containers.includes(item)) return;
  line.continuesParagraph = false;
  line.written = line.containers.length;
  line.text = asFirstLine(line.text);
}

/** `line`, from inside a paragraph, spelled to be the first of one. */
export function asFirstLine(line: string): string {
  const text = line.trimStart();
  if (BLOCK_START.test(text)) return `\\${text}`;
  return MARKER_START.test(text) ? text.replace(ORDERED_MARKER, "$1\\$2") : text;
}
