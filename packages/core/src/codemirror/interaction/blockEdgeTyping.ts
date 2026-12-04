/**
 * Text typed beside a drawn block goes on a line of its own.
 *
 * A formula or a diagram is drawn over its `$$` or fence lines, and the
 * caret rests at its edges: an arrow arrives there, and Backspace or Delete
 * parks there instead of joining a line onto the block. Typed onto the `$$`
 * or fence line, the text would stop it opening or closing the block, which
 * then pairs with the next one in the note. The new line takes the block's
 * indent, so a block in a list item keeps the text in the item.
 */

import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import { drawnBlockEdgeAt } from "./visiblePosition";

export const blockEdgeTyping = EditorView.inputHandler.of((view, from, to, text) => {
  if (from !== to || /[\r\n]/.test(text)) return false;
  const block = drawnBlockEdgeAt(view, from);
  if (!block) return false;
  const { state } = view;
  const below = from === block.to;
  const edgeLine = state.doc.lineAt(below ? block.to : block.from);
  const indent = /^[ \t]*/.exec(edgeLine.text)?.[0] ?? "";
  const insert = below ? `${state.lineBreak}${indent}${text}` : `${indent}${text}${state.lineBreak}`;
  const caret = below ? from + insert.length : from + indent.length + text.length;
  view.dispatch({ changes: { from, insert }, selection: EditorSelection.cursor(caret), userEvent: "input.type", scrollIntoView: true });
  return true;
});
