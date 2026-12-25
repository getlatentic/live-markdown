/**
 * Whole lines taken out from between two blocks. An item whose marker goes
 * and which keeps lines has its marker on the first of them, and an empty
 * line keeps the two blocks apart where they would be read as one.
 */

import type { ChangeSet, EditorState } from "@codemirror/state";

import type { Container, Item, ModelLine, Region } from "./model";
import { needsGap } from "./needsGap";
import { printRegion } from "./print";
import { readSpan } from "./read";
import { type Edited, settle } from "./settle";
import { type Grow, inGrowingWindow, isGrow, type Lines } from "./window";

/** `edit`, made inside the blocks that keep the lines `upper` and `lower` of
 *  `state`, and then the lines between the two gone. `upper` may be 0 and
 *  `lower` the line past the last: there is then no block on that side. Null where that would change how another line reads. */
export function dropLines(state: EditorState, edit: ChangeSet, caret: number, upper: number, lower: number): Edited | null {
  const edited = state.update({ changes: edit }).state;
  const now = (number: number) => edited.doc.lineAt(edit.mapPos(state.doc.line(number).from, 1)).number;
  const first = upper === 0 ? 0 : edited.doc.lineAt(edit.mapPos(state.doc.line(upper).to, 1)).number;
  const last = lower > state.doc.lines ? edited.doc.lines + 1 : now(lower);
  // A marker can move past the empty lines below what goes.
  let heir = Math.min(last, edited.doc.lines);
  while (heir < edited.doc.lines && edited.doc.line(heir).text.trim() === "") heir += 1;
  const own = { first: Math.max(1, first), last: heir };
  const dropped = inGrowingWindow(edited, own, (window) => dropIn(edited, own, window, first, last));
  if (!dropped) return null;
  // A caret on the lower line stays on it.
  const side = last <= edited.doc.lines && caret >= edited.doc.line(last).from ? 1 : -1;
  return { changes: edit.compose(dropped.changes), caret: dropped.changes.mapPos(caret, side) };
}

function dropIn(state: EditorState, own: Lines, window: Lines, first: number, last: number): { changes: ChangeSet } | Grow | null {
  const region = readSpan(state, window.first, window.last);
  const at = first - region.firstLine;
  const gone = region.lines.splice(at + 1, last - first - 1);
  moveMarkers(region, gone, at + 1);
  const [upper, lower] = [region.lines[at], region.lines[at + 1]];
  if (upper && lower && needsGap(upper, lower)) region.lines.splice(at + 1, 0, gapBetween(upper, lower));
  const settled = settle(state, state.changes(printRegion(state, region).changes), own, window);
  return settled === null || isGrow(settled) ? settled : { changes: settled.changes };
}

/** The items marked on lines that are `gone`, marked on the first line they
 *  keep. Where that line starts an item of its own, it moves out of them. */
function moveMarkers(region: Region, gone: readonly ModelLine[], from: number): void {
  for (const item of gone.flatMap((line) => [...line.marks])) {
    const own = region.lines.slice(from).filter((line) => line.containers.includes(item));
    const heir = own.find((line) => line.leaf !== "blank");
    if (!heir) continue;
    if (heir.marks.size === 0 || markedOutside(heir, item, gone)) {
      heir.marks.add(item);
      heir.written = heir.containers.length;
    } else {
      for (const line of own) leave(line, item);
    }
  }
}

/** The markers on `line` are of items around `item`, moved there before it. */
const markedOutside = (line: ModelLine, item: Item, gone: readonly ModelLine[]): boolean =>
  [...line.marks].every((mark) => gone.some((other) => other.marks.has(mark)) && line.containers.indexOf(mark) < line.containers.indexOf(item));

function leave(line: ModelLine, item: Item): void {
  const at = line.containers.indexOf(item);
  line.containers = line.containers.filter((container) => container !== item);
  if (line.written > at) line.written -= 1;
}

function gapBetween(upper: ModelLine, lower: ModelLine): ModelLine {
  const containers: Container[] = [];
  for (let i = 0; i < upper.containers.length && upper.containers[i] === lower.containers[i]; i++) containers.push(upper.containers[i]);
  return { containers, marks: new Set(), text: "", written: containers.length, continuesParagraph: false, startsLeaf: false, endsLeaf: false, origin: null, source: null, leaf: "blank", read: null, spelled: null };
}
