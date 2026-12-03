import { type EditorState, StateField, type Range, type Transaction } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";

import { linkDefinitions } from "../core/linkResolution";
import { nodesNamed, readAfter, readAll } from "../core/treeRanges";
import { readTable, type TableModel } from "./tableModel";
import { TableWidgetV2 } from "../tablev2/tableWidgetV2";

const drawn = ({ data, from, to }: TableModel): Range<Decoration> => Decoration.replace({ widget: new TableWidgetV2(data), block: true }).range(from, to);

const tables = nodesNamed<Decoration>("Table", (state, node) => {
  const model = readTable(state, node);
  return model ? [drawn(model)] : [];
});

/** Every table of the document, read from nothing. */
export const allTables = (state: EditorState): DecorationSet => readAll(state, tables);

/** A cell draws `[label]` as a link only while the document defines the
 *  label, wherever the definition stands: a change of labels redraws every
 *  table. Definitions change rarely; typing keeps the same label set. */
function labelsChanged(tr: Transaction): boolean {
  return tr.state.field(linkDefinitions, false)?.labels !== tr.startState.field(linkDefinitions, false)?.labels;
}

/** Each table is drawn over its source and is one atomic block: the caret,
 *  clicks and selection skip over it instead of landing on its hidden
 *  `| … |` source, where Backspace would edit a hidden pipe and corrupt the
 *  grid (and eat the blank-line separator). */
export const tableField = StateField.define<DecorationSet>({
  create: allTables,
  update: (value, tr) => (labelsChanged(tr) ? allTables(tr.state) : readAfter(value, tr, tables)),
  provide: (f) => [EditorView.decorations.from(f), EditorView.atomicRanges.of((view) => view.state.field(f))],
});
