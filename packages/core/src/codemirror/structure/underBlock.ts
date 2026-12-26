/**
 * Text put on the empty line right under a block that goes on until an empty
 * line, a table or HTML, would be more of that block. It goes on a line
 * further down, and the empty line stays between them.
 */

import type { EditorState } from "@codemirror/state";

import { markersHidden } from "../core/markersHidden";
import { treeAt } from "../core/treeAt";

const GOES_ON: ReadonlySet<string> = new Set(["Table", "HTMLBlock"]);

const quoteDepth = (text: string): number => /^[\s>]*/.exec(text)![0].split(">").length - 1;

/** Whether `text` on the line under `end` would be more of the block that
 *  ends there. One that starts with a pipe is meant as a row, and with `<` as HTML. */
export function takesTextBelow(state: EditorState, end: number, text: string): boolean {
  if (/^\s*(\||<|$)/.test(text.split("\n", 1)[0])) return false;
  let node: { readonly name: string; readonly parent: typeof node } | null = treeAt(state, end).resolveInner(end, -1);
  while (node && !GOES_ON.has(node.name)) node = node.parent;
  return node !== null;
}

/** Whether a block right under `text` would be read as more of its last item
 *  or quote. */
export function takesBlockBelow(text: string): boolean {
  const lastLines = text.split(/\n[ \t]*\n/).pop()!;
  return /^[ \t]*(>|[-*+][ \t]|\d{1,9}[.)][ \t])/m.test(lastLines);
}

/** Whether `text` would be more of the block above when it is put on the
 *  empty line at `pos`. */
export function joinsBlockAbove(state: EditorState, pos: number, text: string): boolean {
  const line = state.doc.lineAt(pos);
  if (!markersHidden(state) || line.number === 1) return false;
  // A line with a marker of its own starts a block, and so does one in another quote.
  if (!/^[\s>]*$/.test(line.text) || quoteDepth(line.text) !== quoteDepth(state.doc.line(line.number - 1).text)) return false;
  return takesTextBelow(state, line.from - 1, text);
}
