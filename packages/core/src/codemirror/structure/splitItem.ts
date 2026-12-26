/**
 * Enter on an item's line, as an operation on the model: the item splits
 * in two at the caret, and what follows the caret in it goes with the new
 * item, which stands directly after it in its list. An empty new item
 * cannot hold lines after an empty line, so where the item's further lines
 * start with one, they stay and the new item goes after them.
 */

import type { Item, ModelLine, Region } from "./model";
import { digitsOf, MAX_DIGITS, numberLike } from "./markers";
import { startsParagraph } from "./startsParagraph";

/** How styled text is cut in two (`inline/break.ts`). */
export interface Cut {
  /** The first line, from the text before the cut. */
  first: (before: string) => string;
  /** The second, from the text after it. */
  second: (after: string) => string;
  /** Where the second's text starts, past its markers. */
  caret: number;
}

export interface Split {
  /** The text the new line holds after the caret. */
  after: string;
  /** The region's line the new item is marked on. */
  made: number;
}

/** Split the item marked on the line at `index` at offset `at` of its
 *  text, `task` when it has a box, its styled text cut as `cut` says. Null when no item is marked on the line. */
export function splitItem(region: Region, index: number, at: number, task: boolean, cut: Cut): Split | null {
  const line = region.lines[index];
  const item = ownItem(line);
  if (!item) return null;
  const text = line.text;
  // Spaces at the split go: the line above ends at its text, the new one
  // starts at its own. A task's line keeps what is before the caret whole.
  const after = cut.second(text.slice(at)).trimStart();
  const before = text.slice(0, at);
  line.text = task ? cut.first(before) : cut.first(before).trimEnd();
  // An item the key empties is written again, as its marker alone.
  if (line.text === "" && line.source !== null) region.lines[index] = { ...line, source: null, read: null };
  const added = newItemAfter(item);
  const depth = line.containers.indexOf(item);
  const made: ModelLine = {
    containers: [...line.containers.slice(0, depth), added],
    marks: new Set([added]),
    text: (task ? "[ ] " : "") + after,
    written: depth + 1,
    continuesParagraph: false,
    startsLeaf: true,
    endsLeaf: true,
    leaf: line.leaf,
    origin: null,
    source: null,
    read: null,
    spelled: null,
    forTyping: true,
  };
  const keepsRest = after === "" && region.lines[index + 1]?.leaf === "blank" && region.lines[index + 1].containers.includes(item);
  const place = keepsRest ? lastLineOf(region, index, item) + 1 : index + 1;
  if (!keepsRest) moveRestOfItem(region, index, item, added);
  region.lines.splice(place, 0, made);
  if (after === "") startsParagraph(region, place + 1, added);
  return { after: after.slice(cut.caret), made: place };
}

/** The last line from `index` on that stands in `item`, empty lines past
 *  its text left out. */
function lastLineOf(region: Region, index: number, item: Item): number {
  let last = index;
  for (let i = index + 1; i < region.lines.length && region.lines[i].containers.includes(item); i++) {
    if (region.lines[i].leaf !== "blank") last = i;
  }
  return last;
}

/** The innermost item whose marker is on the line. */
function ownItem(line: ModelLine): Item | null {
  for (let i = line.containers.length - 1; i >= 0; i--) {
    const container = line.containers[i];
    if (container.kind === "item" && line.marks.has(container)) return container;
  }
  return null;
}

/** An item after `item` in its list, marked as the next one. */
export function newItemAfter(item: Item): Item {
  const added: Item = { kind: "item", list: item.list, indent: item.indent, marker: nextMarker(item.marker), padding: item.padding, markAt: null };
  item.list.items.splice(item.list.items.indexOf(item) + 1, 0, added);
  return added;
}

export function nextMarker(marker: string): string {
  const digits = digitsOf(marker);
  if (digits === null) return marker;
  const next = numberLike(Number(digits) + 1, digits);
  // Past nine digits a number is no marker: the item repeats it.
  return next.length > MAX_DIGITS ? marker : next + marker.slice(digits.length);
}

/** The lines after `index` that stand in `item` stand in `added` instead. */
export function moveRestOfItem(region: Region, index: number, item: Item, added: Item): void {
  for (let i = index + 1; i < region.lines.length; i++) {
    const line = region.lines[i];
    const at = line.containers.indexOf(item);
    if (at < 0) break;
    line.containers = [...line.containers.slice(0, at), added, ...line.containers.slice(at + 1)];
  }
}
