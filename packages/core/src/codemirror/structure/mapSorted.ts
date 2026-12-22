/**
 * Map many positions through one change set in a single pass. `mapPos`
 * scans the change set's sections from the start on every call, so mapping
 * every line of a list through the changes that renumber it costs the
 * square of the list; positions in order need one walk.
 */

import type { ChangeDesc } from "@codemirror/state";

/** `positions`, in ascending order, each as `changes.mapPos(pos, assoc)` maps it. */
export function mapSorted(changes: ChangeDesc, positions: readonly number[], assoc: -1 | 1): number[] {
  const ranges: { fromA: number; toA: number; fromB: number; toB: number }[] = [];
  changes.iterChangedRanges((fromA, toA, fromB, toB) => ranges.push({ fromA, toA, fromB, toB }), true);
  const mapped: number[] = [];
  let next = 0;
  let shift = 0;
  for (const pos of positions) {
    // Pass every change that ends before `pos`, and an insertion at it
    // that the position stays in front of only when associating backward.
    while (next < ranges.length && (ranges[next].toA < pos || (ranges[next].toA === pos && !(ranges[next].fromA === pos && assoc < 0)))) {
      shift = ranges[next].toB - ranges[next].toA;
      next++;
    }
    const range = ranges[next];
    if (range && range.fromA <= pos) mapped.push(pos === range.fromA || assoc < 0 ? range.fromB : range.toB);
    else mapped.push(pos + shift);
  }
  return mapped;
}
