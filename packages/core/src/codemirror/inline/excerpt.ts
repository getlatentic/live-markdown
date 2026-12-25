/** A part of the note taken for elsewhere, by copy, cut or drag: what the
 *  reader saw, in the styles it was seen in. */

import type { EditorState } from "@codemirror/state";

import { inText } from "../core/inlineSpan";
import { markersHidden } from "../core/markersHidden";
import { type Block, blocksOf, readsAt } from "./block";
import { checked } from "./checked";
import { type Replacement, seamIn, trimmed } from "./edit";
import { type Inline, inserted, joined, nested, part } from "./model";
import { print, settled } from "./print";

/** `from` to `to` as markdown of its own. */
export function excerpt(state: EditorState, from: number, to: number): string {
  if (!markersHidden(state)) return state.sliceDoc(from, to);
  const { first, last, left, right } = blocksOf(state, from, to);
  const source = (inline: Inline, block: Block) => (block.isText ? (checked(inline, readsAt(state, block), true) ?? print(settled(inline))).source : inline.text);
  if (first === last) return source(part(left.inline, left.offsetOf(from), right.offsetOf(to)), first);
  const { inline } = left;
  return source(part(inline, left.offsetOf(from), inline.text.length), first) + state.sliceDoc(first.to, last.from) + source(part(right.inline, 0, right.offsetOf(to)), last);
}

/** The styled text from `from` to `to`, or null where it is not in one block. */
export function styledExcerpt(state: EditorState, from: number, to: number): Inline | null {
  const { first, last, left } = blocksOf(state, from, to);
  return first === last && first.isText ? part(left.inline, left.offsetOf(from), left.offsetOf(to)) : null;
}

export interface Dropped {
  /** Its caret stands behind the piece. */
  change: Replacement;
  /** Where the piece starts, once it is in. */
  start: number;
}

/** `piece` put in at `at`, in the styles it has and those it lands in. Null
 *  where no markdown says it. */
export function dropStyled(state: EditorState, at: number, piece: Inline): Dropped | null {
  const { first, left } = blocksOf(state, at, at);
  const { inline, spans, offsetOf } = left;
  const start = offsetOf(at);
  const end = start + piece.text.length;
  const into = inserted(inline, start, piece.text, (i) => inText(spans[i], at));
  const around = new Set(into.covers.filter((cover) => cover.from <= start && end <= cover.to).map(({ style }) => style.name));
  // Bold in bold is bold; in code there is only code, and no link in a link.
  const kept = around.has("InlineCode") ? [] : piece.covers.filter(({ style }) => !around.has(style.name));
  const covers = nested([...into.covers, ...kept.map((cover) => ({ ...cover, from: cover.from + start, to: cover.to + start }))]);
  const atoms = [...into.atoms, ...piece.atoms.map((atom) => ({ from: atom.from + start, to: atom.to + start }))].sort((a, b) => a.from - b.from);
  const wanted = joined(joined({ text: into.text, covers, atoms }, start), end);
  const written = checked(wanted, readsAt(state, first));
  if (!written) return null;
  const caret = written.after(seamIn(wanted, written.inline, end));
  const change = trimmed(state, { from: first.from, to: first.to, insert: written.source, caret });
  return { change, start: first.from + written.before(seamIn(wanted, written.inline, start)) };
}
