/**
 * A delete across fences that takes one fence line of a closed block and
 * not the other leaves a lone fence line, which opens a block of its own
 * that swallows what follows it as code.
 */

import type { EditorState } from "@codemirror/state";

import { treeAt } from "../core/treeAt";

interface Range {
  readonly from: number;
  readonly to: number;
}

/** Whether `deletions` take the opening fence line or the closing one of
 *  some closed fenced block, but not both. */
export function splitsFence(state: EditorState, deletions: readonly Range[]): boolean {
  const touched = (mark: Range) => deletions.some((range) => range.from < mark.to && range.to > mark.from);
  for (const { from, to } of deletions) {
    let split = false;
    treeAt(state, to).iterate({
      from,
      to,
      enter(node) {
        if (node.name !== "FencedCode") return;
        const marks = node.node.getChildren("CodeMark");
        if (marks.length >= 2 && touched(marks[0]) !== touched(marks[marks.length - 1])) split = true;
      },
    });
    if (split) return true;
  }
  return false;
}
