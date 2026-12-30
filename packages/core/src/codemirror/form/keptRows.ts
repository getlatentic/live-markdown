import type { Question } from "./formText";

const isSame = (a: Question, b: Question): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * For each question of `after`, the one of `before` that it is, or -1. The
 * note can change above a field that is typed in, and the field stays with its
 * question. One whose label changed is known by its place among the others.
 */
export function keptRows(before: readonly Question[], after: readonly Question[]): number[] {
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && isSame(before[start], after[start])) start++;
  let end = 0;
  while (end < shorter - start && isSame(before[before.length - 1 - end], after[after.length - 1 - end])) end++;
  const left = new Set(Array.from({ length: before.length - start - end }, (_, i) => start + i));
  const kept = after.map((_question, at) => (at < start ? at : at >= after.length - end ? at + before.length - after.length : -1));
  const match = (isIt: (was: number, at: number) => boolean): void =>
    kept.forEach((known, at) => {
      if (known !== -1) return;
      kept[at] = [...left].find((was) => isIt(was, at)) ?? -1;
      left.delete(kept[at]);
    });
  match((was, at) => isSame(before[was], after[at]));
  match((was, at) => before[was].label === after[at].label);
  if (before.length === after.length) match((was, at) => was === at);
  return kept;
}
