/**
 * Enter on a line whose text is a quote inside an item, as an operation on
 * the model: the quote goes on in the item, on a new line that stands in
 * the same containers. An empty line of such a quote leaves it, and the
 * item it stood in keeps the line.
 */

import type { ModelLine, Region } from "./model";
import type { Cut, Split } from "./splitItem";

/** The line's innermost container is a quote that stands inside an item. */
function endsInQuoteOfItem(line: ModelLine): boolean {
  const { containers } = line;
  return containers[containers.length - 1]?.kind === "quote" && containers.some((container) => container.kind === "item");
}

/** Enter at offset `at` of the text of the line at `index`. Null when the
 *  line is not in a quote inside an item, or the caret is in front of its
 *  text, where the whole line goes on in the new item. */
export function splitQuote(region: Region, index: number, at: number, cut: Cut): Split | null {
  const line = region.lines[index];
  if (at < 0 || !endsInQuoteOfItem(line)) return null;
  if (line.text.trim() === "") return leaveQuote(region, index);
  const after = cut.second(line.text.slice(at)).trimStart();
  line.text = cut.first(line.text.slice(0, at)).trimEnd();
  if (line.text === "" && line.source !== null) region.lines[index] = { ...line, source: null, read: null };
  region.lines.splice(index + 1, 0, {
    containers: [...line.containers],
    marks: new Set(),
    text: after,
    written: line.containers.length,
    continuesParagraph: false,
    startsLeaf: true,
    endsLeaf: true,
    leaf: line.leaf,
    origin: null,
    source: null,
    read: null,
    spelled: null,
    forTyping: true,
  });
  return { after: after.slice(cut.caret), made: index + 1 };
}

/** The empty line stands in the containers outside the quote. */
function leaveQuote(region: Region, index: number): Split {
  const line = region.lines[index];
  const containers = line.containers.slice(0, -1);
  region.lines[index] = { ...line, containers, text: "", written: containers.length, source: null, read: null, spelled: null, forTyping: true };
  return { after: "", made: index };
}
