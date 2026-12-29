/** The block of code or the table around a place, as the parser has it. */

import type { EditorState } from "@codemirror/state";

import { treeAt } from "../core/treeAt";

/** The slice of Lezer's SyntaxNode these walk. */
type SyntaxNodeLike = {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly parent: SyntaxNodeLike | null;
  readonly firstChild: SyntaxNodeLike | null;
  readonly nextSibling: SyntaxNodeLike | null;
};

/** The fenced code block the parser places `pos` in, fence lines included. */
export function fencedCodeAt(state: EditorState, pos: number): { from: number; to: number; marks: { from: number; to: number }[] } | null {
  // Both sides: a caret at a block's very end touches it only from the left.
  for (const side of [1, -1] as const) {
    for (let node: SyntaxNodeLike | null = treeAt(state, pos).resolveInner(pos, side) as unknown as SyntaxNodeLike; node; node = node.parent) {
      if (node.name !== "FencedCode") continue;
      const marks: { from: number; to: number }[] = [];
      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (child.name === "CodeMark") marks.push({ from: child.from, to: child.to });
      }
      return { from: node.from, to: node.to, marks };
    }
  }
  return null;
}

function around(state: EditorState, end: number, names: RegExp): { from: number; to: number } | null {
  let node: SyntaxNodeLike | null = treeAt(state, end).resolveInner(end, -1);
  while (node && !names.test(node.name)) node = node.parent;
  return node;
}

/** The table the line that ends at `end` is a row of. */
export const tableAround = (state: EditorState, end: number): { from: number; to: number } | null => around(state, end, /^Table$/);

/** The block the line that ends at `end` is a part of, and that no other can
 *  go into: a table or HTML. */
export const wholeAround = (state: EditorState, end: number): { from: number; to: number } | null =>
  around(state, end, /^(?:Table|HTMLBlock|CommentBlock|ProcessingInstructionBlock)$/);
