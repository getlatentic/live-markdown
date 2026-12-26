import { syntaxTree } from "@codemirror/language";
import { type EditorState, StateField, type Range, type Transaction } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";

import { drawnBlocks } from "../core/drawnBlocks";
import { type Span } from "../core/editedBlocks";
import { inlineScanRulesFacet } from "../core/inlineScan";
import { linkDefinitions, referenceKey } from "../core/linkResolution";
import { treeEdits } from "../core/treeEdits";
import { nodesNamed, readAgain, readAll, readChanges, type ReadChanges } from "../core/treeRanges";
import { readTable, type TableModel } from "./tableModel";
import { TableWidgetV2 } from "../tablev2/tableWidgetV2";
import { TableRuns } from "./tableRuns";

/** A table as a block widget, with the labels its cells refer to: a cell
 *  draws `[label]` as a link only while the document defines the label. */
function drawn(model: TableModel, references: ReadonlySet<string>): Range<Decoration> {
  return Decoration.replace({ widget: new TableWidgetV2(model.data), block: true, references }).range(model.from, model.to);
}

type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]>;

/** The labels the links under `node` resolve on. */
function referencesIn(state: EditorState, node: SyntaxNode, keys = new Set<string>()): Set<string> {
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name !== "Link") referencesIn(state, child, keys);
    else {
      const key = referenceKey(child, state);
      if (key !== null) keys.add(key);
    }
  }
  return keys;
}

const tables = nodesNamed<Decoration>("Table", (state, node) => {
  const model = readTable(state, node);
  return model ? [drawn(model, referencesIn(state, node))] : [];
});

/** Every table of the document, read from nothing. */
export const allTables = (state: EditorState): DecorationSet => readAll(state, tables);

/** The tables, and the same tables in runs by the labels they refer to. */
interface Tables {
  drawn: DecorationSet;
  runs: TableRuns;
}

/** The labels that gained their first definition or lost their last. */
function labelsFlipped(tr: Transaction): ReadonlySet<string> {
  const before = tr.startState.field(linkDefinitions, false);
  const after = tr.state.field(linkDefinitions, false);
  return before && after && before.labels !== after.labels ? after.flipped : NONE;
}

const NONE: ReadonlySet<string> = new Set();

/**
 * The tables to draw again because a label they refer to gained or lost its
 * definition: `now` those the tree reaches, read in this transaction, and
 * `later` the rest, read once a tree reaches them. Read from a tree that
 * stops short, a table would be dropped, and nothing would read it again.
 */
interface Redraws {
  now: readonly Span[];
  later: readonly Span[];
}

const mapSpan = (span: Span, tr: Transaction): Span => ({ from: tr.changes.mapPos(span.from, 1), to: tr.changes.mapPos(span.to, -1) });

const tableRedraws: StateField<Redraws> = StateField.define<Redraws>({
  create: () => ({ now: [], later: [] }),
  update(value, tr) {
    const flipped = labelsFlipped(tr);
    if (!value.later.length && !flipped.size) return value.now.length ? { now: [], later: [] } : value;
    const waiting = value.later.map((span) => mapSpan(span, tr));
    const tables = tr.startState.field(tableState);
    const fresh = flipped.size ? tables.runs.referring(tables.drawn, flipped).map((span) => mapSpan(span, tr)) : [];
    const { reach } = tr.state.field(treeEdits);
    const all = [...waiting, ...fresh];
    return { now: all.filter((span) => span.to <= reach), later: all.filter((span) => span.to > reach) };
  },
});

/** Where the reads drew tables, in the document after the transaction. */
const drawnIn = (...reads: (ReadChanges<Decoration> | null)[]): Span[] => reads.flatMap((read) => (read?.read && read.added.length ? read.read : []));

/** Whether the reads drew more tables than they dropped. */
const grew = (...reads: (ReadChanges<Decoration> | null)[]): boolean => reads.reduce((net, read) => net + (read ? read.added.length - read.removed.length : 0), 0) > 0;

function readTables(state: EditorState): Tables {
  const drawn = allTables(state);
  return { drawn, runs: TableRuns.of(drawn) };
}

const tableState: StateField<Tables> = StateField.define<Tables>({
  create: readTables,
  update: (value, tr) => {
    // Cells render the text extensions find with these rules, so tables drawn under others are stale.
    if (tr.startState.facet(inlineScanRulesFacet) !== tr.state.facet(inlineScanRulesFacet)) return readTables(tr.state);
    const read = readChanges(value.drawn, tr, tables);
    const { now } = tr.state.field(tableRedraws);
    const again = now.length ? readAgain(read.ranges, tr.state, tables, now) : null;
    if (!again && read.ranges === value.drawn) return value;
    const drawn = again ? again.ranges : read.ranges;
    const runs = read.read ? value.runs.after(drawn, tr.changes, drawnIn(read, again), grew(read, again)) : TableRuns.of(drawn);
    return { drawn, runs };
  },
});

/** Each table is drawn over its source and is one atomic block: the caret,
 *  clicks and selection skip over it instead of landing on its hidden
 *  `| … |` source, where Backspace would edit a hidden pipe and corrupt the
 *  grid (and eat the blank-line separator). */
export const tableField: StateField<DecorationSet> = StateField.define<DecorationSet>({
  create: (state) => state.field(tableState).drawn,
  update: (_value, tr) => tr.state.field(tableState).drawn,
  provide: (f) => [treeEdits, tableRedraws, tableState, EditorView.decorations.from(f), EditorView.atomicRanges.of((view) => view.state.field(f)), drawnBlocks.of((state) => state.field(f))],
});
