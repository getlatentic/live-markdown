/** What differs between two texts. */

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

const isHighSurrogate = (code: number): boolean => code >= 0xd800 && code < 0xdc00;
const isLowSurrogate = (code: number): boolean => code >= 0xdc00 && code < 0xe000;

/** What turns `before` into `after`, or null when they are the same. It never
 *  parts the two halves of one character. */
export function textChange(before: string, after: string): TextChange | null {
  if (before === after) return null;
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before.charCodeAt(start) === after.charCodeAt(start)) start++;
  if (start > 0 && isHighSurrogate(before.charCodeAt(start - 1))) start--;
  let end = 0;
  while (end < shorter - start && before.charCodeAt(before.length - 1 - end) === after.charCodeAt(after.length - 1 - end)) end++;
  if (end > 0 && isLowSurrogate(before.charCodeAt(before.length - end))) end--;
  return { from: start, to: before.length - end, insert: after.slice(start, after.length - end) };
}

interface Line {
  /** Where it starts in each text. */
  before: number;
  after: number;
  length: number;
}

/** What turns `before` into `after`, leaving alone the lines between two
 *  changes: a caret or an edit there keeps its place. In order, each against
 *  `before`. */
export function textChanges(before: string, after: string): TextChange[] {
  const ends: Line = { before: before.length, after: after.length, length: 0 };
  const changes: TextChange[] = [];
  let at = { before: 0, after: 0 };
  for (const line of [...keptLines(before, after), ends]) {
    const change = textChange(before.slice(at.before, line.before), after.slice(at.after, line.after));
    if (change) changes.push({ ...change, from: at.before + change.from, to: at.before + change.to });
    at = { before: line.before + line.length, after: line.after + line.length };
  }
  return changes;
}

/** The lines that are once in each text, but for those that moved past others. */
function keptLines(before: string, after: string): Line[] {
  const now = onceIn(after);
  const both = [...onceIn(before)].flatMap(([text, start]): Line[] => {
    const there = now.get(text);
    return there === undefined ? [] : [{ before: start, after: there, length: text.length }];
  });
  return longestInOrder(both);
}

/** Each line that is once in `text`, in order, with where it starts. */
function onceIn(text: string): Map<string, number> {
  const starts = new Map<string, number>();
  const repeated = new Set<string>();
  let start = 0;
  for (const line of text.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
    if (starts.has(line)) repeated.add(line);
    else starts.set(line, start);
    start += line.length;
  }
  for (const line of repeated) starts.delete(line);
  return starts;
}

/** The most of `lines`, which are in the order of the text before, that are in
 *  order in the text after too. */
function longestInOrder(lines: Line[]): Line[] {
  // At n, the line that ends a run of n + 1 the earliest.
  const last: number[] = [];
  const previous = lines.map((line, index) => {
    let low = 0;
    let high = last.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (lines[last[middle]].after < line.after) low = middle + 1;
      else high = middle;
    }
    last[low] = index;
    return low > 0 ? last[low - 1] : -1;
  });
  const kept: Line[] = [];
  for (let index = last.length > 0 ? last[last.length - 1] : -1; index >= 0; index = previous[index]) kept.push(lines[index]);
  return kept.reverse();
}
