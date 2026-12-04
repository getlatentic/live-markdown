import { syntaxTree } from "@codemirror/language";
import { type EditorState, StateField, type Range, type Transaction } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";

import { linkDefinitions, referenceLabel } from "../core/linkResolution";
import { type NodeLike } from "../core/paint";
import { type Span } from "../core/editedBlocks";
import { nodesNamed, readAll, readSpans, reread } from "../core/treeRanges";
import { parseTableNode, type TableModel } from "./tableModel";
import { TableWidgetV2 } from "../tablev2/tableWidgetV2";

type TableNode = ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]>;

/** The labels the links of `table` resolve on. */
function labelsUsed(state: EditorState, table: TableNode): ReadonlySet<string> {
  const used = new Set<string>();
  const cursor = table.cursor();
  while (cursor.next() && cursor.from < table.to) {
    if (cursor.name !== "Link") continue;
    const label = referenceLabel(cursor.node as unknown as NodeLike, state);
    if (label !== null) used.add(label);
  }
  return used;
}

/** One Lezer Table node can hold several tables (back-to-back, no blank line
 *  between); each is its own widget over its own source range. The labels
 *  its cells use ride along, to tell which tables a change of labels redraws. */
const tables = nodesNamed<Decoration>("Table", (state, node) => {
  const labels = labelsUsed(state, node);
  const drawn = ({ data, from, to }: TableModel): Range<Decoration> =>
    Decoration.replace({ widget: new TableWidgetV2(data), block: true, labels }).range(from, to);
  return parseTableNode(state, node).map(drawn);
});

/** Every table of the document, read from nothing. */
export const allTables = (state: EditorState): DecorationSet => readAll(state, tables);

/** The labels defined before `tr` and not after it, or the other way round;
 *  null when there are none, and "all" when either state has no labels. */
function labelsChanged(tr: Transaction): ReadonlySet<string> | null | "all" {
  const before = tr.startState.field(linkDefinitions, false);
  const after = tr.state.field(linkDefinitions, false);
  if (before?.labels === after?.labels) return null;
  return before && after ? after.changed : "all";
}

/** The parsed tables whose cells use one of `labels`, but for those in
 *  `fresh`, read with the labels as they are now. */
function tablesUsing(value: DecorationSet, state: EditorState, labels: ReadonlySet<string>, fresh: ReadonlySet<Decoration>): Span[] {
  const parsedTo = syntaxTree(state).length;
  const changed = [...labels];
  const spans: Span[] = [];
  value.between(0, parsedTo, (from, to, decoration) => {
    if (to > parsedTo || fresh.has(decoration)) return;
    const used = decoration.spec.labels as ReadonlySet<string>;
    if (changed.some((label) => used.has(label))) spans.push({ from, to });
  });
  return spans;
}

/**
 * A cell draws `[label]` as a link only while the document defines the
 * label, wherever the definition stands: a label that comes or goes redraws
 * the tables that use it. A table past the parsed tree is read again when
 * the parser gets there.
 */
function tablesAfter(value: DecorationSet, tr: Transaction): DecorationSet {
  const changed = labelsChanged(tr);
  if (changed === "all") return allTables(tr.state);
  const read = reread(value, tr, tables);
  if (changed === null) return read.ranges;
  const spans = tablesUsing(read.ranges, tr.state, changed, new Set(read.found));
  return spans.length > 0 ? readSpans(read.ranges, tr.state, spans, tables).ranges : read.ranges;
}

export const tableField = StateField.define<DecorationSet>({
  create: allTables,
  update: tablesAfter,
  provide: (f) => EditorView.decorations.from(f),
});
