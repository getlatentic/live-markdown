/**
 * Ranges read off the syntax tree (tables, diagrams, code blocks), kept up
 * to date edit by edit. Reading the whole tree again on every key costs time
 * in step with the document's length; here only the part an edit can have
 * changed is read again (`treeEdits`), and the rest moves with the text.
 * A field that reads through here provides `treeEdits`.
 */
import { type EditorState, type Range, RangeSet, type RangeValue, type Transaction } from "@codemirror/state";

import { holdsBlocks, type Span } from "./editedBlocks";
import { parsedSoFar } from "./treeAt";
import { type TreeEdits, treeEdits } from "./treeEdits";
import { visitRange } from "./visitRange";

type Tree = TreeEdits["tree"];

/** What a reader found in a span, and the span widened to the nodes it
 *  read whole: what stood there before is replaced by what was found. */
export interface Found<T extends RangeValue> {
  ranges: Range<T>[];
  span: Span;
}

export type Reader<T extends RangeValue> = (state: EditorState, tree: Tree, span: Span) => Found<T>;

/** Everything `read` finds in the document, as far as it is parsed. */
export function readAll<T extends RangeValue>(state: EditorState, read: Reader<T>): RangeSet<T> {
  const { tree } = parsedSoFar(state);
  return RangeSet.of(read(state, tree, { from: 0, to: tree.length }).ranges, true);
}

/** A range set after a transaction, with the values it dropped and took in
 *  and the spans it read again: null when it read the whole document. */
export interface ReadChanges<T extends RangeValue> {
  ranges: RangeSet<T>;
  removed: T[];
  added: T[];
  read: Span[] | null;
}

/** `value` after `tr`, with the values it dropped and took in: what
 *  `treeEdits` names is read again, and the rest moves with the text.
 *  Mapping drops a range whose text was deleted, or moves it onto text
 *  replacing it, so those ranges are taken out before the mapping. */
export function readChanges<T extends RangeValue>(value: RangeSet<T>, tr: Transaction, read: Reader<T>): ReadChanges<T> {
  const { tree, spans } = tr.state.field(treeEdits);
  if (!tr.docChanged && spans?.length === 0) return { ranges: value, removed: [], added: [], read: [] };
  if (!spans) {
    const ranges = readAll(tr.state, read);
    return { ranges, removed: valuesOf(value), added: valuesOf(ranges), read: null };
  }
  const { kept, deleted } = value.size === 0 ? { kept: value, deleted: [] } : withoutDeleted(value, tr);
  const changes = replaceIn(tr.docChanged && kept.size > 0 ? kept.map(tr.changes) : kept, tr.state, tree, read, spans);
  return { ...changes, removed: [...deleted, ...changes.removed] };
}

/** `value` without the ranges whose whole text `tr` deletes or replaces,
 *  and the values of those ranges. */
function withoutDeleted<T extends RangeValue>(value: RangeSet<T>, tr: Transaction): { kept: RangeSet<T>; deleted: T[] } {
  const deleted: T[] = [];
  let kept = value;
  tr.changes.iterChangedRanges((fromA, toA) => {
    if (toA > fromA) kept = kept.update({ filterFrom: fromA, filterTo: toA, filter: (from, to, range) => from < fromA || to > toA || (deleted.push(range), false) });
  });
  return { kept, deleted };
}

/** `value` after `tr`: unchanged when neither the text nor the tree changed. */
export function readAfter<T extends RangeValue>(value: RangeSet<T>, tr: Transaction, read: Reader<T>): RangeSet<T> {
  return readChanges(value, tr, read).ranges;
}

/** `value` with what stands in each of `spans` read again from `state`,
 *  and the values it dropped and took in. */
export function readAgain<T extends RangeValue>(value: RangeSet<T>, state: EditorState, read: Reader<T>, spans: readonly Span[]): ReadChanges<T> {
  return replaceIn(value, state, parsedSoFar(state).tree, read, spans);
}

function replaceIn<T extends RangeValue>(value: RangeSet<T>, state: EditorState, tree: Tree, read: Reader<T>, spans: readonly Span[]): ReadChanges<T> {
  const removed: T[] = [];
  const added: T[] = [];
  const widened: Span[] = [];
  let ranges = value;
  for (const span of spans) {
    const found = read(state, tree, span);
    const { from, to } = found.span;
    widened.push(found.span);
    if (ranges.size === 0 && found.ranges.length === 0) continue;
    const keep = (rangeFrom: number, rangeTo: number, kept: T): boolean => rangeTo < from || rangeFrom > to || (removed.push(kept), false);
    ranges = ranges.update({ filterFrom: from, filterTo: to, filter: keep, add: found.ranges, sort: true });
    for (const range of found.ranges) added.push(range.value);
  }
  return { ranges, removed, added, read: widened };
}

function valuesOf<T extends RangeValue>(set: RangeSet<T>): T[] {
  const values: T[] = [];
  for (const cursor = set.iter(); cursor.value; cursor.next()) values.push(cursor.value);
  return values;
}

type SyntaxNode = ReturnType<Tree["resolveInner"]>;

/** The names of the blocks that are read off the tree. */
const readBlocks: string[] = [];

interface Walk extends Span {
  /** The blocks of each of `readBlocks`, as they were when it was made. */
  readonly found: readonly (readonly SyntaxNode[])[];
}

/** The last walk of a tree. Its readers ask for the same span one after
 *  another, so one walk serves them all. */
const walks = new WeakMap<Tree, Walk>();

/** The blocks that are read, from `from` to `to`. The walk goes into blocks
 *  that hold blocks only, never into a paragraph's inline content. */
function blocksIn(tree: Tree, from: number, to: number): Walk["found"] {
  const last = walks.get(tree);
  if (last && last.from === from && last.to === to && last.found.length === readBlocks.length) return last.found;
  const found: SyntaxNode[][] = readBlocks.map(() => []);
  visitRange(tree, from, to, (cursor) => {
    const at = readBlocks.indexOf(cursor.name);
    if (at !== -1) found[at].push(cursor.node);
    return holdsBlocks(cursor.type);
  });
  walks.set(tree, { from, to, found });
  return found;
}

/** A reader of the block nodes named `name`: each gives its ranges, and is
 *  read whole, with any of its name in it, so the span widens to it. A block's
 *  range can start in front of its node, at the marks of the quote it is in,
 *  so whole lines are read. */
export function nodesNamed<T extends RangeValue>(name: string, rangesOf: (state: EditorState, node: SyntaxNode) => Range<T>[]): Reader<T> {
  if (!readBlocks.includes(name)) readBlocks.push(name);
  const at = readBlocks.indexOf(name);
  return (state, tree, span) => {
    const ranges: Range<T>[] = [];
    const widened = { ...span };
    const to = state.doc.lineAt(Math.min(span.to, state.doc.length)).to;
    let readTo = -1;
    for (const node of blocksIn(tree, span.from, to)[at]) {
      if (node.from < readTo) continue;
      readTo = node.to;
      widened.from = Math.min(widened.from, node.from);
      widened.to = Math.max(widened.to, node.to);
      ranges.push(...rangesOf(state, node));
    }
    return { ranges, span: widened };
  };
}
