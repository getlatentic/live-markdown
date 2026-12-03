import { type EditorState, StateField, type Range, type Transaction } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";

import { linkDefinitions } from "../core/linkResolution";
import { nodesNamed, readAfter, readAll } from "../core/treeRanges";
import { parseTableNode, type TableModel } from "./tableModel";
import { TableWidgetV2 } from "../tablev2/tableWidgetV2";

const drawn = ({ data, from, to }: TableModel): Range<Decoration> => Decoration.replace({ widget: new TableWidgetV2(data), block: true }).range(from, to);

/** One Lezer Table node can hold several tables (back-to-back, no blank line
 *  between); each is its own widget over its own source range. */
const tables = nodesNamed<Decoration>("Table", (state, node) => parseTableNode(state, node).map(drawn));

/** Every table of the document, read from nothing. */
export const allTables = (state: EditorState): DecorationSet => readAll(state, tables);

/** A cell draws `[label]` as a link only while the document defines the
 *  label, wherever the definition stands: a change of labels redraws every
 *  table. Definitions change rarely; typing keeps the same label set. */
function labelsChanged(tr: Transaction): boolean {
  return tr.state.field(linkDefinitions, false)?.labels !== tr.startState.field(linkDefinitions, false)?.labels;
}

export const tableField = StateField.define<DecorationSet>({
  create: allTables,
  update: (value, tr) => (labelsChanged(tr) ? allTables(tr.state) : readAfter(value, tr, tables)),
  provide: (f) => EditorView.decorations.from(f),
});
