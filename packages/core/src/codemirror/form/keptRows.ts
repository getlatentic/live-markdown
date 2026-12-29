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
  const kept = after.map((question, at) => {
    if (at < start) return at;
    if (at >= after.length - end) return at + before.length - after.length;
    const found = [...left].find((was) => before[was].label === question.label) ?? -1;
    left.delete(found);
    return found;
  });
  return before.length === after.length ? kept.map((was, at) => (was === -1 && left.has(at) ? at : was)) : kept;
}
