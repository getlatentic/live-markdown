/** A drawn formula as one thing, which opens in the host's own panel. */

import type { EditorView } from "@codemirror/view";

import { drawnEditing } from "../core/drawnEditing";
import type { MarkdownExtension } from "../extensions/types";
import { type Formula, formulaAt, formulaFrom } from "./formula";

export type OpenFormula = (view: EditorView, formula: Formula) => void;

export const formulaEditing = (open: OpenFormula): MarkdownExtension => ({
  name: "@compose/formula-editing",
  version: "0.1.0",
  description: "Opens a formula in the host's panel.",
  extensions: [
    drawnEditing({
      selector: ".cm-math-block, .cm-math-inline",
      drawnAt: formulaFrom,
      selected: (state) => formulaAt(state, state.selection.main.from, state.selection.main.to),
      open,
    }),
  ],
});
