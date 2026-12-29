/** Closed fences of one kind drawn as a block: a diagram, a form. */

import type { EditorState, Transaction } from "@codemirror/state";
import type { WidgetType } from "@codemirror/view";

import { drawnBlocksField, type SourceBlock } from "./drawnBlocksField";
import type { Span } from "./editedBlocks";
import { fencedText, linePrefix } from "./linePrefix";

// Structural stand-in for a Lezer node (see `paint.ts`).
type FenceNodeLike = {
  readonly from: number;
  readonly to: number;
  getChild(type: string): { readonly from: number; readonly to: number } | null;
  getChildren(type: string): readonly unknown[];
};

export type Fence = SourceBlock;

/** What fences to draw, and as what. */
export interface FenceDrawing {
  /** Whether a fence with this info string is one of them. */
  isDrawn(info: string): boolean;
  widget(state: EditorState, fence: Fence, isSelected: boolean): WidgetType;
  /** Where fences are drawn again for a reason that is not in the text or the
   *  selection. */
  redrawn?(tr: Transaction): Span[];
}

function drawnFenceAt(state: EditorState, node: FenceNodeLike, { isDrawn }: FenceDrawing): Fence | null {
  const info = node.getChild("CodeInfo");
  if (!info || !isDrawn(state.sliceDoc(info.from, info.to))) return null;
  // Closed fences only (opener AND closer CodeMark). An unclosed fence runs
  // to the end of the doc — rendering it while the user is still typing
  // lines would yank the block out from under the caret.
  if (node.getChildren("CodeMark").length < 2) return null;
  // A block replace must cover whole lines. In a list item or a quote a fence
  // stands behind a prefix that each of its lines has, which goes with it.
  // Behind the marker of an item it stays as text: the block would take the
  // marker's line.
  const opener = state.doc.lineAt(node.from);
  const closer = state.doc.lineAt(node.to);
  const prefix = state.sliceDoc(opener.from, node.from);
  if (linePrefix(opener.text) !== prefix || node.to !== closer.to) return null;
  return { from: opener.from, to: node.to, source: fencedText(state, opener.to, closer.from, prefix) };
}

export const fenceBlocksField = (drawing: FenceDrawing) =>
  drawnBlocksField({ node: "FencedCode", blockAt: (state, node) => drawnFenceAt(state, node, drawing), widget: drawing.widget, redrawn: drawing.redrawn });
