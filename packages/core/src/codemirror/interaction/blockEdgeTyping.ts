/**
 * Text typed or pasted beside a drawn block goes on a line of its own.
 *
 * A formula, a diagram or a table is drawn over its lines, and the caret
 * rests at its edges: an arrow arrives there, and Backspace or Delete parks
 * there instead of joining a line onto the block. Typed onto the `$$` or fence
 * line, the text would stop it opening or closing the block, which then pairs
 * with the next one in the note; right under a table it would be one more row. The new line takes the block's indent and quote marks, so the
 * text stays in the item or the quote the block is in.
 *
 * WebKit inserts native text after the widget at either edge, and the change
 * it reports no longer says where the caret was. So the text is taken at
 * `beforeinput`, from the editor's own selection, before the browser acts.
 * With no line of text in the note at all, as when it is one table, WebKit
 * has nowhere to type and sends only the key.
 */

import { EditorSelection, type EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import { takesBlockBelow, takesTextBelow } from "../structure/underBlock";
import { drawnBlockEdgeAt, pastPrefix } from "./visiblePosition";

/** Put `text` beside the drawn block the caret `at` rests at the edge of.
 *  False when it rests at none. */
export function putBesideBlock(view: EditorView, at: number, text: string, userEvent: "input.type" | "input.paste"): boolean {
  const block = drawnBlockEdgeAt(view, at);
  if (!block) return false;
  const { from, insert, caret } = at === block.to ? linesBelow(view.state, block.to, text) : linesAbove(view.state, block.from, text);
  view.dispatch({ changes: { from, insert }, selection: EditorSelection.cursor(from + caret), userEvent, scrollIntoView: true });
  return true;
}

/** Text to insert, and where in it the caret goes. */
interface Lines {
  from: number;
  insert: string;
  caret: number;
}

const joined = (state: EditorState, text: string, prefix: string): string => text.replace(/\n+$/, "").split("\n").join(state.lineBreak + prefix);

function linesBelow(state: EditorState, end: number, text: string): Lines {
  const prefix = /^[ \t>]*/.exec(state.doc.lineAt(end).text)![0];
  const gap = takesTextBelow(state, end, text) ? state.lineBreak + prefix.trimEnd() : "";
  const insert = gap + state.lineBreak + prefix + joined(state, text, prefix);
  return { from: end, insert, caret: insert.length };
}

/** The text takes the place the block had on its line, behind an item's
 *  marker as well, and the block goes on in the item. */
function linesAbove(state: EditorState, start: number, text: string): Lines {
  const line = state.doc.lineAt(start);
  const from = Math.max(start, pastPrefix(state, line));
  const prefix = state.sliceDoc(line.from, from).replace(/\[.\]\s*$/, "").replace(/[^>\s]/g, " ");
  const lines = joined(state, text, prefix);
  const gap = takesBlockBelow(text.replace(/\n+$/, "")) ? state.lineBreak + prefix.trimEnd() : "";
  return { from, insert: lines + gap + state.lineBreak + prefix, caret: lines.length };
}

function typeBesideBlock(view: EditorView, from: number, to: number, text: string): boolean {
  return from === to && !/[\r\n]/.test(text) && putBesideBlock(view, from, text, "input.type");
}

/** Whether the page has a line the browser can type into. */
const hasTextLine = (view: EditorView): boolean => view.contentDOM.querySelector(":scope > .cm-line") !== null;

export const blockEdgeTyping: Extension = [
  EditorView.domEventHandlers({
    beforeinput(event, view) {
      if (event.inputType !== "insertText" || !event.data) return false;
      const { from, to } = view.state.selection.main;
      if (!typeBesideBlock(view, from, to, event.data)) return false;
      event.preventDefault();
      return true;
    },
    keydown(event, view) {
      const isText = [...event.key].length === 1 && !event.ctrlKey && !event.metaKey && !event.isComposing;
      if (!isText || view.state.readOnly || event.target !== view.contentDOM || hasTextLine(view)) return false;
      const { from, to } = view.state.selection.main;
      if (!typeBesideBlock(view, from, to, event.key)) return false;
      event.preventDefault();
      return true;
    },
  }),
  // Text that reaches the editor without a `beforeinput` of its own.
  EditorView.inputHandler.of(typeBesideBlock),
];
