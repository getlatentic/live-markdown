import { syntaxTree } from "@codemirror/language";
import { type EditorState, StateField, type Range, type Transaction } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";

import { type Span } from "../core/editedBlocks";
import { LabelCounts } from "../core/labelCounts";
import { linkDefinitions, referenceKey } from "../core/linkResolution";
import { treeEdits } from "../core/treeEdits";
import { nodesNamed, readAgain, readAll, readChanges } from "../core/treeRanges";
import { readTable, type TableModel } from "./tableModel";
import { TableWidgetV2 } from "../tablev2/tableWidgetV2";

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

const referencesOf = (table: Decoration): ReadonlySet<string> => table.spec.references;

/**
 * The tables, with how many of them refer to each label. A key in a
 * definition's label makes one label lose its definition and another gain
 * one, and the tables to draw again are those that refer to either. Kept
 * from the tables each transaction drops and takes in, the counts cost what
 * the edit costs, and a label no table refers to costs nothing.
 */
interface Tables {
  drawn: DecorationSet;
  referring: LabelCounts;
}

/** `counts` with the references of `removed` taken out and of `added` put in. */
function counted(counts: LabelCounts, removed: readonly Decoration[], added: readonly Decoration[]): LabelCounts {
  let next = counts;
  for (const table of removed) for (const label of referencesOf(table)) next = next.with(label, next.count(label) - 1);
  for (const table of added) for (const label of referencesOf(table)) next = next.with(label, next.count(label) + 1);
  return next;
}

function tablesOf(drawn: DecorationSet): Tables {
  const all: Decoration[] = [];
  for (const cursor = drawn.iter(); cursor.value; cursor.next()) all.push(cursor.value);
  return { drawn, referring: counted(LabelCounts.empty, [], all) };
}

/** The labels that gained their first definition or lost their last. */
function labelsFlipped(tr: Transaction): ReadonlySet<string> {
  const before = tr.startState.field(linkDefinitions, false);
  const after = tr.state.field(linkDefinitions, false);
  return before && after && before.labels !== after.labels ? after.flipped : NONE;
}

const NONE: ReadonlySet<string> = new Set();

/**
 * Where the tables that refer to one of `labels` stand. Only a label some
 * table refers to sends this through the tables, and then the tables it
 * finds are drawn again anyway.
 */
function referring(tables: Tables, labels: ReadonlySet<string>): Span[] {
  const wanted = [...labels].filter((label) => tables.referring.count(label) > 0);
  const spans: Span[] = [];
  if (!wanted.length) return spans;
  for (const cursor = tables.drawn.iter(); cursor.value; cursor.next()) {
    const references = referencesOf(cursor.value);
    for (const label of wanted) {
      if (!references.has(label)) continue;
      spans.push({ from: cursor.from, to: cursor.to });
      break;
    }
  }
  return spans;
}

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
    const fresh = flipped.size ? referring(tr.startState.field(tableState), flipped).map((span) => mapSpan(span, tr)) : [];
    const { reach } = tr.state.field(treeEdits);
    const all = [...waiting, ...fresh];
    return { now: all.filter((span) => span.to <= reach), later: all.filter((span) => span.to > reach) };
  },
});

const tableState: StateField<Tables> = StateField.define<Tables>({
  create: (state) => tablesOf(allTables(state)),
  update: (value, tr) => {
    const read = readChanges(value.drawn, tr, tables);
    const { now } = tr.state.field(tableRedraws);
    const again = now.length ? readAgain(read.ranges, tr.state, tables, now) : null;
    if (!again && read.ranges === value.drawn) return value;
    let referring = counted(value.referring, read.removed, read.added);
    if (again) referring = counted(referring, again.removed, again.added);
    return { drawn: again ? again.ranges : read.ranges, referring };
  },
});

/** Each table is drawn over its source and is one atomic block: the caret,
 *  clicks and selection skip over it instead of landing on its hidden
 *  `| … |` source, where Backspace would edit a hidden pipe and corrupt the
 *  grid (and eat the blank-line separator). */
export const tableField: StateField<DecorationSet> = StateField.define<DecorationSet>({
  create: (state) => state.field(tableState).drawn,
  update: (_value, tr) => tr.state.field(tableState).drawn,
  provide: (f) => [treeEdits, tableRedraws, tableState, EditorView.decorations.from(f), EditorView.atomicRanges.of((view) => view.state.field(f))],
});
