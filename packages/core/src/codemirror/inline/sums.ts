/** Lookups in sorted lists, so that text with many styles costs no more for
 *  each character than text with few. */

/** `sums(list)[i]` is the sum of the first `i` of `list`. */
export function sums(list: readonly number[]): number[] {
  const totals = [0];
  for (const each of list) totals.push(totals[totals.length - 1] + each);
  return totals;
}

/** How many of the first `length` places `test` holds for, where it holds for
 *  none after the first it fails. */
export function countWhile(length: number, test: (index: number) => boolean): number {
  let [low, high] = [0, length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (test(middle)) low = middle + 1;
    else high = middle;
  }
  return low;
}
