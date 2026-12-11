/**
 * What a key may change in how a document reads. The lines the key acts on
 * are its own; every other line must read as it did, as CommonMark reads it
 * (`reading.ts`): the same kind of block, in as many quotes, an item still
 * an item of its kind, and its numbers counting on (spec §8.2e). Tests
 * only.
 */

import type { ChangeSet } from "@codemirror/state";

import { read, type ReadItem, type Reading } from "./reading";

/** One key pressed on a document. */
export interface KeyRun {
  readonly before: string;
  readonly after: string;
  readonly changes: ChangeSet;
  /** The lines of `before` the key acts on, from 1, inclusive. */
  readonly own: { readonly from: number; readonly to: number };
  /** Tab and Shift-Tab move items between lists by design. */
  readonly moves: boolean;
  /** The key acts on a fence's line, so the code after it may read as
   *  something else; its text must still stay. */
  readonly onFence: boolean;
}

/** A line's quote marks, indent, list marker and task box. */
export const LINE_PREFIX = /^[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])(?:[ \t]+\[[ xX]\])?[ \t]*)?/;

/** One way the key changed a line it does not act on. */
export interface Violation {
  readonly line: number;
  readonly rule: string;
  readonly detail: string;
}

/** A line of each reading, the same line of the document. */
interface Pair {
  readonly line: number;
  readonly afterLine: number;
}

export function readingViolations(run: KeyRun): Violation[] {
  const pairs = pairedLines(run);
  if (run.onFence) return pairs.flatMap((pair) => lineViolations(run, read(run.before), read(run.after), pair));
  const before = withoutItemsOn(read(run.before), (line) => line >= run.own.from && line <= run.own.to);
  const ownAfter = ownAfterLines(run, pairs);
  const after = withoutItemsOn(read(run.after), (line) => ownAfter.has(line));
  const found: Violation[] = [];
  for (const pair of pairs) found.push(...lineViolations(run, before, after, pair));
  found.push(...splitLists(run, before, after, pairs));
  found.push(...numbersNotCountingOn(run, before, after, pairs));
  return found;
}

/** The lines of `after` no line outside the key's own became. */
function ownAfterLines(run: KeyRun, pairs: readonly Pair[]): Set<number> {
  const kept = new Set(pairs.map((pair) => pair.afterLine));
  const own = new Set<number>();
  for (let line = 1; line <= run.after.split("\n").length; line++) if (!kept.has(line)) own.add(line);
  return own;
}

/** The reading with the items whose markers stand on `own` lines left out
 *  of every line's path: the key makes and removes those, and what is in
 *  them moves in or out with them. */
function withoutItemsOn(reading: Reading, own: (line: number) => boolean): Reading {
  const gone = new Set([...reading.items.values()].filter((item) => own(item.line)).map((item) => item.id));
  if (gone.size === 0) return reading;
  const lines = reading.lines.map((line) => ({ ...line, path: line.path.filter((part) => part === ">" || !gone.has(part)) }));
  return { ...reading, lines };
}

/** Each line outside the key's own, with the line it is after the key. */
function pairedLines(run: KeyRun): Pair[] {
  const lines = run.before.split("\n");
  const pairs: Pair[] = [];
  let from = 0;
  for (let n = 1; n <= lines.length; n++) {
    if (n < run.own.from || n > run.own.to) pairs.push({ line: n, afterLine: lineAt(run.after, run.changes.mapPos(from, 1)) });
    from += lines[n - 1].length + 1;
  }
  return pairs;
}

/** A line's text after its prefix. */
function textOf(doc: string, line: number): string {
  const text = doc.split("\n")[line - 1] ?? "";
  return text.slice(LINE_PREFIX.exec(text)![0].length);
}

function lineAt(doc: string, pos: number): number {
  let line = 1;
  for (let i = doc.indexOf("\n"); i >= 0 && i < pos; i = doc.indexOf("\n", i + 1)) line++;
  return line;
}

const quotes = (path: readonly (">" | number)[]): number => path.filter((part) => part === ">").length;
const items = (path: readonly (">" | number)[]): number => path.length - quotes(path);

function lineViolations(run: KeyRun, before: Reading, after: Reading, { line, afterLine }: Pair): Violation[] {
  const was = before.lines[line - 1];
  const is = after.lines[afterLine - 1];
  const found: Violation[] = [];
  const say = (rule: string, detail: string) => found.push({ line, rule, detail });
  const text = textOf(run.before, line);
  if (!textOf(run.after, afterLine).endsWith(text)) say("lost", `${JSON.stringify(text)} is gone`);
  if (run.onFence) return found;
  if (was.leaf !== "blank") {
    if (was.leaf !== is.leaf) say("kind", `${was.leaf} became ${is.leaf}`);
    if (quotes(was.path) !== quotes(is.path)) say("quotes", `${quotes(was.path)} quotes became ${quotes(is.path)}`);
    if (!run.moves && items(was.path) !== items(is.path)) say("depth", `${items(was.path)} items deep became ${items(is.path)}`);
  }
  const item = before.itemOnLine.get(line);
  const now = after.itemOnLine.get(afterLine);
  if (item && !now) say("item", "an item became text");
  if (!item && now && was.leaf !== "blank") say("item", "text became an item");
  if (item && now && (item.ordered !== now.ordered || item.delimiter !== now.delimiter)) say("item", "an item changed its kind of list");
  if (item?.number != null && now?.number != null && !shownNumberFollows(item, now) && sameFirstItem(before, after, item, now, run)) {
    say("shown number", `shown as ${item.number}, now ${now.number}`);
  }
  return found;
}

/** The number GitHub shows stays, or moves by as many items as now stand
 *  before the item in its list, more or fewer. */
function shownNumberFollows(item: ReadItem, now: ReadItem): boolean {
  return now.number === item.number || now.number === item.number! + now.index - item.index;
}

/** The item's list starts with the same item as it did: a list's shown
 *  numbers count from its first item's, so they follow a new first item. */
function sameFirstItem(before: Reading, after: Reading, item: ReadItem, now: ReadItem, run: KeyRun): boolean {
  const first = (reading: Reading, of: ReadItem) => [...reading.items.values()].find((other) => other.list === of.list && other.index === 0)!;
  const lines = run.before.split("\n");
  const start = lines.slice(0, first(before, item).line - 1).reduce((sum, line) => sum + line.length + 1, 0);
  return lineAt(run.after, run.changes.mapPos(start, 1)) === first(after, now).line;
}

/** Items next to each other in one list, neither of them the key's, stay
 *  in one list. */
function splitLists(run: KeyRun, before: Reading, after: Reading, pairs: readonly Pair[]): Violation[] {
  if (run.moves) return [];
  const afterLineOf = new Map(pairs.map((pair) => [pair.line, pair.afterLine]));
  const found: Violation[] = [];
  const byList = listsOf(before);
  for (const list of byList.values()) {
    for (let i = 1; i < list.length; i++) {
      const [a, b] = [afterLineOf.get(list[i - 1].line), afterLineOf.get(list[i].line)];
      if (a === undefined || b === undefined) continue;
      const [x, y] = [after.itemOnLine.get(a), after.itemOnLine.get(b)];
      if (x && y && x.list !== y.list) found.push({ line: list[i].line, rule: "split", detail: `split from the item on line ${list[i - 1].line}` });
    }
  }
  return found;
}

function listsOf(reading: Reading): Map<number, ReadItem[]> {
  const lists = new Map<number, ReadItem[]>();
  for (const item of reading.items.values()) {
    if (!lists.has(item.list)) lists.set(item.list, []);
    lists.get(item.list)!.push(item);
  }
  for (const list of lists.values()) list.sort((a, b) => a.index - b.index);
  return lists;
}

/** The written numbers count on: an ordered item that is not the key's
 *  stands one past the item before it, or repeats it in a list that
 *  repeats, or keeps the number it had after the item it had, or keeps a
 *  number whose count would change its width. */
function numbersNotCountingOn(run: KeyRun, before: Reading, after: Reading, pairs: readonly Pair[]): Violation[] {
  const beforeLineOf = new Map(pairs.map((pair) => [pair.afterLine, pair.line]));
  const written = (doc: string, item: ReadItem) => writtenNumber(doc, item);
  const found: Violation[] = [];
  for (const list of listsOf(after).values()) {
    for (let i = 1; i < list.length; i++) {
      const [previous, item] = [list[i - 1], list[i]];
      const line = beforeLineOf.get(item.line);
      if (!item.ordered || line === undefined) continue;
      const [n, p] = [written(run.after, item), written(run.after, previous)];
      if (n === null || p === null || n === p + 1 || n === p || String(n).length !== String(p + 1).length) continue;
      if (keptPlace(run, before, beforeLineOf, line, previous, n, p)) continue;
      found.push({ line, rule: "count on", detail: `written ${n} after ${p}` });
    }
  }
  return found;
}

/** The item keeps the number it had, after the item it had before it,
 *  which kept its own. */
function keptPlace(run: KeyRun, before: Reading, beforeLineOf: ReadonlyMap<number, number>, line: number, previous: ReadItem, n: number, p: number): boolean {
  const was = before.itemOnLine.get(line);
  const previousLine = beforeLineOf.get(previous.line);
  if (!was || previousLine === undefined || was.index === 0) return false;
  const wasPrevious = [...before.items.values()].find((other) => other.list === was.list && other.index === was.index - 1);
  return wasPrevious?.line === previousLine && writtenNumber(run.before, was) === n && writtenNumber(run.before, wasPrevious) === p;
}

/** The digits written at the item's marker. */
function writtenNumber(doc: string, item: ReadItem): number | null {
  const text = doc.split("\n")[item.line - 1] ?? "";
  const column = item.id % 1000;
  const digits = /^\d+/.exec(text.slice(column - 1))?.[0];
  return digits === undefined ? null : Number(digits);
}
