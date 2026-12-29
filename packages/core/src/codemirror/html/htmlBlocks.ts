/** HTML on several lines, drawn while the caret is outside it. */

import type { EditorState } from "@codemirror/state";

import { drawnBlocksField, type SourceBlock } from "../core/drawnBlocksField";
import { fencedText, linePrefix } from "../core/linePrefix";
import { htmlProblem } from "./htmlText";
import { HtmlWidget } from "./htmlWidget";

/** The lines of the HTML from `from` to `to`, where all of it can be drawn.
 *  `<details>` with an empty line in it ends there for markdown, and what is
 *  under it is the note's own text, so a part with a tag left open stays as
 *  text. */
function drawnHtmlAt(state: EditorState, from: number, to: number): SourceBlock | null {
  const first = state.doc.lineAt(from);
  const last = state.doc.lineAt(to);
  const prefix = state.sliceDoc(first.from, from);
  // Behind the marker of an item the block would take the marker's line.
  if (first.number === last.number || linePrefix(first.text) !== prefix || state.sliceDoc(to, last.to).trim() !== "") return null;
  const below = last.number - first.number > 1 ? `${fencedText(state, first.to, last.from, prefix)}\n` : "";
  const source = `${state.sliceDoc(from, first.to)}\n${below}${fencedText(state, last.from - 1, last.to + 1, prefix)}`;
  return source.startsWith("</") || htmlProblem(source) !== null ? null : { from: first.from, to: last.to, source };
}

export const htmlBlocks = drawnBlocksField({
  node: "HTMLBlock",
  blockAt: (state, node) => drawnHtmlAt(state, node.from, node.to),
  widget: (_state, { source }, isSelected) => new HtmlWidget(source, "lines", isSelected),
});
