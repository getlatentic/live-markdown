/**
 * What the state kept edit by edit (tables, diagrams, link definitions,
 * math) must read again after a transaction, worked out once for all of it.
 *
 * An edit's reach comes from comparing the tree before it with the tree after
 * it (`editedBlocks`), and that needs a tree after it that reaches past the
 * edit's effect. A parse cut short by its time budget can stop before: a span
 * read from it then stops at the tree's end and misses the edit, or runs to
 * the tree's end and covers most of the document. So the comparison is made
 * against the last tree that was right as far as the readers have read (the
 * settled tree), with every edit since; while no tree decides those edits
 * the readers only map what they hold, and once one does, they read the
 * spans it gives. A span already read is read again whenever a tree decides,
 * until one settles, which costs a span, not the document: an edit can undo
 * one the readers already read, and the edits since then compose to none.
 *
 * Text no reader has read yet is read as soon as the parser reaches it.
 */
import { type ChangeDesc, type ChangeSet, StateField, type Transaction } from "@codemirror/state";

import { editedBlocks, type Span } from "./editedBlocks";
import { parsedSoFar } from "./treeAt";

type Tree = ReturnType<typeof parsedSoFar>["tree"];

export interface TreeEdits {
  /** The tree to read the spans with. */
  readonly tree: Tree;
  /** How far `tree` is right. */
  readonly reach: number;
  /** What to read again after this transaction: these spans, or, when
   *  null, the whole document. */
  readonly spans: readonly Span[] | null;
  /** How far the readers have read. */
  readonly readTo: number;
  /** The last tree that was right as far as the readers had read. */
  readonly settled: Tree;
  /** The edits since `settled`, or null when there are none. */
  readonly since: ChangeSet | null;
  /** The spans the readers have read since `settled`, in order and apart. */
  readonly readSince: readonly Span[];
}

const settledOn = (tree: Tree, reach: number, readTo: number, spans: readonly Span[] | null): TreeEdits => ({
  tree,
  reach,
  spans,
  readTo,
  settled: tree,
  since: null,
  readSince: [],
});

/** `spans` in order, with those that touch joined. */
function joined(spans: readonly Span[]): Span[] {
  const sorted = [...spans].sort((a, b) => a.from - b.from);
  const out: Span[] = [];
  for (const span of sorted) {
    const last = out[out.length - 1];
    if (last && span.from <= last.to) out[out.length - 1] = { from: last.from, to: Math.max(last.to, span.to) };
    else out.push(span);
  }
  return out;
}

const mappedSpans = (spans: readonly Span[], changes: ChangeDesc): Span[] =>
  joined(spans.map(({ from, to }) => ({ from: changes.mapPos(from, -1), to: changes.mapPos(to, 1) })));

/** The spans `since` can have changed, with those read since the settled
 *  tree, or null when `tree` stops before the end of one of them. */
function decidedSpans(value: TreeEdits, since: ChangeSet, readSince: readonly Span[], tr: Transaction, tree: Tree, reach: number): Span[] | null {
  const doc = tr.state.doc;
  const edited = editedBlocks(since, doc, value.settled, tree).map(({ now }) => now);
  const spans = joined([...edited, ...readSince]);
  return spans.some((span) => reach < doc.length && span.to >= reach) ? null : spans;
}

/** Where in `span` the edits of `changes` put text, or took it away. */
function editsWithin(changes: ChangeSet, span: Span): Span[] {
  const edits: Span[] = [];
  changes.iterChangedRanges((_fromA, _toA, from, to) => {
    if (to >= span.from && from <= span.to) edits.push({ from, to });
  });
  return edits;
}

function treeEditsAfter(value: TreeEdits, tr: Transaction): TreeEdits {
  const { tree, reach } = parsedSoFar(tr.state);
  if (!tr.docChanged && tree === value.tree) return value.spans?.length === 0 ? value : { ...value, spans: [] };
  const since = value.since ? value.since.compose(tr.changes) : tr.docChanged ? tr.changes : null;
  // The tree changed with the text as it was, without moving on: a fenced
  // language arriving, say, which may have changed any of it.
  if (!since && reach <= value.reach) return settledOn(tree, reach, reach, null);
  const readTo = tr.changes.mapPos(value.readTo, -1);
  const readSince = mappedSpans(value.readSince, tr.changes);
  const decided = since ? decidedSpans(value, since, readSince, tr, tree, reach) : [];
  const spans = decided ?? [];
  // What the parser reached that no reader has read yet. A parse stops only
  // at the end of the top-level block it stops in, so readers saw the whole
  // of a block across `readTo` and need not read it again.
  const reached = reach > readTo ? { from: readTo, to: reach } : null;
  if (reached) spans.push(reached);
  const read = Math.max(readTo, reach);
  if (decided && reach >= readTo) return settledOn(tree, reach, read, spans);
  const editsRead = reached && since ? editsWithin(since, reached) : [];
  return { tree, reach, spans, readTo: read, settled: value.settled, since, readSince: joined([...readSince, ...(decided ?? []), ...editsRead]) };
}

/** Readers of the tree that keep their state edit by edit read
 *  `spans` from here; each provides this field (`provide: () => treeEdits`). */
export const treeEdits = StateField.define<TreeEdits>({
  create: (state) => {
    const { tree, reach } = parsedSoFar(state);
    return settledOn(tree, reach, reach, null);
  },
  update: treeEditsAfter,
});
