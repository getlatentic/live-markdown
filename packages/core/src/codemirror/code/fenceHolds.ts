/**
 * A code block's fences are longer than any fence in its code. An edit that
 * puts a line in the code which would close the block lengthens the block's
 * own two, so the line stays code. `model/LeafBlocks.lean` proves that a
 * block written so is read back whole.
 */

import { type ChangeSpec, EditorState, type Transaction } from "@codemirror/state";

import { markersHidden } from "../core/markersHidden";
import { treeAt } from "../core/treeAt";
import { fenceContentFrom } from "./fenceContent";

interface Mark {
  readonly from: number;
  readonly to: number;
}

/** The fences of the closed code block at `pos`, or null. */
function fencesAt(state: EditorState, pos: number): readonly [Mark, Mark] | null {
  for (const side of [-1, 1] as const) {
    let node = treeAt(state, pos).resolveInner(pos, side).node;
    while (node.name !== "FencedCode" && node.parent) node = node.parent;
    const marks = node.name === "FencedCode" ? node.getChildren("CodeMark") : [];
    if (marks.length > 1) return [marks[0], marks[marks.length - 1]];
  }
  return null;
}

/** How long a fence `text` is, when it is one that closes a block of `mark`s. */
function closingLength(text: string, mark: string): number {
  const run = /^ {0,3}(`+|~+)[ \t]*$/.exec(text)?.[1] ?? "";
  return run[0] === mark ? run.length : 0;
}

const EDITS = ["input", "delete", "move"];

export const fenceHolds = EditorState.transactionFilter.of((tr: Transaction) => {
  const { startState } = tr;
  if (!tr.docChanged || !EDITS.some((event) => tr.isUserEvent(event)) || !markersHidden(startState)) return tr;
  const longer = new Map<number, { fences: readonly [Mark, Mark]; length: number }>();
  tr.changes.iterChanges((fromA, toA, fromB, toB) => {
    for (const pos of new Set([fromA, toA])) {
      const fences = fencesAt(startState, pos);
      if (!fences) continue;
      const length = Math.max(longer.get(fences[0].from)?.length ?? 0, longestIn(tr, fences, fromB, toB));
      if (length > 0) longer.set(fences[0].from, { fences, length });
    }
  });
  const changes: ChangeSpec[] = [];
  for (const { fences, length } of longer.values()) {
    const mark = startState.sliceDoc(fences[0].from, fences[0].from + 1);
    for (const fence of fences) {
      changes.push({ from: tr.changes.mapPos(fence.to, -1), insert: mark.repeat(Math.max(0, length + 1 - (fence.to - fence.from))) });
    }
  }
  return changes.length === 0 ? tr : [tr, { changes, sequential: true }];
});

/** The longest fence on the changed lines of the code between `fences`: 0
 *  where none closes the block, or where the edit takes one of the two. */
function longestIn(tr: Transaction, fences: readonly [Mark, Mark], from: number, to: number): number {
  const { newDoc, startState } = tr;
  const [opener, closer] = fences.map((fence) => ({ from: tr.changes.mapPos(fence.from, 1), to: tr.changes.mapPos(fence.to, -1), length: fence.to - fence.from }));
  if (opener.to - opener.from < opener.length || closer.to - closer.from < closer.length) return 0;
  const mark = startState.sliceDoc(fences[0].from, fences[0].from + 1);
  const width = opener.from - newDoc.lineAt(opener.from).from;
  const first = Math.max(newDoc.lineAt(opener.from).number + 1, newDoc.lineAt(from).number);
  const last = Math.min(newDoc.lineAt(closer.from).number - 1, newDoc.lineAt(to).number);
  let longest = 0;
  for (let number = first; number <= last; number++) {
    const line = newDoc.line(number);
    longest = Math.max(longest, closingLength(line.text.slice(fenceContentFrom(line, width) - line.from), mark));
  }
  return longest >= opener.length ? longest : 0;
}
