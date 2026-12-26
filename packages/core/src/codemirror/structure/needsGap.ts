/**
 * Two blocks that would be read as one, or the lower as another block, when
 * the lower stands right under the upper. An empty line keeps them apart.
 * `model/LeafBlocks.lean` proves that blocks written so are read back.
 */

import { digitsOf } from "./markers";
import type { ModelLine } from "./model";

/** Blocks that end a paragraph, or a table, they stand right under. */
const ENDS_TEXT = /^(?:FencedCode|ATXHeading\d|Blockquote|HTMLBlock)$/;
/** Blocks that go on until an empty line. */
const TAKES_NEXT_LINE = /^(?:Paragraph|Table|LinkReference|HTMLBlock|SetextHeading\d)$/;

/** An item starts a list under text when it has text and counts from 1. */
function startsListUnderText(line: ModelLine): boolean {
  const [outermost] = line.marks;
  if (!outermost || line.text.trim() === "") return false;
  const digits = digitsOf(outermost.marker);
  return digits === null || Number(digits) === 1;
}

export function needsGap(upper: ModelLine, lower: ModelLine): boolean {
  if (upper.leaf === "blank" || (lower.leaf === "blank" && lower.marks.size === 0)) return false;
  if (!TAKES_NEXT_LINE.test(upper.leaf)) return false;
  if (upper.leaf === "HTMLBlock") return true;
  // A quote of its own ends the text above it.
  const quotes = (line: ModelLine) => line.containers.filter((container) => container.kind === "quote").length;
  if (quotes(lower) > quotes(upper)) return false;
  return !ENDS_TEXT.test(lower.leaf) && !startsListUnderText(lower);
}
