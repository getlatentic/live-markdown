/** Lines drawn as something other than their text: a formula, a table, a
 *  diagram, a line across the page. */

import type { EditorState, Line } from "@codemirror/state";

import { drawnBlocks } from "./drawnBlocks";
import { htmlRendersVisibly } from "../html/htmlText";
import { markersHidden } from "./markersHidden";
import { treeAt } from "./treeAt";

export function isDrawnLine(state: EditorState, line: Line): boolean {
  if (!markersHidden(state)) return false;
  let isBlock = false;
  for (const blocks of state.facet(drawnBlocks)) {
    blocks(state).between(line.from, line.to, (from, to, { spec }) => void (isBlock ||= spec.block === true && from <= line.to && line.from <= to));
  }
  return isBlock || oneLineBlockOn(state, line) !== null;
}

interface Span {
  from: number;
  to: number;
}

/** The block of one line that is drawn as something other than its text: a
 *  line across the page, or a line of HTML. */
export function oneLineBlockOn(state: EditorState, line: Line): Span | null {
  const { name, from, to } = treeAt(state, line.to).resolveInner(line.to, -1);
  return markersHidden(state) && name === "HorizontalRule" ? { from, to } : drawnHtmlOn(state, line);
}

/** The HTML that all of `line` behind its markers is, where it is drawn. */
export function drawnHtmlOn(state: EditorState, line: Line): Span | null {
  const html = markersHidden(state) ? htmlBlockOn(state, line) : null;
  return html && html.from >= line.from && html.to <= line.to && htmlRendersVisibly(state.sliceDoc(html.from, html.to)) ? html : null;
}

/** Whether the HTML that ends on `line` is drawn, on that line or on several. */
export const isDrawnHtmlEnd = (state: EditorState, line: Line): boolean => {
  const html = htmlBlockOn(state, line);
  return html !== null && state.doc.lineAt(html.to).number === line.number && isDrawnLine(state, line);
};

/** The block of HTML `line` ends in. */
export function htmlBlockOn(state: EditorState, line: Line): Span | null {
  let node = treeAt(state, line.to).resolveInner(line.to, -1);
  while (node.parent && node.name !== "HTMLBlock") node = node.parent;
  return node.name === "HTMLBlock" ? { from: node.from, to: node.to } : null;
}

/** The block of one line `pos` is at an end of, its indent as good as its start. */
export function oneLineBlockEdgeAt(state: EditorState, pos: number): Span | null {
  const rule = oneLineBlockOn(state, state.doc.lineAt(pos));
  return rule && (pos === rule.to || (pos <= rule.from && state.sliceDoc(pos, rule.from).trim() === "")) ? rule : null;
}
