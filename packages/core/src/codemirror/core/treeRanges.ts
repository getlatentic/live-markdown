/**
 * Ranges read off the syntax tree (tables, diagrams, code blocks), kept up
 * to date edit by edit. Reading the whole tree again on every key costs time
 * in step with the document's length; here only the part an edit can have
 * changed is read again (`editedBlocks`), and the rest moves with the text.
 */
import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Range, RangeSet, type RangeValue, type Transaction } from "@codemirror/state";

import { blockStartAt, editedBlocks, holdsBlocks, type Span } from "./editedBlocks";

type Tree = ReturnType<typeof syntaxTree>;

/** What a reader found in a span, and the span widened to the nodes it
 *  read whole: what stood there before is replaced by what was found. */
export interface Found<T extends RangeValue> {
  ranges: Range<T>[];
  span: Span;
}

export type Reader<T extends RangeValue> = (state: EditorState, tree: Tree, span: Span) => Found<T>;

/** Everything `read` finds in the document, as far as it is parsed. */
export function readAll<T extends RangeValue>(state: EditorState, read: Reader<T>): RangeSet<T> {
  const tree = syntaxTree(state);
  return RangeSet.of(read(state, tree, { from: 0, to: tree.length }).ranges, true);
}

/** What a transaction may have changed: the blocks around each edit, and
 *  whatever the parser newly reached. Null when the tree changed in a way
 *  neither of those explains. */
function changedSpans(tr: Transaction, before: Tree, after: Tree): Span[] | null {
  const spans = editedBlocks(tr, before, after).map(({ now }) => now);
  // CodeMirror parses lazily: on a long document what lies below the parsed
  // region enters the tree only as the parser moves on.
  const stood = tr.changes.mapPos(Math.min(before.length, tr.startState.doc.length), -1);
  if (after.length > stood) spans.push({ from: blockStartAt(after, stood), to: after.length });
  else if (!tr.docChanged) return null;
  return spans;
}

/** A range set after a transaction, with the values it dropped and took in. */
export interface ReadChanges<T extends RangeValue> {
  ranges: RangeSet<T>;
  removed: T[];
  added: T[];
}

/** `value` after `tr`, with the values it dropped and took in: unchanged
 *  when neither the text nor the tree changed. Mapping drops a range whose
 *  text was deleted, or moves it onto text replacing it, so those ranges are
 *  taken out before the mapping. */
export function readChanges<T extends RangeValue>(value: RangeSet<T>, tr: Transaction, read: Reader<T>): ReadChanges<T> {
  const before = syntaxTree(tr.startState);
  const after = syntaxTree(tr.state);
  if (!tr.docChanged && before === after) return { ranges: value, removed: [], added: [] };
  const spans = changedSpans(tr, before, after);
  if (!spans) {
    const ranges = readAll(tr.state, read);
    return { ranges, removed: valuesOf(value), added: valuesOf(ranges) };
  }
  const { kept, deleted } = withoutDeleted(value, tr);
  const changes = replaceIn(tr.docChanged ? kept.map(tr.changes) : kept, tr.state, after, read, spans);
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

/** `value` with what stands in each of `spans` read again from `state`. */
export function readAgain<T extends RangeValue>(value: RangeSet<T>, state: EditorState, read: Reader<T>, spans: readonly Span[]): RangeSet<T> {
  return replaceIn(value, state, syntaxTree(state), read, spans).ranges;
}

function replaceIn<T extends RangeValue>(value: RangeSet<T>, state: EditorState, tree: Tree, read: Reader<T>, spans: readonly Span[]): ReadChanges<T> {
  const removed: T[] = [];
  const added: T[] = [];
  let ranges = value;
  for (const span of spans) {
    const found = read(state, tree, span);
    const { from, to } = found.span;
    const keep = (rangeFrom: number, rangeTo: number, kept: T): boolean => rangeTo < from || rangeFrom > to || (removed.push(kept), false);
    ranges = ranges.update({ filterFrom: from, filterTo: to, filter: keep, add: found.ranges, sort: true });
    for (const range of found.ranges) added.push(range.value);
  }
  return { ranges, removed, added };
}

function valuesOf<T extends RangeValue>(set: RangeSet<T>): T[] {
  const values: T[] = [];
  for (const cursor = set.iter(); cursor.value; cursor.next()) values.push(cursor.value);
  return values;
}

/** A reader of the block nodes named `name`: each gives its ranges, and is
 *  read whole, so the span widens to it. The walk goes into blocks that hold
 *  blocks only, never into a paragraph's inline content. */
export function nodesNamed<T extends RangeValue>(name: string, rangesOf: (state: EditorState, node: ReturnType<Tree["resolveInner"]>) => Range<T>[]): Reader<T> {
  return (state, tree, span) => {
    const ranges: Range<T>[] = [];
    const widened = { ...span };
    tree.iterate({
      from: span.from,
      to: span.to,
      enter(node) {
        if (node.name !== name) return holdsBlocks(node.type);
        widened.from = Math.min(widened.from, node.from);
        widened.to = Math.max(widened.to, node.to);
        ranges.push(...rangesOf(state, node.node));
        return false;
      },
    });
    return { ranges, span: widened };
  };
}
