/**
 * A delete across fences that takes one fence line of a closed block and
 * not the other, or joins a fence line to the line before or after it, leaves a
 * lone fence line, which opens a block of its own that swallows what
 * follows it as code.
 */

import type { EditorState } from "@codemirror/state";

import { treeAt } from "../core/treeAt";

interface Range {
  readonly from: number;
  readonly to: number;
}

/** Whether `deletions` take the opening fence line or the closing one of
 *  some closed fenced block but not both, or join either to a line
 *  around it. */
export function splitsFence(state: EditorState, deletions: readonly Range[]): boolean {
  const touched = (mark: Range) => deletions.some((range) => range.from < mark.to && range.to > mark.from);
  // A fence line joined onto the line before it, untouched, no longer opens
  // or closes anything.
  const joined = (mark: Range) => {
    const start = state.doc.lineAt(mark.from).from;
    return deletions.some((range) => range.from < start && range.to >= start && range.to <= mark.from);
  };
  // A line break taken after a fence line joins the next line's text onto
  // it: a closer with text after it closes nothing, an opener takes it as
  // its info string.
  const joinsAfter = (mark: Range) => {
    const line = state.doc.lineAt(mark.to);
    return deletions.some((range) => range.from >= mark.to && range.from <= line.to && range.to > line.to && state.doc.lineAt(range.to).text.slice(range.to - state.doc.lineAt(range.to).from).trim() !== "");
  };
  for (const { from, to } of deletions) {
    let split = false;
    treeAt(state, to).iterate({
      from,
      to,
      enter(node) {
        if (node.name !== "FencedCode") return;
        const marks = node.node.getChildren("CodeMark");
        const [opener, closer] = [marks[0], marks[marks.length - 1]];
        if (marks.length < 2) {
          if (joinsAfter(opener) || joined(opener)) split = true;
          return;
        }
        if (touched(opener) !== touched(closer) || joined(opener) || joined(closer) || joinsAfter(opener) || joinsAfter(closer)) split = true;
      },
    });
    if (split) return true;
  }
  return false;
}
