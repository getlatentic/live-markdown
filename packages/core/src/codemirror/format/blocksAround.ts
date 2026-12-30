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

/** Whether no quote or item is around the block, which would end it. */
const isOnTop = (node: SyntaxNodeLike): boolean => node.parent?.parent === null;

export interface FencedCode {
  readonly from: number;
  readonly to: number;
  readonly marks: { from: number; to: number }[];
  /** It goes on to the end of the note, for want of a closing fence. */
  readonly isEndless: boolean;
}

/** The fenced code block the parser places `pos` in, fence lines included. */
export function fencedCodeAt(state: EditorState, pos: number): FencedCode | null {
  // Both sides: a caret at a block's very end touches it only from the left.
  for (const side of [1, -1] as const) {
    for (let node: SyntaxNodeLike | null = treeAt(state, pos).resolveInner(pos, side) as unknown as SyntaxNodeLike; node; node = node.parent) {
      if (node.name !== "FencedCode") continue;
      const marks: { from: number; to: number }[] = [];
      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (child.name === "CodeMark") marks.push({ from: child.from, to: child.to });
      }
      return { from: node.from, to: node.to, marks, isEndless: marks.length < 2 && isOnTop(node) };
    }
  }
  return null;
}

/** HTML that an empty line does not end, by how it starts, and its end. */
const ENDS: readonly [RegExp, RegExp][] = [
  [/^<!--/, /-->/],
  [/^<\?/, /\?>/],
  [/^<!\[CDATA\[/, /\]\]>/],
  [/^<![a-z]/i, />/],
  [/^<(?:pre|script|style|textarea)(?:\s|>|$)/i, /<\/(?:pre|script|style|textarea)>/i],
];

/** Whether HTML lacks its end, and all that is under it is more of it. */
function isUnclosed(html: string): boolean {
  const end = ENDS.find(([start]) => start.test(html))?.[1];
  return end !== undefined && !end.test(html);
}

function around(state: EditorState, end: number, names: RegExp): SyntaxNodeLike | null {
  let node: SyntaxNodeLike | null = treeAt(state, end).resolveInner(end, -1);
  while (node && !names.test(node.name)) node = node.parent;
  return node;
}

/** The table the line that ends at `end` is a row of. */
export const tableAround = (state: EditorState, end: number): { from: number; to: number } | null => around(state, end, /^Table$/);

/** The block the line that ends at `end` is a part of, and that no other can
 *  go into: a table or HTML. */
export function wholeAround(state: EditorState, end: number): { from: number; to: number; isEndless: boolean } | null {
  const node = around(state, end, /^(?:Table|HTMLBlock|CommentBlock|ProcessingInstructionBlock)$/);
  return node && { from: node.from, to: node.to, isEndless: isOnTop(node) && isUnclosed(state.sliceDoc(node.from, node.to)) };
}
