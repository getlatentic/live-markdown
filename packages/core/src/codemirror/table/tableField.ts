import { syntaxTree } from "@codemirror/language";
import { type EditorState, StateField, type Range, type Transaction } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";

import { type Span } from "../core/editedBlocks";
import { linkDefinitions, referenceKey } from "../core/linkResolution";
import { treeEdits } from "../core/treeEdits";
import { nodesNamed, readAfter, readAgain, readAll } from "../core/treeRanges";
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

/** The labels that gained their first definition or lost their last. */
function labelsChanged(tr: Transaction): ReadonlySet<string> {
  const before = tr.startState.field(linkDefinitions, false)?.labels;
  const after = tr.state.field(linkDefinitions, false)?.labels;
  if (before === after || !before || !after) return new Set();
  const changed = new Set<string>();
  for (const label of before) if (!after.has(label)) changed.add(label);
  for (const label of after) if (!before.has(label)) changed.add(label);
  return changed;
}

/** `value` with every table that refers to one of `labels` read again. */
function redrawReferring(value: DecorationSet, state: EditorState, labels: ReadonlySet<string>): DecorationSet {
  const spans: Span[] = [];
  for (const cursor = value.iter(); cursor.value; cursor.next()) {
    const references = cursor.value.spec.references as ReadonlySet<string>;
    for (const label of labels) {
      if (!references.has(label)) continue;
      spans.push({ from: cursor.from, to: cursor.to });
      break;
    }
  }
  return spans.length ? readAgain(value, state, tables, spans) : value;
}

/** Each table is drawn over its source and is one atomic block: the caret,
 *  clicks and selection skip over it instead of landing on its hidden
 *  `| … |` source, where Backspace would edit a hidden pipe and corrupt the
 *  grid (and eat the blank-line separator). */
export const tableField = StateField.define<DecorationSet>({
  create: allTables,
  update: (value, tr) => {
    const read = readAfter(value, tr, tables);
    const changed = labelsChanged(tr);
    return changed.size ? redrawReferring(read, tr.state, changed) : read;
  },
  provide: (f) => [treeEdits, EditorView.decorations.from(f), EditorView.atomicRanges.of((view) => view.state.field(f))],
});
