/**
 * Walls for deletion beside a block of math, as at a code fence: its `$$`
 * lines are structure, and a line join that pulls text onto one stops it
 * opening or closing the block, which then pairs with the next `$$` in the
 * note. The block is drawn over its source, so where a fence parks the caret
 * inside its code, these park it at the block's edge, from where the next
 * press takes the block whole. An empty block goes whole at once.
 */

import { EditorSelection, type EditorState, type Line } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { blockPrefixEnd } from "../core/lineStructure";
import { mathPlugin } from "./mathPlugin";

interface Block {
  from: number;
  to: number;
}

/** The block of math whose source starts (`edge: "from"`) or ends at `pos`. */
function blockAt(state: EditorState, pos: number, edge: "from" | "to"): Block | null {
  let found: Block | null = null;
  state.field(mathPlugin, false)?.decorations.between(pos, pos, (from, to, deco) => {
    if (deco.spec.block !== true || (edge === "from" ? from : to) !== pos) return;
    found = { from, to };
    return false;
  });
  return found;
}

function isEmpty(state: EditorState, { from, to }: Block): boolean {
  return state.sliceDoc(state.doc.lineAt(from).to, state.doc.lineAt(to).from).trim() === "";
}

/** The block and one line break beside it, so no empty line is left. */
function deleteWhole(view: EditorView, block: Block, pos: number, userEvent: string): true {
  const docLen = view.state.doc.length;
  const from = block.to >= docLen && block.from > 0 ? block.from - 1 : block.from;
  const to = block.to < docLen ? block.to + 1 : block.to;
  const changes = view.state.changes({ from, to, insert: "" });
  view.dispatch({ changes, selection: EditorSelection.cursor(changes.mapPos(pos, -1)), scrollIntoView: true, userEvent });
  return true;
}

function park(view: EditorView, pos: number): true {
  view.dispatch({ selection: EditorSelection.cursor(pos), scrollIntoView: true, userEvent: "select" });
  return true;
}

const hasText = (line: Line): boolean => !/^[\s>]*$/.test(line.text);

function stopAt(view: EditorView, block: Block, pos: number, edge: number, userEvent: string): true {
  if (isEmpty(view.state, block)) return deleteWhole(view, block, pos, userEvent);
  return park(view, edge);
}

/** Backspace that would join the caret's line onto a block above it, or the
 *  block the caret is in front of onto text. True when the press was handled. */
export function mathBackspaceGuard(view: EditorView, pos: number): boolean {
  const line = view.state.doc.lineAt(pos);
  if (line.from === 0) return false;
  const above = view.state.doc.lineAt(line.from - 1);
  if (blockAt(view.state, pos, "from") && hasText(above)) {
    return park(view, above.to);
  }
  const block = blockAt(view.state, line.from - 1, "to");
  return block ? stopAt(view, block, pos, block.to, "delete.backward") : false;
}

/** Delete that would join a block below onto the caret's line, or text onto
 *  the block the caret is behind. */
export function mathDeleteGuard(view: EditorView, pos: number): boolean {
  const line = view.state.doc.lineAt(pos);
  if (line.to >= view.state.doc.length) return false;
  const below = view.state.doc.lineAt(line.to + 1);
  if (blockAt(view.state, pos, "to") && hasText(below)) return park(view, blockPrefixEnd(view.state, below));
  const block = blockAt(view.state, below.from, "from");
  return block ? stopAt(view, block, pos, block.from, "delete.forward") : false;
}
