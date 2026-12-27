/** Lines drawn as something other than their text: a formula, a table, a
 *  diagram, a line across the page. */

import type { EditorState, Line } from "@codemirror/state";

import { drawnBlocks } from "./drawnBlocks";
import { markersHidden } from "./markersHidden";
import { treeAt } from "./treeAt";

export function isDrawnLine(state: EditorState, line: Line): boolean {
  if (!markersHidden(state)) return false;
  let isBlock = false;
  for (const blocks of state.facet(drawnBlocks)) {
    blocks(state).between(line.from, line.to, (from, to, { spec }) => void (isBlock ||= spec.block === true && from <= line.to && line.from <= to));
  }
  return isBlock || ruleOn(state, line) !== null;
}

interface Span {
  from: number;
  to: number;
}

/** The dashes of a line across the page. */
export function ruleOn(state: EditorState, line: Line): Span | null {
  const { name, from, to } = treeAt(state, line.to).resolveInner(line.to, -1);
  return markersHidden(state) && name === "HorizontalRule" ? { from, to } : null;
}

/** The line across the page `pos` is at an end of, its indent as good as its start. */
export function ruleEdgeAt(state: EditorState, pos: number): Span | null {
  const rule = ruleOn(state, state.doc.lineAt(pos));
  return rule && (pos === rule.to || (pos <= rule.from && state.sliceDoc(pos, rule.from).trim() === "")) ? rule : null;
}
