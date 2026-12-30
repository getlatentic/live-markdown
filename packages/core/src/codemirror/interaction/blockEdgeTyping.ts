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

import { EditorSelection, type EditorState, type Extension, type TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import { IN_PLACE } from "../clipboard/copiedFrom";
import { drawnHtmlOn, htmlBlockOn, oneLineBlockEdgeAt } from "../core/drawnWholeLine";
import { nestedMarkersEnd } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { tableStartingOn } from "../table/tableJoinGuard";
import { isLeftAsText } from "../structure/listNumbersAfter";
import { takesBlockBelow, takesTextBelow } from "../structure/underBlock";
import { drawnBlockEdgeAt, pastPrefix } from "./visiblePosition";

/** The edit that puts `text` beside the drawn block `at` is at the edge of;
 *  null when it is at none. */
export function besideBlock(state: EditorState, at: number, text: string, isPaste = false): TransactionSpec | null {
  const rule = oneLineBlockEdgeAt(state, at);
  const block = drawnBlockEdgeAt(state, at) ?? rule;
  if (!block) return besideBlockBelow(state, at, text, isPaste);
  if (rule && at === rule.to && (lengthens(state.sliceDoc(rule.from, rule.to), text) || (!isPaste && goesOnAsHtml(state, at)))) return null;
  const { from, insert, caret } = at === block.to ? linesBelow(state, block.to, text) : linesAbove(state, block.from, text, rule !== null || htmlBlockOn(state, state.doc.lineAt(block.to)) !== null);
  return { changes: { from, insert }, selection: EditorSelection.cursor(from + caret) };
}

/** Whether text typed at `at` is more of the HTML in front of it, as a caption
 *  behind an `<img>` is. */
const goesOnAsHtml = (state: EditorState, at: number): boolean => drawnHtmlOn(state, state.doc.lineAt(at)) !== null;

/** Whether `text` behind a line across the page makes it a longer one. */
const lengthens = (rule: string, text: string): boolean => /^([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(rule + text);

/** Text on an empty line right above a table would be its header, and above
 *  some items would take the item in. It gets an empty line under it. So does
 *  text behind a sign, such as `-`, that needs a space to be a marker. Null
 *  anywhere else, for text that ends in a line break, and for a row. `isPaste`
 *  leaves several lines above an item to `structure/pasteLines.ts`, and one
 *  line goes in just so. */
function besideBlockBelow(state: EditorState, at: number, text: string, isPaste: boolean): TransactionSpec | null {
  const line = state.doc.lineAt(at);
  if (!markersHidden(state) || at !== line.to || line.number === state.doc.lines || /^\s*\||\n$/.test(text) || nestedMarkersEnd(state, line) < line.to) return null;
  const isOneLine = !text.includes("\n");
  const takesItemIn = () => /^[\s>]*(?:[-*+]|#+|\d+[.)]?)?$/.test(line.text) && (isOneLine || !isPaste) && isLeftAsText(state.update({ changes: { from: at, insert: text }, filter: false }), line.number + 1);
  if (!tableStartingOn(state, state.doc.line(line.number + 1)) && !takesItemIn()) return null;
  return { changes: { from: at, insert: text + state.lineBreak + /^[\s>]*/.exec(line.text)![0].trimEnd() }, selection: EditorSelection.cursor(at + text.length), userEvent: isPaste && isOneLine ? IN_PLACE : undefined };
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
 *  marker as well, and the block goes on in the item. Dashes right under text
 *  make it a heading for other readers, and some HTML is more of it. */
function linesAbove(state: EditorState, start: number, text: string, needsGap: boolean): Lines {
  const line = state.doc.lineAt(start);
  const from = Math.max(start, pastPrefix(state, line));
  const prefix = state.sliceDoc(line.from, from).replace(/\[.\]\s*$/, "").replace(/[^>\s]/g, " ");
  const lines = joined(state, text, prefix);
  const gap = needsGap || takesBlockBelow(text.replace(/\n+$/, "")) ? state.lineBreak + prefix.trimEnd() : "";
  return { from, insert: lines + gap + state.lineBreak + prefix, caret: lines.length };
}

function typeBesideBlock(view: EditorView, from: number, to: number, text: string): boolean {
  const typed = from === to && !/[\r\n]/.test(text) ? besideBlock(view.state, from, text) : null;
  if (typed) view.dispatch({ ...typed, userEvent: "input.type", scrollIntoView: true });
  return typed !== null;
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
