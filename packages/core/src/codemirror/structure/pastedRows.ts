/**
 * Where the lines of a paste stand: `paste_reads` and `paste_inside_reads`
 * of `BlockPrefix.lean` prove the rule for an item. An item at the paste's margin follows the item
 * it lands in, with that list's marker; every other line stands in the
 * containers it had, inside the ones it lands in. The first item that is
 * neither ends the list.
 */

import type { Container, Item, ModelLine } from "./model";
import { ORDERED_MARKER } from "./markers";
import { newItemAfter, nextMarker } from "./splitItem";

export interface Placed {
  rows: ModelLine[];
  /** The last pasted item that follows the one the paste lands in, or that one. */
  lastItem: Item | null;
}

type Place = (containers: readonly Container[]) => Container[];

/** A pasted line, to be written from `containers`. */
export const rowIn = (line: ModelLine, containers: Container[], marks: Set<Item>): ModelLine => ({
  ...line,
  containers,
  marks,
  written: containers.length,
  origin: null,
  source: null,
  read: null,
  spelled: null,
});

/** The rows of `lines`, pasted under a line in the containers `base`, whose
 *  text took in the first line of the paste, with its containers `gone`. */
export function placeRows(lines: readonly ModelLine[], base: readonly Container[], gone: readonly Container[]): Placed {
  const own = base[base.length - 1];
  if (own?.kind !== "item") return { rows: within(startingAtOne(lines, gone), base, gone), lastItem: null };
  const outer = base.slice(0, -1);
  const items = new Map<Container, Item>();
  let last: Item = own;
  // Pasted text goes on in the item it lands in up to the first pasted item.
  const joinsItem = gone.length === 1 && gone[0].kind === "item";
  if (joinsItem) items.set(gone[0], own);
  const isGone = new Set(joinsItem ? [] : gone);
  let ended: Place | null = null;
  const rows = lines.map((line) => {
    const containers = line.containers.filter((container) => !isGone.has(container));
    const [first, ...more] = containers;
    if (ended) return rowIn(line, ended(containers), line.marks);
    if (line.leaf === "blank" && !first) return rowIn(line, [...(items.size > 0 ? outer : base)], new Set());
    if (first?.kind === "item" && line.marks.has(first)) {
      last = newItemAfter(last);
      items.set(first, last);
    }
    const item = first && items.get(first);
    if (item) return rowIn(line, [...outer, item, ...more], new Set([...line.marks].map((mark) => (mark === first ? item : mark))));
    const around = items.size > 0 ? outer : base;
    if (first || items.size > 0) ended = (inside) => [...around, ...inside];
    return rowIn(line, [...around, ...containers], line.marks);
  });
  return { rows, lastItem: last };
}

/** `lines` with the list whose first item, `gone`, stays behind numbered from
 *  one: under a line of text no other number starts a list. */
function startingAtOne(lines: readonly ModelLine[], [gone]: readonly Container[]): readonly ModelLine[] {
  if (gone?.kind !== "item" || !gone.list.ordered) return lines;
  let marker = gone.marker.replace(ORDERED_MARKER, "0$2");
  for (const item of gone.list.items) if (item !== gone) item.marker = marker = nextMarker(marker);
  return lines;
}

/** The rows of `lines`, each in the containers it had, inside `base`. */
export function within(lines: readonly ModelLine[], base: readonly Container[], gone: readonly Container[] = []): ModelLine[] {
  return lines.map((line) => rowIn(line, [...base, ...line.containers.filter((container) => !gone.includes(container))], new Set([...line.marks].filter((mark) => !gone.includes(mark)))));
}
