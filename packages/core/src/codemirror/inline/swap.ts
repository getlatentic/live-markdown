/** Two letters that change places, each taking the other's style. */

import { type EditorState, findClusterBreak } from "@codemirror/state";

import { closingFrom } from "../core/closingHashes";
import { lineStructure } from "../core/lineStructure";
import { blocksOf, readsAt } from "./block";
import { checked } from "./checked";
import { type Replacement, seamIn, trimmed } from "./edit";
import type { Inline, Part } from "./model";

/** The two letters of `text` around `at`, or the last two at its end. */
function around(text: string, at: number): { before: Part; after: Part } | null {
  const end = at < text.length ? findClusterBreak(text, at) : at;
  const middle = at < text.length ? at : findClusterBreak(text, at, false);
  const start = findClusterBreak(text, middle, false);
  return start < middle && middle < end ? { before: { from: start, to: middle }, after: { from: middle, to: end } } : null;
}

/** Drawn as one thing, or a part of the name of a note or an address. */
const isWhole = ({ covers, atoms }: Inline, { from, to }: Part): boolean =>
  atoms.some((atom) => atom.from < to && from < atom.to) || covers.some(({ style, ...cover }) => Boolean(style.alone ?? style.edited) && cover.from < to && from < cover.to);

/** The letters around `head` swapped, in the line whose text starts at
 *  `textFrom`. Null where there are not two, or where a style would go. */
export function swapped(state: EditorState, head: number, textFrom: number): Replacement | null {
  const line = state.doc.lineAt(head);
  if (head < textFrom) return null;
  const swap = (text: string, { before, after }: { before: Part; after: Part }): string =>
    text.slice(0, before.from) + text.slice(after.from, after.to) + text.slice(before.from, before.to) + text.slice(after.to);
  if (lineStructure(state, line).inCode) {
    const text = state.sliceDoc(textFrom, line.to);
    const letters = around(text, head - textFrom);
    return letters && trimmed(state, { from: textFrom, to: line.to, insert: swap(text, letters), caret: letters.after.to });
  }
  const { first, left: { inline, offsetOf } } = blocksOf(state, head, head);
  if (!first.isText) return null;
  const start = offsetOf(textFrom);
  const letters = around(inline.text.slice(start, offsetOf(closingFrom(state, line) ?? line.to)), offsetOf(head) - start);
  if (!letters) return null;
  const at = ({ from, to }: Part): Part => ({ from: from + start, to: to + start });
  const placed = { before: at(letters.before), after: at(letters.after) };
  if (isWhole(inline, placed.before) || isWhole(inline, placed.after)) return null;
  const wanted = { ...inline, text: swap(inline.text, placed) };
  const written = checked(wanted, readsAt(state, first));
  if (!written || written.inline.covers.length !== inline.covers.length) return null;
  return trimmed(state, { from: first.from, to: first.to, insert: written.source, caret: written.after(seamIn(wanted, written.inline, placed.after.to)) });
}
