/**
 * Positions mapped through a change set by binary search over its changed
 * ranges. `ChangeDesc.mapPos` scans every section of the set, so a key that
 * changes every item of a long list and then maps a position per item would
 * take time in the square of the list's length.
 */
import { ChangeSet, type ChangeDesc, MapMode } from "@codemirror/state";

export class ChangeMapper {
  /** Each changed range, separately: from and to before, from and to after. */
  private readonly ranges: number[] = [];
  /** The document's length before the changes; `ChangeDesc.length` sums
   *  every section each time it is read. */
  private readonly length: number;

  constructor(changes: ChangeDesc) {
    this.length = changes.length;
    changes.iterChangedRanges((fromA, toA, fromB, toB) => void this.ranges.push(fromA, toA, fromB, toB), true);
  }

  /** As `changes.mapPos(pos, assoc, mode)`. */
  mapPos(pos: number, assoc?: number): number;
  mapPos(pos: number, assoc: number, mode: MapMode): number | null;
  mapPos(pos: number, assoc = -1, mode: MapMode = MapMode.Simple): number | null {
    const first = this.firstEndingAtOrAfter(pos);
    const shift = first === 0 ? 0 : this.at(first - 1, 3) - this.at(first - 1, 1);
    const touching: { from: number; to: number; insert: string }[] = [];
    for (let i = first; i < this.ranges.length / 4 && this.at(i, 0) <= pos; i++) {
      touching.push({ from: this.at(i, 0), to: this.at(i, 1), insert: " ".repeat(this.at(i, 3) - this.at(i, 2)) });
    }
    if (touching.length === 0) return pos + shift;
    const mapped = ChangeSet.of(touching, this.length).mapPos(pos, assoc, mode);
    return mapped === null ? null : mapped + shift;
  }

  /** The first range whose end, before the changes, is at or after `pos`. */
  private firstEndingAtOrAfter(pos: number): number {
    let low = 0;
    let high = this.ranges.length / 4;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.at(middle, 1) < pos) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  private at(range: number, field: number): number {
    return this.ranges[range * 4 + field];
  }
}
