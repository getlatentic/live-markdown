/**
 * `Tree.iterate({ from, to, enter })`, without stepping past what lies
 * before `from`.
 *
 * `iterate` steps through every child of a node it enters and tests each
 * against the range. The markdown grammar keeps a paragraph's inline nodes
 * as one flat run of children, so a walk over the lines in view of a long
 * paragraph stepped through every emphasis and link before them. Here each
 * node is entered at its first child that reaches `from`, found by position
 * as `resolveInner` finds it, and the walk stops at the first node past `to`.
 */
import { type syntaxTree } from "@codemirror/language";

type Tree = ReturnType<typeof syntaxTree>;
type TreeCursor = ReturnType<Tree["cursor"]>;

/** Calls `enter` on each node touching `[from, to]`, outer before inner, in
 *  document order; returning false from `enter` skips the node's children. */
export function visitRange(tree: Tree, from: number, to: number, enter: (node: TreeCursor) => boolean | void): void {
  const cursor = tree.cursor();
  for (;;) {
    if (cursor.from > to) return;
    if (cursor.to >= from && enter(cursor) !== false && cursor.childAfter(from - 1)) continue;
    while (!cursor.nextSibling()) if (!cursor.parent()) return;
  }
}
