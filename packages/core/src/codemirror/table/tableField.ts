import { type EditorState, StateField, type Range } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";

import { nodesNamed, readAfter, readAll } from "../core/treeRanges";
import { parseTableNode, type TableModel } from "./tableModel";
import { TableWidgetV2 } from "../tablev2/tableWidgetV2";

const drawn = ({ data, from, to }: TableModel): Range<Decoration> => Decoration.replace({ widget: new TableWidgetV2(data), block: true }).range(from, to);

/** One Lezer Table node can hold several tables (back-to-back, no blank line
 *  between); each is its own widget over its own source range. */
const tables = nodesNamed<Decoration>("Table", (state, node) => parseTableNode(state, node).map(drawn));

/** Every table of the document, read from nothing. */
export const allTables = (state: EditorState): DecorationSet => readAll(state, tables);

/** Each table is drawn over its source and is one atomic block: the caret,
 *  clicks and selection skip over it instead of landing on its hidden
 *  `| … |` source, where Backspace would edit a hidden pipe and corrupt the
 *  grid (and eat the blank-line separator). */
export const tableField = StateField.define<DecorationSet>({
  create: allTables,
  update: (value, tr) => readAfter(value, tr, tables),
  provide: (f) => [EditorView.decorations.from(f), EditorView.atomicRanges.of((view) => view.state.field(f))],
});
