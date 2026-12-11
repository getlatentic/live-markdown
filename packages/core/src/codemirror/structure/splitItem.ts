/**
 * Enter on an item's line, as an operation on the model: the item splits
 * in two at the caret, and what follows the caret in it goes with the new
 * item, which stands directly after it in its list.
 */

import type { Item, ModelLine, Region } from "./model";
import { startsParagraph } from "./startsParagraph";

/** Split the item marked on the line at `index` at offset `at` of its
 *  text, `task` when it has a box. Returns the text the new item starts
 *  with, or null when no item is marked on the line. */
export function splitItem(region: Region, index: number, at: number, task: boolean): string | null {
  const line = region.lines[index];
  const item = ownItem(line);
  if (!item) return null;
  const text = line.text;
  // Spaces at the split go: the line above ends at its text, the new one
  // starts at its own. A task's line keeps what is before the caret whole.
  const after = text.slice(at).trimStart();
  line.text = task ? text.slice(0, at) : text.slice(0, at).trimEnd();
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
    leaf: line.leaf,
    origin: null,
    source: null,
    read: null,
    forTyping: true,
  };
  moveRestOfItem(region, index, item, added);
  region.lines.splice(index + 1, 0, made);
  if (after === "") startsParagraph(region, index + 2, added);
  return after;
}

/** The innermost item whose marker is on the line. */
export function ownItem(line: ModelLine): Item | null {
  for (let i = line.containers.length - 1; i >= 0; i--) {
    const container = line.containers[i];
    if (container.kind === "item" && line.marks.has(container)) return container;
  }
  return null;
}

/** An item after `item` in its list, marked as the next one. */
function newItemAfter(item: Item): Item {
  const added: Item = { kind: "item", list: item.list, indent: item.indent, marker: nextMarker(item.marker), padding: item.padding, markAt: null };
  item.list.items.splice(item.list.items.indexOf(item) + 1, 0, added);
  return added;
}

function nextMarker(marker: string): string {
  const number = /^\d+/.exec(marker);
  return number ? String(Number(number[0]) + 1) + marker.slice(number[0].length) : marker;
}

/** The lines after `index` that stand in `item` stand in `added` instead. */
function moveRestOfItem(region: Region, index: number, item: Item, added: Item): void {
  for (let i = index + 1; i < region.lines.length; i++) {
    const line = region.lines[i];
    const at = line.containers.indexOf(item);
    if (at < 0) break;
    line.containers = [...line.containers.slice(0, at), added, ...line.containers.slice(at + 1)];
  }
}
