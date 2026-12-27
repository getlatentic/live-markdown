/** The blocks drawn over their lines (a table, a formula, a diagram), read from
 *  the state alone: an edit asks for them where there is no view. */

import { type EditorState, Facet, type RangeSet } from "@codemirror/state";
import type { Decoration } from "@codemirror/view";

export const drawnBlocks = Facet.define<(state: EditorState) => RangeSet<Decoration>>();
